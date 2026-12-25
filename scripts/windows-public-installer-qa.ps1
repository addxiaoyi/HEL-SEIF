param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^v\d+\.\d+\.\d+$')]
  [string]$Tag
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$repository = 'addxiaoyi/HEL-SEIF'
$version = $Tag.TrimStart('v')
$assetName = "Helself-$version-online-setup.exe"
$runRoot = Join-Path $env:RUNNER_TEMP ("helself-public-online-" + [guid]::NewGuid().ToString('N'))
$download = Join-Path $runRoot $assetName
$installRoot = Join-Path $runRoot 'install'
$profileRoot = Join-Path $runRoot 'profile'
$appDataRoot = Join-Path $profileRoot 'appdata'
$logPath = if ($env:HELSELF_PUBLIC_QA_LOG) { $env:HELSELF_PUBLIC_QA_LOG } else { Join-Path $env:RUNNER_TEMP 'helself-public-online-qa.log' }
$log = [System.Collections.Generic.List[string]]::new()
$taskName = $null
$taskRegistered = $false
$launcherPath = $null
$previousAppData = $env:APPDATA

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

function Get-ReleaseAsset {
  $headers = @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'Helself-public-installer-qa' }
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/releases/tags/$Tag" -Headers $headers
  if ($release.draft -or $release.prerelease) { throw "Release $Tag is not a public stable release." }
  $asset = @($release.assets | Where-Object name -eq $assetName)
  if ($asset.Count -ne 1) { throw "Expected one public asset named $assetName." }
  return $asset[0]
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
      if ($null -ne $displayName -and $displayName.Value -in @('Helself', 'Nanpad')) { $item }
    }
  }
}

function Get-HelselfLinks {
  $roots = @(
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:USERPROFILE 'Desktop'),
    (Join-Path $env:PUBLIC 'Desktop')
  )
  foreach ($root in $roots) {
    if (Test-Path -LiteralPath $root) {
      Get-ChildItem -LiteralPath $root -Filter '*Helself*.lnk' -File -Recurse -ErrorAction SilentlyContinue
    }
  }
}

function Assert-CleanRunner {
  $runKey = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
  if (@(Get-RegistryInstallations).Count -gt 0) { throw 'The runner already has a Helself or Nanpad installation.' }
  if (@(Get-HelselfLinks).Count -gt 0) { throw 'The runner already has a Helself shortcut.' }
  if ($runKey -and $runKey.PSObject.Properties.Name -contains 'Helself') { throw 'The runner already has a Helself startup entry.' }
}

function Find-Window {
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty,
    'Helself安装程序'
  )
  return [System.Windows.Automation.AutomationElement]::RootElement.FindFirst(
    [System.Windows.Automation.TreeScope]::Children,
    $condition
  )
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
  [string[]]$automationIds = @()
) {
  $items = $window.FindAll(
    [System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.Condition]::TrueCondition
  )
  foreach ($item in $items) {
    if ($item.Current.ControlType -ne $type) { continue }
    if ($automationIds.Count -eq 0 -and $names.Count -eq 0) { return $item }
    if ($automationIds.Count -gt 0 -and $automationIds -contains $item.Current.AutomationId) { return $item }
    if ($names.Count -gt 0 -and $names -contains $item.Current.Name) { return $item }
  }
  return $null
}

function Wait-Control(
  [System.Windows.Automation.ControlType]$type,
  [string[]]$names = @(),
  [string[]]$automationIds = @(),
  [int]$seconds = 30
) {
  $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
  do {
    $window = Find-Window
    if ($null -ne $window) {
      $control = Find-Control $window $type $names $automationIds
      if ($null -ne $control) { return $control }
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  $window = Find-Window
  if ($null -ne $window) {
    $items = $window.FindAll(
      [System.Windows.Automation.TreeScope]::Descendants,
      [System.Windows.Automation.Condition]::TrueCondition
    )
    foreach ($item in @($items | Select-Object -First 80)) {
      Write-Stage 'uia' ("type=$($item.Current.ControlType) name=$($item.Current.Name) id=$($item.Current.AutomationId)")
    }
  }
  throw "Installer control not found: $($names -join ',') / $($automationIds -join ',')"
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

function Stop-ProcessTree([int]$processId) {
  & taskkill.exe /PID $processId /T /F 2>$null | Out-Null
}

function Start-PublicInstaller([string]$path, [string]$dataDirectory) {
  $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object System.Security.Principal.WindowsPrincipal($identity)
  $isAdministrator = $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdministrator) {
    $process = Start-Process -FilePath $path -PassThru
    return [pscustomobject]@{ Id = $process.Id }
  }

  $script:taskName = "HelselfPublicInstaller-$([guid]::NewGuid().ToString('N'))"
  $script:launcherPath = Join-Path $runRoot 'launch-online-installer.cmd'
  Set-Content -LiteralPath $script:launcherPath -Encoding ascii -Value @(
    '@echo off',
    'set APPDATA=' + (Join-Path $profileRoot 'appdata'),
    "set NANPAD_TEST_DATA_DIR=$dataDirectory",
    'start "" "' + $path + '"'
  )
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + $script:launcherPath + '"')
  $limitedPrincipal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
  $definition = New-ScheduledTask -Action $action -Principal $limitedPrincipal
  Register-ScheduledTask -TaskName $script:taskName -InputObject $definition -Force | Out-Null
  $script:taskRegistered = $true
  Start-ScheduledTask -TaskName $script:taskName
  $process = Wait-ProcessPath $path 60
  if ($null -eq $process) { throw 'The restricted task did not start the public online installer.' }
  return [pscustomobject]@{ Id = [int]$process.ProcessId }
}

New-Item -ItemType Directory -Path $runRoot, $installRoot, $profileRoot -Force | Out-Null
$bootstrapper = $null
$appProcess = $null
try {
  Write-Stage 'preflight' "checking clean Windows x64 runner for $Tag"
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'The public installer requires 64-bit Windows.' }
  Assert-CleanRunner

  $asset = Get-ReleaseAsset
  Write-Stage 'release' "public asset size advertised as $($asset.size) bytes"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $download -Headers @{
    'User-Agent' = 'Helself-public-installer-qa'
  } -MaximumRedirection 10 -UseBasicParsing
  $downloadedSize = (Get-Item -LiteralPath $download).Length
  if ($downloadedSize -ne [int64]$asset.size) {
    throw "Public online installer download size mismatch: $downloadedSize vs $($asset.size)."
  }
  Write-Stage 'download' "downloaded public online installer to $download ($downloadedSize bytes)"

  $env:NANPAD_TEST_DATA_DIR = $profileRoot
  New-Item -ItemType Directory -Path $appDataRoot -Force | Out-Null
  $env:APPDATA = $appDataRoot
  $bootstrapper = Start-PublicInstaller $download $profileRoot
  Write-Stage 'launch' "started public online installer process $($bootstrapper.Id)"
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
  $launch = Wait-Control -type ([System.Windows.Automation.ControlType]::Button) -names @('开启Helself') -automationIds @('Launch') -seconds 1800
  Write-Stage 'install' 'online installer reached the completed page after downloading and verifying the public offline package'
  Invoke-Button $launch
  $appPath = Join-Path $installRoot 'Helself.exe'
  $appProcess = Wait-ProcessPath $appPath 60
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
  Write-Stage 'uninstall' 'removed installed files, shortcuts, uninstall registration and startup entry'
  Write-Stage 'result' 'PASS public online download, install, first launch and uninstall'
}
finally {
  $cleanupFailure = $null
  if ($null -ne $bootstrapper) {
    $bootstrapperProcess = Get-Process -Id $bootstrapper.Id -ErrorAction SilentlyContinue
    if ($null -ne $bootstrapperProcess) { Stop-ProcessTree $bootstrapper.Id }
  }
  if ($null -ne $appProcess) {
    $remaining = Wait-ProcessPath (Join-Path $installRoot 'Helself.exe') 2
    if ($null -ne $remaining) { Stop-ProcessTree $remaining.ProcessId }
  }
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
  Remove-Item Env:NANPAD_TEST_DATA_DIR -ErrorAction SilentlyContinue
  if ($null -ne $previousAppData) { $env:APPDATA = $previousAppData }
  if ($taskRegistered -and $null -ne $taskName) {
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $runRoot) {
    try {
      Remove-Item -LiteralPath $runRoot -Recurse -Force -ErrorAction Stop
      Write-Stage 'cleanup' 'removed the isolated installation, profile and downloaded installer files'
    } catch {
      $cleanupFailure = $_.Exception.Message
      Write-Stage 'cleanup' "isolated runner files remain: $cleanupFailure"
    }
  }
  if (Test-Path -LiteralPath $runRoot) { $cleanupFailure = 'The isolated runner directory remains after cleanup.' }
  Save-Log
  if ($null -ne $cleanupFailure) { throw $cleanupFailure }
}
