param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^v\d+\.\d+\.\d+$')]
  [string]$Tag,
  [switch]$HelperOnly,
  [string]$AssetUrl,
  [long]$ExpectedSize,
  [string]$LogPath
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

public sealed class HelselfRestrictedProcess : IDisposable
{
    private const int TokenElevationType = 18;
    private const int TokenLinkedToken = 19;
    private const int TokenElevationTypeFull = 2;
    private const int TokenElevationTypeLimited = 3;
    private const uint LaunchTokenAccess = 0x000B;
    private const uint DisableMaxPrivilege = 0x0001;
    private const uint CreateUnicodeEnvironment = 0x00000400;
    private const uint CreateNoWindow = 0x08000000;
    private readonly SafeWaitHandle handle;
    public int Id { get; private set; }
    public bool UsedLinkedToken { get; private set; }
    public bool UsedFilteredToken { get; private set; }

    private HelselfRestrictedProcess(IntPtr process, int id, bool usedLinkedToken, bool usedFilteredToken)
    {
        handle = new SafeWaitHandle(process, true);
        Id = id;
        UsedLinkedToken = usedLinkedToken;
        UsedFilteredToken = usedFilteredToken;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public int Size;
        public string Reserved;
        public string Desktop;
        public string Title;
        public int X;
        public int Y;
        public int XSize;
        public int YSize;
        public int XCountChars;
        public int YCountChars;
        public int FillAttribute;
        public int Flags;
        public short ShowWindow;
        public short Reserved2Length;
        public IntPtr Reserved2;
        public IntPtr StandardInput;
        public IntPtr StandardOutput;
        public IntPtr StandardError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr Process;
        public IntPtr Thread;
        public int ProcessId;
        public int ThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SidAndAttributes
    {
        public IntPtr Sid;
        public int Attributes;
    }

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetExitCodeProcess(SafeWaitHandle process, out uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(SafeWaitHandle handle, uint milliseconds);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool DuplicateTokenEx(IntPtr existingToken, uint desiredAccess, IntPtr tokenAttributes, int impersonationLevel, int tokenType, out IntPtr duplicatedToken);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool CheckTokenMembership(IntPtr token, IntPtr sid, out bool isMember);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool CreateRestrictedToken(IntPtr token, uint flags, uint disabledCount, IntPtr disabled, uint deletedPrivilegeCount, IntPtr deletedPrivileges, uint restrictedCount, IntPtr restrictedSids, out IntPtr restrictedToken);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr token, int informationClass, IntPtr information, int informationLength, out int returnLength);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcessWithTokenW(IntPtr token, uint logonFlags, string application, StringBuilder commandLine, uint creationFlags, IntPtr environment, string currentDirectory, ref StartupInfo startup, out ProcessInformation process);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern bool CreateEnvironmentBlock(out IntPtr environment, IntPtr token, bool inherit);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern bool DestroyEnvironmentBlock(IntPtr environment);

    private static IntPtr DuplicatePrimaryToken(IntPtr token)
    {
        IntPtr primaryToken;
        if (!DuplicateTokenEx(token, LaunchTokenAccess, IntPtr.Zero, 2, 1, out primaryToken))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot duplicate the standard-user process token.");
        return primaryToken;
    }

    private static IntPtr OpenLimitedToken(IntPtr token, out bool usedFilteredToken)
    {
        usedFilteredToken = false;
        IntPtr value = Marshal.AllocHGlobal(IntPtr.Size);
        try
        {
            int returned;
            if (!GetTokenInformation(token, TokenElevationType, value, sizeof(int), out returned))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot read the runner token elevation type.");
            int elevation = Marshal.ReadInt32(value);
            if (elevation == TokenElevationTypeLimited)
            {
                // GitHub's UAC-filtered runner token is already the normal user token.
                usedFilteredToken = true;
                return DuplicatePrimaryToken(token);
            }
            if (elevation != TokenElevationTypeFull) return IntPtr.Zero;
            if (!GetTokenInformation(token, TokenLinkedToken, value, IntPtr.Size, out returned))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot open the runner's linked standard-user token.");
            IntPtr linkedToken = Marshal.ReadIntPtr(value);
            try { return DuplicatePrimaryToken(linkedToken); }
            finally { CloseHandle(linkedToken); }
        }
        finally { Marshal.FreeHGlobal(value); }
    }

    public static HelselfRestrictedProcess Start(string path, string appData, string localAppData, string temp, string arguments, string diagnosticsPath)
    {
        IntPtr currentToken = IntPtr.Zero;
        IntPtr restrictedToken = IntPtr.Zero;
        IntPtr linkedToken = IntPtr.Zero;
        bool usedFilteredToken = false;
        IntPtr administratorSid = IntPtr.Zero;
        IntPtr disabledGroup = IntPtr.Zero;
        IntPtr userEnvironment = IntPtr.Zero;
        IntPtr environment = IntPtr.Zero;
        ProcessInformation process = new ProcessInformation();
        try
        {
            if (!OpenProcessToken(GetCurrentProcess(), 0x01EB, out currentToken)) throw new Win32Exception(Marshal.GetLastWin32Error());
            var administrator = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
            byte[] sid = new byte[administrator.BinaryLength];
            administrator.GetBinaryForm(sid, 0);
            administratorSid = Marshal.AllocHGlobal(sid.Length);
            Marshal.Copy(sid, 0, administratorSid, sid.Length);
            disabledGroup = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SidAndAttributes)));
            Marshal.StructureToPtr(new SidAndAttributes { Sid = administratorSid, Attributes = 0 }, disabledGroup, false);
            linkedToken = OpenLimitedToken(currentToken, out usedFilteredToken);
            IntPtr launchToken = linkedToken;
            if (launchToken == IntPtr.Zero)
            {
                if (!CreateRestrictedToken(currentToken, DisableMaxPrivilege, 1, disabledGroup, 0, IntPtr.Zero, 0, IntPtr.Zero, out restrictedToken))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot remove administrator access from the runner token.");
                launchToken = restrictedToken;
            }

            StartupInfo startup = new StartupInfo();
            startup.Size = Marshal.SizeOf(typeof(StartupInfo));
            startup.Desktop = @"winsta0\default";
            if (!CreateEnvironmentBlock(out userEnvironment, launchToken, false)) throw new Win32Exception(Marshal.GetLastWin32Error());
            var entries = new List<string>();
            IntPtr cursor = userEnvironment;
            while (true)
            {
                string entry = Marshal.PtrToStringUni(cursor);
                if (String.IsNullOrEmpty(entry)) break;
                if (!entry.StartsWith("APPDATA=", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("LOCALAPPDATA=", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("TEMP=", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("TMP=", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("GITHUB_", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("ACTIONS_", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("RUNNER_", StringComparison.OrdinalIgnoreCase) &&
                    !entry.StartsWith("GH_", StringComparison.OrdinalIgnoreCase)) entries.Add(entry);
                cursor = IntPtr.Add(cursor, (entry.Length + 1) * sizeof(char));
            }
            entries.Add("APPDATA=" + appData);
            entries.Add("LOCALAPPDATA=" + localAppData);
            entries.Add("TEMP=" + temp);
            entries.Add("TMP=" + temp);
            if (!String.IsNullOrWhiteSpace(diagnosticsPath)) entries.Add("HELSELF_WINDOWS_SHELL_DIAGNOSTICS=" + diagnosticsPath);
            var block = new StringBuilder();
            foreach (string entry in entries) block.Append(entry).Append('\0');
            block.Append('\0');
            environment = Marshal.StringToHGlobalUni(block.ToString());
            var commandLine = new StringBuilder("\"" + path + "\"" + (String.IsNullOrWhiteSpace(arguments) ? "" : " " + arguments));
            // The GUI bootstrapper still opens its window. The console helper needs no console attachment.
            if (!CreateProcessWithTokenW(launchToken, 0, path, commandLine, CreateUnicodeEnvironment | CreateNoWindow, environment, System.IO.Path.GetDirectoryName(path), ref startup, out process))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot start the installer process as a standard user.");
            var launched = new HelselfRestrictedProcess(process.Process, process.ProcessId, linkedToken != IntPtr.Zero, usedFilteredToken);
            process.Process = IntPtr.Zero;
            return launched;
        }
        finally
        {
            if (process.Thread != IntPtr.Zero) CloseHandle(process.Thread);
            if (process.Process != IntPtr.Zero) CloseHandle(process.Process);
            if (linkedToken != IntPtr.Zero) CloseHandle(linkedToken);
            if (environment != IntPtr.Zero) Marshal.FreeHGlobal(environment);
            if (userEnvironment != IntPtr.Zero) DestroyEnvironmentBlock(userEnvironment);
            if (disabledGroup != IntPtr.Zero) Marshal.FreeHGlobal(disabledGroup);
            if (administratorSid != IntPtr.Zero) Marshal.FreeHGlobal(administratorSid);
            if (restrictedToken != IntPtr.Zero) CloseHandle(restrictedToken);
            if (currentToken != IntPtr.Zero) CloseHandle(currentToken);
        }
    }

    public static bool IsAdministrator(int processId)
    {
        IntPtr process = OpenProcess(0x1000, false, processId);
        IntPtr token = IntPtr.Zero;
        IntPtr impersonationToken = IntPtr.Zero;
        IntPtr administratorSid = IntPtr.Zero;
        try
        {
            if (process == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (!OpenProcessToken(process, 0x000A, out token)) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (!DuplicateTokenEx(token, 0x0008, IntPtr.Zero, 2, 2, out impersonationToken)) throw new Win32Exception(Marshal.GetLastWin32Error());
            var administrator = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
            byte[] sid = new byte[administrator.BinaryLength];
            administrator.GetBinaryForm(sid, 0);
            administratorSid = Marshal.AllocHGlobal(sid.Length);
            Marshal.Copy(sid, 0, administratorSid, sid.Length);
            bool isMember;
            if (!CheckTokenMembership(impersonationToken, administratorSid, out isMember)) throw new Win32Exception(Marshal.GetLastWin32Error());
            return isMember;
        }
        finally
        {
            if (administratorSid != IntPtr.Zero) Marshal.FreeHGlobal(administratorSid);
            if (impersonationToken != IntPtr.Zero) CloseHandle(impersonationToken);
            if (token != IntPtr.Zero) CloseHandle(token);
            if (process != IntPtr.Zero) CloseHandle(process);
        }
    }

    public bool WaitForExit(uint milliseconds)
    {
        uint state = WaitForSingleObject(handle, milliseconds);
        if (state == 0) return true;
        if (state == 258) return false;
        throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    public uint ExitCode
    {
        get
        {
            uint exitCode;
            if (!GetExitCodeProcess(handle, out exitCode)) throw new Win32Exception(Marshal.GetLastWin32Error());
            return exitCode;
        }
    }

    public void Dispose() { handle.Dispose(); }
}
'@

$repository = 'addxiaoyi/HEL-SEIF'
$version = $Tag.TrimStart('v')
$assetName = "Helself-$version-online-setup.exe"
$temporaryRoot = if ([string]::IsNullOrWhiteSpace($env:RUNNER_TEMP)) { [IO.Path]::GetTempPath() } else { $env:RUNNER_TEMP }
$runRoot = Join-Path $temporaryRoot ("helself-public-online-" + [guid]::NewGuid().ToString('N'))
$download = Join-Path $runRoot $assetName
$installRoot = Join-Path $runRoot 'install'
$profileRoot = Join-Path $runRoot 'profile'
$appDataRoot = Join-Path $profileRoot 'appdata'
$localAppDataRoot = Join-Path $profileRoot 'localappdata'
$payloadRoot = Join-Path $runRoot 'temp'
$logPath = if ($LogPath) { $LogPath } elseif ($env:HELSELF_PUBLIC_QA_LOG) { $env:HELSELF_PUBLIC_QA_LOG } else { Join-Path $temporaryRoot 'helself-public-online-qa.log' }
$log = [System.Collections.Generic.List[string]]::new()
$previousAppData = $env:APPDATA
$previousLocalAppData = $env:LOCALAPPDATA
$previousTemp = $env:TEMP
$previousTmp = $env:TMP
$previousTestData = $env:NANPAD_TEST_DATA_DIR
$previousGitHubToken = $env:GITHUB_TOKEN
$primaryFailure = $null
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object System.Security.Principal.WindowsPrincipal($identity)
$requiresRestrictedToken = $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)

function Write-Stage([string]$stage, [string]$detail) {
  $line = "$(Get-Date -Format o) [$stage] $detail"
  $log.Add($line)
  Write-Output $line
}

function Save-Log {
  $parent = Split-Path -Parent $logPath
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
  Set-Content -LiteralPath $logPath -Value $log -Encoding utf8
}

function Get-ReleaseAsset([string]$name) {
  if ($AssetUrl) {
    if ($ExpectedSize -lt 1) { throw 'ExpectedSize is required when AssetUrl is supplied.' }
    return [pscustomobject]@{ name = $name; browser_download_url = $AssetUrl; size = $ExpectedSize }
  }
  $headers = @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'Helself-public-installer-qa' }
  if ($previousGitHubToken) { $headers.Authorization = 'Bearer ' + $previousGitHubToken }
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/releases/tags/$Tag" -Headers $headers
  if ($release.draft -or $release.prerelease) { throw "Release $Tag is not a public stable release." }
  $asset = @($release.assets | Where-Object name -eq $name)
  if ($asset.Count -ne 1) { throw "Expected one public asset named $name." }
  return $asset[0]
}

function Write-InstallationDiagnostic {
  $appPath = Join-Path $installRoot 'Helself.exe'
  $helper = Join-Path $installRoot 'resources/windows-shell/Helself.WindowsShell.exe'
  $icon = Join-Path $installRoot 'resources/helself.ico'
  foreach ($path in @($appPath, $helper, $icon, (Join-Path $installRoot 'Uninstall Helself.exe'))) {
    Write-Stage 'diagnostic' ("installed file $path exists=$(Test-Path -LiteralPath $path -PathType Leaf)") | Out-Null
  }
  if (-not (Test-Path -LiteralPath $helper -PathType Leaf)) { return }
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $null
  try {
    foreach ($linkPath in @(Get-HelselfLinks)) {
      $link = $shell.CreateShortcut($linkPath.FullName)
      Write-Stage 'diagnostic' ("shortcut $($linkPath.FullName) target=$($link.TargetPath)") | Out-Null
      if (-not [string]::IsNullOrWhiteSpace($link.TargetPath) -and [IO.Path]::GetFullPath($link.TargetPath).Equals($appPath, [StringComparison]::OrdinalIgnoreCase)) {
        $shortcut = $linkPath
        break
      }
    }
  } finally {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
  }
  if ($null -eq $shortcut) {
    Write-Stage 'diagnostic' 'the installed program did not create a shortcut for its isolation path' | Out-Null
    return
  }

  try {
    $details = @(& $helper --inspect $shortcut.FullName 2>&1)
    $inspectExitCode = $LASTEXITCODE
    foreach ($line in $details) { Write-Stage 'shortcut-diagnostic' "inspect: $line" | Out-Null }
    Write-Stage 'shortcut-diagnostic' "inspect exit code: $inspectExitCode" | Out-Null

    $output = @(& $helper --shortcut $shortcut.FullName --target $appPath --icon $icon 2>&1)
    $helperExitCode = $LASTEXITCODE
    foreach ($line in $output) { Write-Stage 'shortcut-diagnostic' "update: $line" | Out-Null }
    Write-Stage 'shortcut-diagnostic' "update exit code: $helperExitCode" | Out-Null
  } catch {
    Write-Stage 'diagnostic-failure' $_.Exception.Message | Out-Null
  }
}

function Write-InstallerState {
  if ($null -eq $bootstrapper) { return }

  try {
    $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)
    $processIds = [System.Collections.Generic.HashSet[uint32]]::new()
    [void]$processIds.Add([uint32]$bootstrapper.Id)
    Write-Stage 'installer-diagnostic' "bootstrapper pid: $($bootstrapper.Id)" | Out-Null

    do {
      $discovered = $false
      foreach ($process in $processes) {
        if (-not $processIds.Contains([uint32]$process.ParentProcessId)) { continue }
        if (-not $processIds.Add([uint32]$process.ProcessId)) { continue }

        $discovered = $true
        $child = Get-Process -Id ([int]$process.ProcessId) -ErrorAction SilentlyContinue
        $runtime = 'exited'
        $threads = 0
        $workingSet = 0
        if ($child) {
          try { $runtime = [Math]::Round($child.TotalProcessorTime.TotalSeconds, 2) } catch { $runtime = 'unavailable' }
          try { $threads = $child.Threads.Count } catch { $threads = 0 }
          try { $workingSet = [Math]::Round($child.WorkingSet64 / 1MB, 2) } catch { $workingSet = 0 }
        }
        $detail = "pid=$($process.ProcessId); parent=$($process.ParentProcessId); image=$($process.Name); cpu_seconds=$runtime; threads=$threads; working_set_mib=$workingSet"
        if ($process.ExecutablePath) { $detail += "; path=$($process.ExecutablePath)" }
        Write-Stage 'installer-diagnostic' $detail | Out-Null
      }
    } while ($discovered)
  } catch {
    Write-Stage 'diagnostic-failure' ("could not capture the installer process tree: " + $_.Exception.Message) | Out-Null
  }

  try {
    if (Test-Path -LiteralPath $installRoot -PathType Container) {
      $installedFiles = @(Get-ChildItem -LiteralPath $installRoot -File -Force -Recurse -ErrorAction Stop)
      $installedBytes = [long](($installedFiles | Measure-Object -Property Length -Sum).Sum)
      $mostRecentWrite = $installedFiles | Sort-Object -Property LastWriteTimeUtc -Descending | Select-Object -First 1
      $latestWrite = if ($mostRecentWrite) { $mostRecentWrite.LastWriteTimeUtc.ToString('o') } else { 'none' }
      Write-Stage 'installer-diagnostic' "isolated install files=$($installedFiles.Count); bytes=$installedBytes; latest_write_utc=$latestWrite" | Out-Null
    } else {
      Write-Stage 'installer-diagnostic' 'the isolated installation directory has not been created' | Out-Null
    }
  } catch {
    Write-Stage 'diagnostic-failure' ("could not inspect isolated installation progress: " + $_.Exception.Message) | Out-Null
  }
}

function Get-RegistryInstallations {
  $roots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  foreach ($root in $roots) {
    foreach ($key in @(Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {
      $item = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
      $displayName = $item.PSObject.Properties['DisplayName']
      if ($null -ne $displayName -and $displayName.Value -match '^(?:Helself|Nanpad)(?:\s|$)') { $item }
    }
  }
}

function Get-HelselfLinks {
  $knownPrograms = [Environment]::GetFolderPath([Environment+SpecialFolder]::Programs)
  $knownDesktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
  $roots = @(
    $knownPrograms,
    $knownDesktop,
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $previousAppData 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:USERPROFILE 'Desktop')
  )
  foreach ($root in ($roots | Select-Object -Unique)) {
    try {
      if ($root -and (Test-Path -LiteralPath $root -ErrorAction Stop)) {
        Get-ChildItem -LiteralPath $root -Filter '*Helself*.lnk' -File -Recurse -ErrorAction SilentlyContinue
        Get-ChildItem -LiteralPath $root -Filter '*Nanpad*.lnk' -File -Recurse -ErrorAction SilentlyContinue
      }
    } catch [UnauthorizedAccessException] { continue }
  }
  $publicDesktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::CommonDesktopDirectory)
  if ($publicDesktop -and (Test-Path -LiteralPath $publicDesktop)) {
    Get-ChildItem -LiteralPath $publicDesktop -Filter '*Helself*.lnk' -File -Recurse -ErrorAction SilentlyContinue
    Get-ChildItem -LiteralPath $publicDesktop -Filter '*Nanpad*.lnk' -File -Recurse -ErrorAction SilentlyContinue
  }
  $isolatedStartMenu = Join-Path $appDataRoot 'Microsoft\Windows\Start Menu\Programs'
  if (Test-Path -LiteralPath $isolatedStartMenu) {
    Get-ChildItem -LiteralPath $isolatedStartMenu -Filter '*Helself*.lnk' -File -Recurse -ErrorAction SilentlyContinue
    Get-ChildItem -LiteralPath $isolatedStartMenu -Filter '*Nanpad*.lnk' -File -Recurse -ErrorAction SilentlyContinue
  }
}

function Assert-CleanRunner {
  $runKey = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
  if (@(Get-RegistryInstallations).Count -gt 0) { throw 'The runner already has a Helself or Nanpad installation.' }
  if (@(Get-HelselfLinks).Count -gt 0) { throw 'The runner already has a Helself shortcut.' }
  if ($runKey -and $runKey.PSObject.Properties.Name -contains 'Helself') { throw 'The runner already has a Helself startup entry.' }
  if (Test-Path -LiteralPath 'HKCU:\Software\Classes\nanpad') { throw 'The runner already has a nanpad protocol registration.' }
  if (Test-Path -LiteralPath 'HKCU:\Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}') { throw 'The runner already has a Helself notification registration.' }
}

function Remove-StaleRegistrations {
  $protocolKey = 'HKCU:\Software\Classes\nanpad'
  if (Test-Path -LiteralPath $protocolKey) {
    $protocolCommand = Get-ItemPropertyValue -LiteralPath (Join-Path $protocolKey 'shell\open\command') -Name '(default)' -ErrorAction SilentlyContinue
    $executable = [regex]::Match($protocolCommand, '^"(?<path>.+?)"').Groups['path'].Value
    $qaPrefix = [IO.Path]::GetFullPath((Join-Path $temporaryRoot 'helself-public-online-'))
    if ($executable -and $executable.StartsWith($qaPrefix, [StringComparison]::OrdinalIgnoreCase) -and -not (Test-Path -LiteralPath $executable)) {
      Remove-Item -LiteralPath $protocolKey -Recurse -Force
      Write-Stage 'preflight-cleanup' 'removed the stale nanpad protocol registration whose target no longer exists'
    }
  }

  $activatorKey = 'HKCU:\Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}'
  if (Test-Path -LiteralPath $activatorKey) {
    $serverPath = Get-ItemPropertyValue -LiteralPath (Join-Path $activatorKey 'LocalServer32') -Name '(default)' -ErrorAction SilentlyContinue
    $qaPrefix = [IO.Path]::GetFullPath((Join-Path $temporaryRoot 'helself-public-online-'))
    if ($serverPath -and $serverPath.StartsWith($qaPrefix, [StringComparison]::OrdinalIgnoreCase) -and -not (Test-Path -LiteralPath $serverPath)) {
      Remove-Item -LiteralPath $activatorKey -Recurse -Force
      Write-Stage 'preflight-cleanup' 'removed the stale notification registration whose server no longer exists'
    }
  }
}

function Find-Window {
  $process = Get-Process -Id $bootstrapper.Id -ErrorAction SilentlyContinue
  if ($null -eq $process -or $process.MainWindowHandle -eq [IntPtr]::Zero) { return $null }

  try {
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
    if ($window.Current.ProcessId -ne [int]$bootstrapper.Id) { return $null }
    return $window
  } catch [System.Runtime.InteropServices.COMException] {
    return $null
  }
}

function Wait-Window([int]$seconds = 30) {
  $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
  do {
    $window = Find-Window
    if ($null -ne $window) { return $window }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  throw 'The public online installer window did not appear.'
}

function Find-Control(
  [System.Windows.Automation.AutomationElement]$window,
  [System.Windows.Automation.ControlType]$type,
  [string[]]$names = @(),
  [string[]]$automationIds = @(),
  [switch]$includeOffscreen,
  [switch]$includeDisabled
) {
  $conditions = [System.Collections.Generic.List[System.Windows.Automation.Condition]]::new()
  $conditions.Add([System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $type
  ))
  if (-not $includeDisabled) {
    $conditions.Add([System.Windows.Automation.PropertyCondition]::new(
      [System.Windows.Automation.AutomationElement]::IsEnabledProperty, $true
    ))
  }
  if (-not $includeOffscreen) {
    $conditions.Add([System.Windows.Automation.PropertyCondition]::new(
      [System.Windows.Automation.AutomationElement]::IsOffscreenProperty, $false
    ))
  }
  $identifiers = [System.Collections.Generic.List[System.Windows.Automation.Condition]]::new()
  foreach ($id in $automationIds) {
    $identifiers.Add([System.Windows.Automation.PropertyCondition]::new(
      [System.Windows.Automation.AutomationElement]::AutomationIdProperty, $id
    ))
  }
  foreach ($name in $names) {
    $identifiers.Add([System.Windows.Automation.PropertyCondition]::new(
      [System.Windows.Automation.AutomationElement]::NameProperty, $name
    ))
  }
  if ($identifiers.Count -eq 1) { $conditions.Add($identifiers[0]) }
  if ($identifiers.Count -gt 1) {
    $conditions.Add([System.Windows.Automation.OrCondition]::new($identifiers.ToArray()))
  }
  return $window.FindFirst(
    [System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.AndCondition]::new($conditions.ToArray())
  )
}

function Wait-Control(
  [System.Windows.Automation.ControlType]$type,
  [string[]]$names = @(),
  [string[]]$automationIds = @(),
  [switch]$includeOffscreen,
  [int]$seconds = 30
) {
  $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
  do {
    $window = Find-Window
    if ($null -ne $window) {
      $failure = Find-Control -window $window -type ([System.Windows.Automation.ControlType]::Text) -automationIds @('Error')
      if ($failure -and -not [string]::IsNullOrWhiteSpace($failure.Current.Name)) {
        throw "Installer reported: $($failure.Current.Name.Trim())"
      }
      $control = Find-Control -window $window -type $type -names $names -automationIds $automationIds -includeOffscreen:$includeOffscreen
      if ($null -ne $control) { return $control }
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  $window = Find-Window
  if ($null -ne $window) {
    Write-Stage 'uia' ("Installer window remained available without a matching enabled control: type=$type names=$($names -join ',') automationIds=$($automationIds -join ',')")
  }
  throw "Installer control not found: $($names -join ',') / $($automationIds -join ',')"
}

function Wait-InstallerCompletion([string]$installationDirectory, [int]$seconds = 1800) {
  $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
  $appPath = Join-Path $installationDirectory 'Helself.exe'
  $uninstallerPath = Join-Path $installationDirectory 'Uninstall Helself.exe'
  $lastProgressAt = [DateTime]::UtcNow
  $lastInstallerStateAt = $lastProgressAt
  $lastInstallFilesAt = $lastProgressAt
  $progress = 'waiting for the installer window'
  do {
    $completed = $false
    if ($null -eq (Get-Process -Id $bootstrapper.Id -ErrorAction SilentlyContinue)) {
      throw 'The public online installer closed before displaying its completion page.'
    }
    try {
      $window = Find-Window
      if ($null -ne $window) {
        $failure = Find-Control -window $window -type ([System.Windows.Automation.ControlType]::Text) -automationIds @('Error') -includeOffscreen -includeDisabled
        if ($failure -and -not [string]::IsNullOrWhiteSpace($failure.Current.Name)) {
          throw "Installer reported: $($failure.Current.Name.Trim())"
        }

        $summary = Find-Control -window $window -type ([System.Windows.Automation.ControlType]::Text) -automationIds @('Summary') -includeOffscreen -includeDisabled
        if ($summary -and $summary.Current.Name.StartsWith('安装位置：', [StringComparison]::OrdinalIgnoreCase)) {
          $summaryPath = $summary.Current.Name.Substring('安装位置：'.Length).Split([string[]]@([char]13, [char]10), [StringSplitOptions]::None)[0].Trim()
          if (-not $summaryPath.Equals($installationDirectory, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Installer reports installation location $summaryPath instead of $installationDirectory."
          }
          $completed = $true
          $progress = 'the installer reports success and the isolated installation directory'
        } else {
          $percentage = Find-Control -window $window -type ([System.Windows.Automation.ControlType]::Text) -automationIds @('Percent') -includeOffscreen -includeDisabled
          $detail = Find-Control -window $window -type ([System.Windows.Automation.ControlType]::Text) -automationIds @('Detail') -includeOffscreen -includeDisabled
          $progress = if ($percentage) { $percentage.Current.Name } else { 'no percentage reported' }
          if ($detail -and -not [string]::IsNullOrWhiteSpace($detail.Current.Name)) { $progress += '; ' + $detail.Current.Name.Trim() }
        }
      }
    } catch [System.Runtime.InteropServices.COMException] {
      $progress = 'the installer window changed while UI Automation was reading it'
    }

    $appExists = Test-Path -LiteralPath $appPath -PathType Leaf
    $uninstallerExists = Test-Path -LiteralPath $uninstallerPath -PathType Leaf
    if ($appExists -and $uninstallerExists) {
      $installedVersion = (Get-Item -LiteralPath $appPath).VersionInfo.ProductVersion
      if ($installedVersion -notin @($version, "$version.0")) {
        throw "Installed version mismatch: $installedVersion vs $version."
      }

      if ($completed) {
        Write-Stage 'install' "verified $installedVersion and the uninstaller with completion page summary"
        return
      }
    }
    if (([DateTime]::UtcNow - $lastProgressAt).TotalSeconds -ge 30) {
      Write-Stage 'install-progress' ("$progress; app=$appExists; uninstaller=$uninstallerExists")
      $lastProgressAt = [DateTime]::UtcNow
    }
    if (([DateTime]::UtcNow - $lastInstallFilesAt).TotalMinutes -ge 5) {
      $installedVersion = if ($appExists) { (Get-Item -LiteralPath $appPath).VersionInfo.ProductVersion } else { 'missing' }
      Write-Stage 'install-files' "application=$appExists; uninstaller=$uninstallerExists; version=$installedVersion"
      $lastInstallFilesAt = [DateTime]::UtcNow
    }
    if (([DateTime]::UtcNow - $lastInstallerStateAt).TotalMinutes -ge 5) {
      Write-InstallerState
      $lastInstallerStateAt = [DateTime]::UtcNow
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  Write-InstallerState
  throw 'The public online installer did not report a completed installation.'
}

function Set-Text([System.Windows.Automation.AutomationElement]$element, [string]$value) {
  $pattern = $element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  if ($pattern.Current.IsReadOnly) { throw 'Installer directory field is read-only.' }
  $pattern.SetValue($value)
}

function Invoke-Button([System.Windows.Automation.AutomationElement]$element) {
  $pattern = $element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $pattern.Invoke()
}

function Set-Toggle([System.Windows.Automation.AutomationElement]$element, [bool]$enabled) {
  $pattern = $element.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
  $current = $pattern.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On
  if ($current -ne $enabled) { $pattern.Toggle() }
}

function Wait-ProcessPath([string]$path, [int]$seconds = 30) {
  $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
  do {
    $process = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
      $_.ExecutablePath -and $_.ExecutablePath.Equals($path, [StringComparison]::OrdinalIgnoreCase)
    }) | Select-Object -First 1
    if ($null -ne $process) { return $process }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  return $null
}

function Wait-VisibleProcessPath([string]$path, [int]$seconds = 60) {
  $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
  do {
    $processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
      $_.ExecutablePath -and $_.ExecutablePath.Equals($path, [StringComparison]::OrdinalIgnoreCase)
    })
    foreach ($process in $processes) {
      $windowedProcess = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
      if ($windowedProcess -and $windowedProcess.MainWindowHandle -ne 0) { return $process }
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  return $null
}

function Test-IsolatedStartMenuShortcut([string]$appPath) {
  $shell = New-Object -ComObject WScript.Shell
  try {
    foreach ($shortcut in @(Get-HelselfLinks)) {
      $link = $shell.CreateShortcut($shortcut.FullName)
      if ([string]::IsNullOrWhiteSpace($link.TargetPath)) { continue }
      if ([IO.Path]::GetFullPath($link.TargetPath).Equals($appPath, [StringComparison]::OrdinalIgnoreCase)) {
        return $true
      }
    }
    return $false
  } finally {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
  }
}

function Stop-ProcessTree([int]$processId) {
  & taskkill.exe /PID $processId /T /F 2>$null | Out-Null
}

function Stop-InstallerProcesses([string]$path) {
  $processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.Equals($path, [StringComparison]::OrdinalIgnoreCase)
  })
  foreach ($process in $processes) { Stop-ProcessTree ([int]$process.ProcessId) }
}

function Remove-IsolatedRegistrations([string]$appPath) {
  $protocolKey = 'HKCU:\Software\Classes\nanpad'
  $protocolCommand = Get-ItemPropertyValue -LiteralPath (Join-Path $protocolKey 'shell\open\command') -Name '(default)' -ErrorAction SilentlyContinue
  if ($protocolCommand -ceq ('"' + $appPath + '" "%1"')) {
    Remove-Item -LiteralPath $protocolKey -Recurse -Force
    Write-Stage 'cleanup' 'removed the nanpad protocol registration for the isolated installation'
  }

  $activatorKey = 'HKCU:\Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}'
  $serverPath = Get-ItemPropertyValue -LiteralPath (Join-Path $activatorKey 'LocalServer32') -Name '(default)' -ErrorAction SilentlyContinue
  if ($serverPath -ceq $appPath) {
    Remove-Item -LiteralPath $activatorKey -Recurse -Force
    Write-Stage 'cleanup' 'removed the notification registration for the isolated installation'
  }
}

function Remove-IsolatedShortcuts([string]$appPath) {
  $shell = New-Object -ComObject WScript.Shell
  foreach ($shortcut in @(Get-HelselfLinks)) {
    try {
      $link = $shell.CreateShortcut($shortcut.FullName)
      if ([IO.Path]::GetFullPath($link.TargetPath).Equals($appPath, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $shortcut.FullName -Force
        Write-Stage 'cleanup' 'removed a Helself shortcut that targeted the isolated installation' | Out-Null
      }
    } catch [ArgumentException] {
      continue
    }
  }
  [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
}

function Start-PublicInstaller([string]$path, [string]$arguments = '') {
  if (-not $requiresRestrictedToken) {
    $options = @{ FilePath = $path; PassThru = $true }
    if ($arguments) { $options.ArgumentList = $arguments }
    $process = Start-Process @options
    return [pscustomobject]@{ Id = $process.Id }
  }

  Write-Stage 'launch' 'starting the public online installer with a restricted token' | Out-Null
  try {
    $process = [HelselfRestrictedProcess]::Start($path, $appDataRoot, $localAppDataRoot, $payloadRoot, $arguments, $null)
  } catch {
    Write-Stage 'launch-failure' $_.Exception.Message | Out-Null
    throw
  }
  try {
    $tokenSummary = if ($process.UsedLinkedToken) { 'the linked standard-user token' } else { 'an Administrators-disabled token' }
    if ($process.UsedFilteredToken) { $tokenSummary = 'the existing filtered standard-user token' }
    Write-Stage 'launch' "created the public online installer with $tokenSummary" | Out-Null
    return [pscustomobject]@{ Id = $process.Id }
  } finally {
    $process.Dispose()
  }
}

function Invoke-RestrictedShortcutHelperSmoke {
  $helper = Join-Path $PSScriptRoot '..\release\windows-shell\Helself.WindowsShell.exe'
  if (-not (Test-Path -LiteralPath $helper -PathType Leaf)) {
    throw 'The Windows Shell helper must be built before restricted-token verification.'
  }

  $shortcutDirectory = Join-Path $runRoot 'shortcut-smoke'
  New-Item -ItemType Directory -Path $shortcutDirectory, $appDataRoot, $localAppDataRoot, $payloadRoot -Force | Out-Null
  $target = Join-Path $shortcutDirectory 'Helself.exe'
  $icon = Join-Path $PSScriptRoot '..\build\icon.ico'
  $shortcut = Join-Path $shortcutDirectory 'Helself.lnk'
  $diagnostics = Join-Path $shortcutDirectory 'helper-diagnostics.log'
  [IO.File]::WriteAllBytes($target, [byte[]]@(77, 90))

  $shell = New-Object -ComObject WScript.Shell
  $link = $null
  try {
    $link = $shell.CreateShortcut($shortcut)
    $link.TargetPath = $target
    $link.WorkingDirectory = $shortcutDirectory
    $link.IconLocation = "$icon,0"
    $link.Save()
  } finally {
    if ($null -ne $link -and [Runtime.InteropServices.Marshal]::IsComObject($link)) {
      [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($link)
    }
    if ([Runtime.InteropServices.Marshal]::IsComObject($shell)) {
      [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
    }
  }

  $arguments = '--shortcut "{0}" --target "{1}" --icon "{2}"' -f $shortcut, $target, $icon
  if (-not $requiresRestrictedToken) {
    $previousDiagnosticsPath = $env:HELSELF_WINDOWS_SHELL_DIAGNOSTICS
    $env:HELSELF_WINDOWS_SHELL_DIAGNOSTICS = $diagnostics
    try {
      $process = Start-Process -FilePath $helper -ArgumentList $arguments -WorkingDirectory (Split-Path -Parent $helper) -PassThru -WindowStyle Hidden
    } finally {
      if ($null -eq $previousDiagnosticsPath) { Remove-Item Env:HELSELF_WINDOWS_SHELL_DIAGNOSTICS -ErrorAction SilentlyContinue }
      else { $env:HELSELF_WINDOWS_SHELL_DIAGNOSTICS = $previousDiagnosticsPath }
    }
    $tokenSummary = 'the current standard-user token'
    Write-Stage 'shortcut-smoke' 'the current Windows session is not running with an enabled Administrators group; testing the helper with the same token as the online installer'
  } else {
    $process = [HelselfRestrictedProcess]::Start($helper, $appDataRoot, $localAppDataRoot, $payloadRoot, $arguments, $diagnostics)
    $tokenSummary = if ($process.UsedLinkedToken) { 'the runner linked non-elevated token' } else { 'a token with the Administrators group disabled' }
    if ($process.UsedFilteredToken) { $tokenSummary = 'the runner existing filtered standard-user token' }
  }
  Write-Stage 'shortcut-smoke' "launched shortcut helper $($process.Id) with $tokenSummary"
  $helperTimeoutMs = 20000
  try {
    if (-not $process.WaitForExit($helperTimeoutMs)) {
      Write-Stage 'shortcut-smoke' "shortcut helper did not exit within 20 seconds with $tokenSummary"
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      [void]$process.WaitForExit($helperTimeoutMs)
      throw "The shortcut helper did not exit with $tokenSummary."
    }
    $helperExitCode = $process.ExitCode
    Write-Stage 'shortcut-smoke' "Windows process exit code is $helperExitCode"
    if ($helperExitCode -ne 0) {
      throw "The shortcut helper failed with exit code $helperExitCode with $tokenSummary."
    }
    Write-Stage 'shortcut-smoke' "shortcut metadata update returned exit code $helperExitCode"
  } finally {
    $process.Dispose()
    if (Test-Path -LiteralPath $diagnostics -PathType Leaf) {
      Get-Content -LiteralPath $diagnostics | ForEach-Object { Write-Stage 'shortcut-smoke-diagnostic' $_ | Out-Null }
    }
  }
}

New-Item -ItemType Directory -Path $runRoot, $installRoot, $profileRoot -Force | Out-Null
$bootstrapper = $null
$appProcess = $null
try {
  Write-Stage 'preflight' "checking clean Windows x64 runner for $Tag"
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'The public installer requires 64-bit Windows.' }
  Remove-StaleRegistrations
  Assert-CleanRunner
  if ($HelperOnly) {
    Invoke-RestrictedShortcutHelperSmoke
    return
  }

  $asset = Get-ReleaseAsset -name $assetName
  Write-Stage 'release' "public asset size advertised as $($asset.size) bytes"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $download -Headers @{
    'User-Agent' = 'Helself-public-installer-qa'
  } -MaximumRedirection 10 -UseBasicParsing
  $downloadedSize = (Get-Item -LiteralPath $download).Length
  if ($downloadedSize -ne [int64]$asset.size) {
    throw "Public online installer download size mismatch: $downloadedSize vs $($asset.size)."
  }
  Write-Stage 'download' "downloaded public online installer to $download ($downloadedSize bytes)"

  New-Item -ItemType Directory -Path $appDataRoot -Force | Out-Null
  New-Item -ItemType Directory -Path $localAppDataRoot -Force | Out-Null
  New-Item -ItemType Directory -Path $payloadRoot -Force | Out-Null
  $env:APPDATA = $appDataRoot
  $env:LOCALAPPDATA = $localAppDataRoot
  $env:TEMP = $payloadRoot
  $env:TMP = $payloadRoot
  Remove-Item Env:GITHUB_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:NANPAD_TEST_DATA_DIR -ErrorAction SilentlyContinue
  $bootstrapper = Start-PublicInstaller $download
  Write-Stage 'launch' "started public online installer process $($bootstrapper.Id)"
  $installerProcess = Wait-ProcessPath $download 60
  if ($null -eq $installerProcess) { throw 'The public online installer process did not remain available after launch.' }
  if ($requiresRestrictedToken -and [HelselfRestrictedProcess]::IsAdministrator([int]$installerProcess.ProcessId)) { throw 'The public installer process still has the Administrators group enabled.' }
  if ($requiresRestrictedToken) { Write-Stage 'launch' 'verified the public installer is running with the Administrators group disabled' }
  Wait-Window | Out-Null

  $directory = Wait-Control -type ([System.Windows.Automation.ControlType]::Edit)
  Set-Text $directory $installRoot
  $currentUser = Wait-Control -type ([System.Windows.Automation.ControlType]::RadioButton) -names @('仅当前用户') -automationIds @('CurrentUser')
  $currentUser.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
  $desktop = Wait-Control -type ([System.Windows.Automation.ControlType]::CheckBox) -names @('创建桌面快捷方式') -automationIds @('Desktop')
  $startup = Wait-Control -type ([System.Windows.Automation.ControlType]::CheckBox) -names @('登录 Windows 后启动Helself') -automationIds @('Startup')
  Set-Toggle $desktop $false
  Set-Toggle $startup $false
  Write-Stage 'configuration' 'selected isolated current-user installation with desktop shortcut and startup disabled'

  $start = Wait-Control -type ([System.Windows.Automation.ControlType]::Button) -names @('开始安装') -automationIds @('Start')
  Invoke-Button $start
  Write-Stage 'install' 'started the online installer download and installation'
  Wait-InstallerCompletion -installationDirectory $installRoot
  $appPath = Join-Path $installRoot 'Helself.exe'
  if (Test-IsolatedStartMenuShortcut $appPath) {
    Write-Stage 'shortcut' 'confirmed that the Helself shortcut targets this installation'
  } else {
    Write-Stage 'shortcut' 'the Helself shortcut was not visible to the QA user'
  }
  $launch = $null
  $launchDeadline = [DateTime]::UtcNow.AddSeconds(30)
  do {
    $window = Find-Window
    if ($null -ne $window) {
      $launch = Find-Control -window $window -type ([System.Windows.Automation.ControlType]::Button) -names @('开启Helself') -automationIds @('Launch') -includeOffscreen
      if ($null -ne $launch) { break }
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $launchDeadline)
  if ($null -ne $launch) {
    if ($launch.Current.IsOffscreen) {
      Write-Stage 'first-launch' 'completion action is outside the visible viewport; launching the installed executable directly'
      $launch = $null
    }
  }
  if ($null -ne $launch) {
    Invoke-Button $launch
  } else {
    Write-Stage 'first-launch' 'completed page action was not exposed to UI Automation; launching the installed executable directly'
    $directLaunch = Start-Process -FilePath $appPath -WorkingDirectory $installRoot -PassThru
  }
  $appProcess = Wait-VisibleProcessPath $appPath 60
  if ($null -eq $appProcess) { throw 'Installed Helself did not start from the completed installer page.' }
  Write-Stage 'first-launch' "started installed Helself process $($appProcess.ProcessId)"
  Start-Sleep -Seconds 8
  Stop-ProcessTree $appProcess.ProcessId
  Start-Sleep -Seconds 2

  $uninstaller = Join-Path $installRoot 'Uninstall Helself.exe'
  if (-not (Test-Path -LiteralPath $uninstaller)) { throw 'The installed uninstaller was not created.' }
  $uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S /currentuser' -Wait -PassThru -WindowStyle Hidden
  if ($uninstall.ExitCode -ne 0) { throw "Uninstaller exited with code $($uninstall.ExitCode)." }
  $deadline = [DateTime]::UtcNow.AddSeconds(45)
  while ((Test-Path -LiteralPath $appPath) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (Test-Path -LiteralPath $appPath) { throw 'Uninstall left Helself.exe in the isolated install directory.' }
  if (@(Get-RegistryInstallations).Count -gt 0) { throw 'Uninstall left a Helself or Nanpad uninstall entry.' }
  if (@(Get-HelselfLinks).Count -gt 0) { throw 'Uninstall left a Helself shortcut.' }
  $runKey = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
  if ($runKey -and $runKey.PSObject.Properties.Name -contains 'Helself') { throw 'Uninstall left the Helself startup entry.' }
  if (Test-Path -LiteralPath 'HKCU:\Software\Classes\nanpad') { throw 'Uninstall left the nanpad protocol registration.' }
  if (Test-Path -LiteralPath 'HKCU:\Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}') { throw 'Uninstall left the Helself notification registration.' }
  if ($null -ne (Wait-ProcessPath $appPath 2)) { throw 'Uninstall left a Helself process running.' }
  Write-Stage 'uninstall' 'uninstaller removed application files, shortcuts, uninstall and startup entries, protocol and notification registrations'
} catch {
  $primaryFailure = $_.Exception
  Write-Stage 'failure' $primaryFailure.Message
  if ($primaryFailure.Message -match '退出码 1') { Write-InstallationDiagnostic }
  throw
}
finally {
  $cleanupFailure = $null
  if ($null -ne $bootstrapper) {
    $bootstrapperProcess = Get-Process -Id $bootstrapper.Id -ErrorAction SilentlyContinue
    if ($null -ne $bootstrapperProcess) { Stop-ProcessTree $bootstrapper.Id }
  }
  Stop-InstallerProcesses $download
  $remaining = Wait-ProcessPath (Join-Path $installRoot 'Helself.exe') 2
  if ($null -ne $remaining) { Stop-ProcessTree $remaining.ProcessId }
  $uninstaller = Join-Path $installRoot 'Uninstall Helself.exe'
  if (Test-Path -LiteralPath $uninstaller) {
    try {
      $cleanupUninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S /currentuser' -Wait -PassThru -WindowStyle Hidden
      Write-Stage 'cleanup' "fallback uninstaller exited with code $($cleanupUninstall.ExitCode)"
      if ($cleanupUninstall.ExitCode -ne 0) { $cleanupFailure = 'Fallback uninstaller returned a non-zero exit code.' }
    } catch {
      $cleanupFailure = $_.Exception.Message
      Write-Stage 'cleanup' "fallback uninstaller failed: $cleanupFailure"
    }
  }
  if ($null -ne $previousTestData) { $env:NANPAD_TEST_DATA_DIR = $previousTestData }
  else { Remove-Item Env:NANPAD_TEST_DATA_DIR -ErrorAction SilentlyContinue }
  if ($null -ne $previousAppData) { $env:APPDATA = $previousAppData }
  if ($null -ne $previousLocalAppData) { $env:LOCALAPPDATA = $previousLocalAppData }
  $env:TEMP = $previousTemp
  $env:TMP = $previousTmp
  if ($null -ne $previousGitHubToken) { $env:GITHUB_TOKEN = $previousGitHubToken }
  else { Remove-Item Env:GITHUB_TOKEN -ErrorAction SilentlyContinue }
  Remove-IsolatedRegistrations (Join-Path $installRoot 'Helself.exe')
  Remove-IsolatedShortcuts (Join-Path $installRoot 'Helself.exe')
  for ($attempt = 0; $attempt -lt 6; $attempt++) {
    Stop-InstallerProcesses $download
    if ($null -eq (Wait-ProcessPath $download 2)) { break }
    Start-Sleep -Seconds 1
  }
  for ($attempt = 0; $attempt -lt 10 -and (Test-Path -LiteralPath $runRoot); $attempt++) {
    try {
      $resolvedRunRoot = [IO.Path]::GetFullPath($runRoot)
      $resolvedTemporaryRoot = [IO.Path]::GetFullPath($temporaryRoot).TrimEnd([IO.Path]::DirectorySeparatorChar)
      if (-not [IO.Path]::GetDirectoryName($resolvedRunRoot).Equals($resolvedTemporaryRoot, [StringComparison]::OrdinalIgnoreCase) -or
          [IO.Path]::GetFileName($resolvedRunRoot) -notmatch '^helself-public-online-[a-f0-9]{32}$') {
        throw 'The installation cleanup directory is outside its generated temporary workspace.'
      }
      Remove-Item -LiteralPath $runRoot -Recurse -Force -ErrorAction Stop
      Write-Stage 'cleanup' 'removed the isolated installation, profile and downloaded installer files'
    } catch {
      Write-Stage 'cleanup' "isolated runner files remain on attempt $($attempt + 1): $($_.Exception.Message)"
      Start-Sleep -Seconds 1
    }
  }
  if (Test-Path -LiteralPath $runRoot) {
    Get-ChildItem -LiteralPath $runRoot -Force -ErrorAction SilentlyContinue | ForEach-Object { Write-Stage 'cleanup-leftover' $_.Name | Out-Null }
    $cleanupFailure = 'The isolated runner directory remains after cleanup.'
  }
  if ($null -eq $cleanupFailure) {
    if (@(Get-RegistryInstallations).Count -gt 0) { $cleanupFailure = 'A Helself or Nanpad uninstall entry remains after cleanup.' }
    if (@(Get-HelselfLinks).Count -gt 0) { $cleanupFailure = 'A Helself or Nanpad shortcut remains after cleanup.' }
    $runKey = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
    if ($runKey -and $runKey.PSObject.Properties.Name -contains 'Helself') { $cleanupFailure = 'The Helself startup entry remains after cleanup.' }
    if (Test-Path -LiteralPath 'HKCU:\Software\Classes\nanpad') { $cleanupFailure = 'The nanpad protocol registration remains after cleanup.' }
    if (Test-Path -LiteralPath 'HKCU:\Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}') { $cleanupFailure = 'The Helself notification registration remains after cleanup.' }
    if ($null -ne (Wait-ProcessPath (Join-Path $installRoot 'Helself.exe') 2)) { $cleanupFailure = 'A Helself process remains after cleanup.' }
  }
  if ($null -ne $cleanupFailure) { Write-Stage 'cleanup-failure' $cleanupFailure }
  if ($null -eq $cleanupFailure -and $null -eq $primaryFailure) {
    if ($HelperOnly) {
      Write-Stage 'result' 'PASS Shell Link identity helper and cleanup'
    } else {
      Write-Stage 'result' 'PASS public online download, install, first launch, uninstall and cleanup'
    }
  }
  Save-Log
  if ($null -ne $cleanupFailure -and $null -eq $primaryFailure) { throw $cleanupFailure }
}
