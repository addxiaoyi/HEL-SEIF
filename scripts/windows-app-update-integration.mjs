import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { _electron as electron } from "playwright";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const baseVersion = process.env.HELSELF_UPDATE_BASE_VERSION || "1.17.14";
const previousInstaller = process.env.HELSELF_UPDATE_BASE_INSTALLER;
const evidencePath =
  process.env.HELSELF_UPDATE_EVIDENCE ||
  join(process.env.HELSELF_UPDATE_QA_ROOT || tmpdir(), "helself-windows-app-update.jsonl");
const releaseDirectory = join(root, "release", "v" + version);
const candidateInstaller = join(releaseDirectory, "Helself-" + version + "-setup.exe");
if (
  process.platform !== "win32" ||
  process.arch !== "x64" ||
  process.env.GITHUB_ACTIONS !== "true" ||
  process.env.RUNNER_ENVIRONMENT !== "github-hosted"
)
  throw new Error(
    "The updater handoff scenario requires a disposable GitHub-hosted Windows x64 runner.",
  );

const runnerTemp = resolve(process.env.RUNNER_TEMP || tmpdir());
const qaRoot = process.env.HELSELF_UPDATE_QA_ROOT;
const downloadsRoot = process.env.HELSELF_UPDATE_DOWNLOADS;
const isolatedAppData = process.env.HELSELF_UPDATE_PROFILE;
const appDataRoot = process.env.HELSELF_UPDATE_APPDATA;
const localAppDataRoot = process.env.HELSELF_UPDATE_LOCALAPPDATA;
const isolatedTemp = process.env.HELSELF_UPDATE_TEMP;
if (
  !qaRoot ||
  !downloadsRoot ||
  !isolatedAppData ||
  !appDataRoot ||
  !localAppDataRoot ||
  !isolatedTemp
)
  throw new Error("The isolated runner directory and Windows profile roots are required.");
for (const path of [downloadsRoot, isolatedAppData, appDataRoot, localAppDataRoot, isolatedTemp]) {
  const child = resolve(path).toLowerCase();
  const parent = resolve(qaRoot).toLowerCase() + "\\";
  if (!child.startsWith(parent))
    throw new Error("The isolated Windows profile paths must stay inside the QA directory.");
}
if (
  resolve(qaRoot).toLowerCase() !== resolve(runnerTemp, basename(qaRoot)).toLowerCase() ||
  !/^helself-public-update-qa-[a-f0-9]{32}$/i.test(basename(qaRoot))
)
  throw new Error(
    "The isolated update QA root must be a run-owned directory beneath the GitHub runner temp directory.",
  );
if (resolve(isolatedAppData).toLowerCase() !== resolve(appDataRoot, "Nanpad").toLowerCase())
  throw new Error("The isolated application profile must stay under the test APPDATA root.");
if (resolve(downloadsRoot).toLowerCase() !== resolve(qaRoot, "downloads").toLowerCase())
  throw new Error("The download directory must be the isolated workspace's downloads directory.");
if (
  typeof process.env.APPDATA !== "string" ||
  resolve(appDataRoot).toLowerCase() === resolve(process.env.APPDATA).toLowerCase() ||
  typeof process.env.LOCALAPPDATA !== "string" ||
  resolve(localAppDataRoot).toLowerCase() === resolve(process.env.LOCALAPPDATA).toLowerCase()
)
  throw new Error("The test profile and updater cache must stay separate from runner data.");
const runRoot = await mkdtemp(join(qaRoot, "helself-app-update-"));
const userProfile = resolve(isolatedAppData);
const updateCache = join(localAppDataRoot, "helself-updater");
const updatePackageDirectory = join(updateCache, "pending");
const installDirectory = join(runRoot, "Helself");
const appExecutable = join(installDirectory, "Helself.exe");
const uninstaller = join(installDirectory, "Uninstall Helself.exe");
const documentId = "doc-qa-update-" + randomUUID();
const marker = "isolated Windows app update " + randomUUID();
const runtimeEnvironment = {
  ...process.env,
  APPDATA: appDataRoot,
  LOCALAPPDATA: localAppDataRoot,
  TEMP: isolatedTemp,
  TMP: isolatedTemp,
};
const installerEnvironment = {
  ...runtimeEnvironment,
  TEMP: join(qaRoot, "installer-temp"),
  TMP: join(qaRoot, "installer-temp"),
};
const feedCounts = { metadata: 0, package: 0, bytes: 0 };
let feedServer;
let app;
let appInfo;
let savedDocument = false;
let updatedAppLaunched = false;
const usePublicFeed = process.env.HELSELF_UPDATE_PUBLIC_FEED === "true";
let failure;

async function record(stage, detail = {}) {
  const line = JSON.stringify({ utc: new Date().toISOString(), stage, ...detail }) + "\n";
  console.log(line.trimEnd());
  if (evidencePath) await writeFile(evidencePath, line, { flag: "a" });
}

function powershell(script, env = process.env) {
  return execFileAsync(
    "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    { env },
  );
}

async function existingFiles(directory) {
  return await readdir(directory).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
}

async function fileVersion(path) {
  const escapedPath = path.replaceAll("'", "''");
  const query = "(Get-Item -LiteralPath '" + escapedPath + "').VersionInfo.ProductVersion";
  return (await powershell(query)).stdout.trim();
}

async function windowsState() {
  const ps = [
    "$uninstaller='" + uninstaller.replaceAll("'", "''") + "'",
    "$hives=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall')",
    // electron-builder stores InstallLocation separately from the Windows uninstall entry.
    String.raw`
      $entries = @(foreach ($hive in $hives) {
        if (-not (Test-Path -LiteralPath $hive)) { continue }
        foreach ($key in Get-ChildItem -LiteralPath $hive -ErrorAction Stop) {
          $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction Stop
          $command = [string]$entry.UninstallString
          $ownsInstall = $command -match '^"([^"]+)"(?:\s|$)' -and $Matches[1] -ieq $uninstaller
          if ($ownsInstall -or $entry.DisplayName -in @('Helself', 'Nanpad')) {
            [pscustomobject]@{
              displayName = $entry.DisplayName
              version = $entry.DisplayVersion
              scope = ($hive -split ':', 2)[0]
              isolatedDestination = $ownsInstall
            }
          }
        }
      })
    `.trim(),
    "$shortcutRoots=@([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('DesktopDirectory'),[Environment]::GetFolderPath('CommonPrograms'),[Environment]::GetFolderPath('CommonDesktopDirectory'))|Select-Object -Unique",
    "$shortcutRoots+=@((Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'),(Join-Path ([Environment]::GetFolderPath('UserProfile')) 'AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs'),(Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Desktop'));$shortcutRoots=$shortcutRoots|Select-Object -Unique",
    "$links=@(foreach($shortcutRoot in $shortcutRoots){if($shortcutRoot-and(Test-Path -LiteralPath $shortcutRoot)){Get-ChildItem -LiteralPath $shortcutRoot -Filter '*Helself*.lnk' -File -Recurse -ErrorAction SilentlyContinue;Get-ChildItem -LiteralPath $shortcutRoot -Filter '*Nanpad*.lnk' -File -Recurse -ErrorAction SilentlyContinue}})",
    "$run=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction SilentlyContinue",
    "$protocol=Get-ItemProperty 'HKCU:\\Software\\Classes\\nanpad\\shell\\open\\command' -ErrorAction SilentlyContinue",
    "$notify=Get-ItemProperty 'HKCU:\\Software\\Classes\\CLSID\\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}\\LocalServer32' -ErrorAction SilentlyContinue",
    "[pscustomobject]@{install=$entries;shortcuts=@($links|Select-Object -ExpandProperty FullName);startup=($null -ne $run -and $run.PSObject.Properties.Name -contains 'Helself');protocol=$protocol.'(default)';notification=$notify.'(default)'}|ConvertTo-Json -Compress -Depth 5",
  ].join("; ");
  return JSON.parse((await powershell(ps, runtimeEnvironment)).stdout.trim());
}

async function runningProcesses() {
  const expectedPath = appExecutable.replaceAll("'", "''");
  const ps = [
    "$expected='" + expectedPath + "'",
    "$items=@(Get-CimInstance Win32_Process -Filter \"name='Helself.exe'\"|Where-Object {$_.ExecutablePath -ieq $expected}|ForEach-Object {$p=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue;[pscustomobject]@{pid=$_.ProcessId;visible=($null-ne $p-and $p.MainWindowHandle-ne 0)}})",
    "ConvertTo-Json -Compress -InputObject $items",
  ].join("; ");
  const parsed = JSON.parse((await powershell(ps)).stdout.trim() || "[]");
  return (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean);
}

async function waitForUpdatedProcess(child, timeoutMs = 180000) {
  if (child.exitCode !== null) return child.exitCode;
  return Promise.race([
    new Promise((resolveExit, rejectExit) => {
      child.once("error", rejectExit);
      child.once("exit", resolveExit);
    }),
    new Promise((_, rejectTimeout) => {
      const timer = setTimeout(
        () => rejectTimeout(new Error("The old Helself process did not exit after update.")),
        timeoutMs,
      );
      timer.unref();
    }),
  ]);
}

async function waitForVisibleProcess(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const visible = (await runningProcesses()).find((process) => process.visible);
    if (visible) return visible;
    await new Promise((resume) => setTimeout(resume, 500));
  }
  return null;
}

async function stopUpdatedProcesses() {
  const processes = await runningProcesses();
  for (const process of processes) {
    try {
      await execFileAsync("taskkill.exe", ["/F", "/T", "/PID", String(process.pid)]);
    } catch (error) {
      if (error.code !== "1" && !/not found|no running instance/i.test(error.stderr || ""))
        throw error;
    }
  }
  return processes.length;
}

function serveCandidate(metadata, installerSize) {
  feedServer = createServer((request, response) => {
    const path = new URL(request.url || "/", "http://127.0.0.1").pathname;
    if (path === "/latest.yml") {
      feedCounts.metadata++;
      response.writeHead(200, { "Content-Type": "text/yaml" });
      response.end(metadata);
      return;
    }
    if (path === "/" + basename(candidateInstaller)) {
      feedCounts.package++;
      response.writeHead(200, {
        "Content-Length": installerSize,
        "Content-Type": "application/octet-stream",
      });
      const stream = createReadStream(candidateInstaller);
      stream.on("data", (chunk) => {
        feedCounts.bytes += chunk.byteLength;
      });
      stream.on("error", (error) => response.destroy(error));
      stream.pipe(response);
      return;
    }
    response.writeHead(404);
    response.end();
  });
  return new Promise((resolveUrl, rejectUrl) => {
    feedServer.once("error", rejectUrl);
    feedServer.listen(0, "127.0.0.1", () => {
      feedServer.removeListener("error", rejectUrl);
      resolveUrl("http://127.0.0.1:" + feedServer.address().port + "/");
    });
  });
}

async function runInstaller(path, args) {
  await mkdir(installerEnvironment.TEMP, { recursive: true });
  const child = spawn(path, args, {
    cwd: root,
    env: installerEnvironment,
    windowsHide: true,
    stdio: "inherit",
  });
  const exit =
    child.exitCode === null
      ? await new Promise((resolveExit, rejectExit) => {
          child.once("error", rejectExit);
          child.once("exit", resolveExit);
          const timer = setTimeout(
            () => rejectExit(new Error("NSIS installer timed out.")),
            180000,
          );
          timer.unref();
        })
      : child.exitCode;
  if (exit !== 0) throw new Error("NSIS installer exited with code " + exit + ".");
  return exit;
}

async function cleanup() {
  await new Promise((resume) => setTimeout(resume, 1000));
  const unexpectedRunnerItems = await readdir(runRoot).catch((error) => {
    failure ||= new Error("The isolated installer directory could not be inspected.", {
      cause: error,
    });
    return [];
  });
  if (unexpectedRunnerItems.some((item) => item !== "Helself"))
    failure ||= new Error("The isolated application directory contains an unexpected item.");
  if (app?.process().exitCode === null) {
    await app.close().catch(() => {});
  }
  const running = await runningProcesses().catch((error) => {
    failure ||= new Error(
      "The updated application process state could not be checked during uninstall.",
      { cause: error },
    );
    return [];
  });
  for (const process of running) {
    try {
      await execFileAsync("taskkill.exe", ["/F", "/T", "/PID", String(process.pid)]);
    } catch (error) {
      await record("cleanup-warning", {
        area: "updated-application-process",
        error: error.message,
      });
    }
  }
  await new Promise((resume) => setTimeout(resume, 500));
  if (
    await readdir(installDirectory).then(
      (items) => items.includes("Uninstall Helself.exe"),
      () => false,
    )
  ) {
    const status = await runInstaller(uninstaller, ["/S", "/currentuser"]).catch(async (error) => {
      await record("cleanup-warning", { area: "NSIS-uninstall", error: error.message });
      return -1;
    });
    await record("uninstall", { exitCode: status });
    if (status !== 0) failure ||= new Error("The updated application could not be uninstalled.");
  }
  const uninstallDeadline = Date.now() + 45000;
  while (
    Date.now() < uninstallDeadline &&
    (await readdir(installDirectory).then(
      (items) => items.includes("Helself.exe"),
      () => false,
    ))
  )
    await new Promise((resume) => setTimeout(resume, 500));
  if (
    await readdir(installDirectory).then(
      (items) => items.includes("Helself.exe"),
      () => false,
    )
  )
    failure ||= new Error("The uninstaller did not remove the isolated Helself executable.");
  if (
    (
      await runningProcesses().catch((error) => {
        failure ||= new Error("The post-uninstall Helself process check failed.", { cause: error });
        return [{ pid: 0 }];
      })
    ).length
  )
    failure ||= new Error("Uninstall left an isolated Helself process running.");
  await new Promise((resume) => setTimeout(resume, 1000));
  if (feedServer?.listening) {
    feedServer.closeAllConnections();
    await new Promise((resolveClose) => feedServer.close(resolveClose));
  }
  let entries;
  try {
    entries = await windowsState();
  } catch (error) {
    failure ||= new Error("Uninstall registrations and shortcut residue could not be verified.", {
      cause: error,
    });
    entries = {
      install: ["unverified"],
      shortcuts: ["unverified"],
      startup: true,
      protocol: true,
      notification: true,
    };
  }
  if (
    entries.install.length ||
    entries.shortcuts.length ||
    entries.startup ||
    entries.protocol ||
    entries.notification
  )
    failure ||= new Error(
      "Uninstall left registration, a shortcut, startup, protocol, or notification residue.",
    );
  const executableRemains = (await existingFiles(installDirectory)).includes("Helself.exe");
  if (executableRemains)
    failure ||= new Error("The application executable remains after uninstall.");
  const profileRoot = resolve(userProfile);
  const isolatedDirectories = [userProfile, localAppDataRoot, isolatedTemp];
  for (const directory of isolatedDirectories) {
    const child = resolve(directory).toLowerCase();
    const parent = resolve(qaRoot).toLowerCase() + "\\";
    if (!child.startsWith(parent))
      failure ||= new Error("An isolated Windows profile escaped the QA directory.");
  }
  if (
    !resolve(userProfile)
      .toLowerCase()
      .startsWith(resolve(qaRoot).toLowerCase() + "\\")
  )
    failure ||= new Error("The application profile escaped the isolated QA directory.");
  if (appInfo && resolve(appInfo.userData).toLowerCase() !== profileRoot.toLowerCase())
    failure ||= new Error("The application did not use the isolated test profile.");
  if (savedDocument) {
    const path = join(profileRoot, "documents", documentId + ".json");
    const documentText = await readFile(path, "utf8").catch(() => null);
    const document = documentText ? JSON.parse(documentText) : null;
    const containsMarker =
      document?.id === documentId &&
      document.content.content.some((node) => node.content?.some((entry) => entry.text === marker));
    if (!containsMarker)
      failure ||= new Error("Test ownership of the remaining profile could not be confirmed.");
  }
  const unexpectedLinks = entries.shortcuts.filter((path) =>
    path.toLowerCase().startsWith(resolve(qaRoot).toLowerCase() + "\\"),
  );
  if (unexpectedLinks.length)
    failure ||= new Error("Uninstall left a shortcut in the isolated runner profile.");
  const remainingUpdateFiles = await existingFiles(updateCache).catch((error) => {
    failure ||= new Error("The post-uninstall updater cache could not be inspected.", {
      cause: error,
    });
    return [];
  });
  const remainingPackageFiles = await existingFiles(updatePackageDirectory).catch((error) => {
    failure ||= new Error("The uninstalled application package cache could not be inspected.", {
      cause: error,
    });
    return [];
  });
  const remainingCacheFiles = remainingUpdateFiles.filter((entry) => entry !== "pending");
  await record("post-uninstall-residue", {
    installedExecutable: executableRemains ? "present" : "absent",
    installRegistration: entries.install.length ? "present" : "absent",
    shortcuts: entries.shortcuts.length ? "present" : "absent",
    startup: entries.startup ? "present" : "absent",
    protocol: entries.protocol ? "present" : "absent",
    notification: entries.notification ? "present" : "absent",
    updaterCacheBeforeQaCleanup:
      remainingCacheFiles.length || remainingPackageFiles.length ? "present" : "absent",
    updaterCacheEntries: remainingCacheFiles.length + remainingPackageFiles.length,
    testProfile: savedDocument ? "verified" : "not created",
  });
  for (const directory of [
    ...isolatedDirectories,
    updateCache,
    installerEnvironment.TEMP,
    appDataRoot,
  ]) {
    await rm(directory, { recursive: true, force: true }).catch((error) => {
      failure ||= new Error(
        "An isolated application or installer temporary directory could not be removed.",
        { cause: error },
      );
    });
    if (
      await readdir(directory).then(
        () => true,
        () => false,
      )
    )
      failure ||= new Error("An isolated application or installer temporary directory remains.");
  }
  await rm(runRoot, { recursive: true, force: true });
  if (
    await readdir(runRoot).then(
      () => true,
      () => false,
    )
  )
    failure ||= new Error("The isolated application directory remains.");
  if (
    await readdir(userProfile).then(
      () => true,
      () => false,
    )
  )
    failure ||= new Error("The isolated application profile remains after cleanup.");
  const downloadsPath = resolve(downloadsRoot);
  await rm(downloadsPath, { recursive: true, force: true }).catch((error) => {
    failure ||= new Error("Public installer downloads could not be removed.", { cause: error });
  });
  if (
    await readdir(downloadsPath).then(
      () => true,
      () => false,
    )
  )
    failure ||= new Error("Public installer downloads remain after cleanup.");
  if (
    await readdir(qaRoot).then(
      (items) => items.length > 0,
      () => false,
    )
  )
    failure ||= new Error(
      "The isolated update QA directory retains profiles, caches, downloads, or test data.",
    );
  app = null;
  await record("cleanup", {
    status: failure ? "issues recorded" : "verified",
    testProfile: savedDocument ? "verified then removed" : "not created",
    updaterCache:
      remainingCacheFiles.length === 0 && remainingPackageFiles.length === 0
        ? "absent after uninstall"
        : "application cache remains until isolated QA cleanup",
    applicationDownloads: "removed",
    installerTemporaries: "removed",
  });
}

try {
  if (!previousInstaller || !evidencePath)
    throw new Error("The public base installer and isolated evidence path are required.");
  await access(previousInstaller);
  if (!usePublicFeed) await access(candidateInstaller);
  for (const path of [userProfile, updatePackageDirectory])
    if (
      await readdir(path).then(
        () => true,
        () => false,
      )
    )
      throw new Error("A fresh runner already contains Helself data or update cache.");
  const initialWindowsState = await windowsState();
  if (
    initialWindowsState.install.length ||
    initialWindowsState.shortcuts.length ||
    initialWindowsState.startup ||
    initialWindowsState.protocol ||
    initialWindowsState.notification
  )
    throw new Error("The disposable GitHub runner has an existing Helself identity.");
  await mkdir(userProfile, { recursive: true });
  if (
    await readdir(updateCache).then(
      () => true,
      () => false,
    )
  )
    throw new Error("A fresh runner already contains an updater cache.");
  const publicProductVersion = await fileVersion(previousInstaller);
  assert.ok([baseVersion, baseVersion + ".0"].includes(publicProductVersion));
  let installerSize = 0;
  let candidateMetadata = "";
  if (!usePublicFeed) {
    assert.equal(await fileVersion(candidateInstaller), version + ".0");
    installerSize = (await stat(candidateInstaller)).size;
    candidateMetadata = await readFile(join(releaseDirectory, "latest.yml"), "utf8");
    assert.match(
      candidateMetadata,
      new RegExp("^version:\\s*['\"]?" + version + "['\"]?\\s*$", "m"),
    );
    assert.match(
      candidateMetadata,
      new RegExp("^path:\\s*Helself-" + version + "-setup\\.exe\\s*$", "m"),
    );
  }
  if (
    usePublicFeed &&
    (!process.env.HELSELF_UPDATE_PUBLIC_INSTALLER || !process.env.HELSELF_UPDATE_PUBLIC_METADATA)
  )
    throw new Error("The public Release update metadata and installer are required.");
  const updateMetadata = usePublicFeed
    ? await readFile(process.env.HELSELF_UPDATE_PUBLIC_METADATA, "utf8")
    : candidateMetadata;
  const updateInstaller = usePublicFeed
    ? process.env.HELSELF_UPDATE_PUBLIC_INSTALLER
    : candidateInstaller;
  if (usePublicFeed) {
    await access(updateInstaller);
    const publicInfo = await stat(updateInstaller);
    const publicProductVersion = await fileVersion(updateInstaller);
    assert.ok([version, version + ".0"].includes(publicProductVersion));
    assert.match(updateMetadata, new RegExp("^version:\\s*['\"]?" + version + "['\"]?\\s*$", "m"));
    assert.match(
      updateMetadata,
      new RegExp("^path:\\s*Helself-" + version + "-setup\\.exe\\s*$", "m"),
    );
    assert.match(updateMetadata, new RegExp("^\\s+size:\\s*" + publicInfo.size + "\\s*$", "m"));
    const publicBytes = Number(process.env.HELSELF_UPDATE_PUBLIC_BYTES);
    assert.ok(Number.isSafeInteger(publicBytes) && publicBytes > 0);
    assert.equal(publicInfo.size, publicBytes);
  }
  await record("candidate", {
    from: baseVersion,
    to: version,
    installerBytes: usePublicFeed ? (await stat(updateInstaller)).size : installerSize,
    feed: usePublicFeed ? "verified public release files" : "isolated build output",
    manifest: "electron-builder generated",
  });
  await runInstaller(previousInstaller, [
    "/S",
    "/currentuser",
    "--no-desktop-shortcut",
    "/ZH_STARTUP=1",
    "/D=" + installDirectory,
  ]);
  assert.ok([baseVersion, baseVersion + ".0"].includes(await fileVersion(appExecutable)));
  const installedState = await windowsState();
  await record("public-base-installation-registry", { entries: installedState.install });
  assert.deepEqual(installedState.install, [
    {
      displayName: "Helself " + baseVersion,
      version: baseVersion,
      scope: "HKCU",
      isolatedDestination: true,
    },
  ]);
  assert.equal(
    installedState.startup,
    true,
    "The base installer must register the requested startup setting.",
  );
  await record("public-base-install", {
    version: baseVersion,
    source: "public stable Release",
    runner: "GitHub-hosted Windows x64",
    isolatedDestination: true,
  });

  const feedUrl = usePublicFeed ? null : await serveCandidate(candidateMetadata, installerSize);
  app = await electron.launch({
    executablePath: appExecutable,
    args: ["--user-data-dir=" + userProfile],
    locale: "zh-CN",
    timeout: 45000,
    env: { ...runtimeEnvironment, HELSELF_WINDOWS_UPDATE_TEST_FEED: feedUrl || "" },
  });
  const page = await app.firstWindow({ timeout: 45000 });
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  await page.locator('[data-app-ready="true"]').waitFor({ timeout: 45000 });
  const appData = await page.evaluate(() => window.sinan.info());
  appInfo = appData;
  assert.equal(appData.packaged, true);
  assert.equal(appData.platform, "win32");
  assert.equal(appData.version, baseVersion);
  assert.equal(resolve(appData.userData).toLowerCase(), resolve(userProfile).toLowerCase());
  const { completeOnboarding } = await import("./onboarding-helper.mjs");
  await completeOnboarding(page);
  await page.locator('[data-app-ready="true"]').waitFor();
  await page.evaluate(() => window.sinan.preferences.set({ closeToTray: false }));
  await page.evaluate(
    ({ id, marker }) =>
      window.sinan.documents.save({
        id,
        title: "Isolated Windows update verification",
        bindings: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        content: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: marker }] }],
        },
      }),
    { id: documentId, marker },
  );
  const originalDocument = await page.evaluate((id) => window.sinan.documents.get(id), documentId);
  assert.equal(originalDocument.title, "Isolated Windows update verification");
  savedDocument = true;
  await record("first-launch", {
    version: baseVersion,
    isolatedProfile: true,
    testDocumentSaved: true,
    pageErrors: faults.length,
  });

  const updateInfo = await page.evaluate(() => window.sinan.checkUpdate());
  assert.equal(updateInfo.state, "outdated");
  assert.equal(updateInfo.current, baseVersion);
  assert.equal(updateInfo.latest, version);
  const downloaded = await page.evaluate(() => window.sinan.updates.download());
  assert.equal(
    downloaded.state,
    "downloaded",
    "NSIS candidate must download and pass the updater's built-in integrity verification.",
  );
  if (usePublicFeed) {
    const cacheFiles = await readdir(updatePackageDirectory);
    const updateFile = cacheFiles.find((name) => name === "Helself-" + version + "-setup.exe");
    assert.ok(updateFile, "The public update installer must reach the application cache.");
    assert.equal(
      (await stat(join(updatePackageDirectory, updateFile))).size,
      (await stat(updateInstaller)).size,
    );
  } else {
    assert.ok(
      feedCounts.metadata > 0 && feedCounts.package > 0 && feedCounts.bytes === installerSize,
    );
  }
  assert.deepEqual(faults, []);
  await record("verified-update-download", {
    from: baseVersion,
    to: version,
    source: usePublicFeed ? "public latest Release" : "candidate feed",
    manifestRequests: feedCounts.metadata,
    installerRequests: feedCounts.package,
    bytes: usePublicFeed ? (await stat(updateInstaller)).size : feedCounts.bytes,
  });
  const state = await page.evaluate(() => window.sinan.updates.install());
  assert.equal(state.state, "installing");
  assert.equal(await waitForUpdatedProcess(app.process()), 0);
  app = null;

  const relaunchDeadline = Date.now() + 180000;
  let visibleProcess = null;
  while (Date.now() < relaunchDeadline) {
    const window = await waitForVisibleProcess(Math.min(8000, relaunchDeadline - Date.now()));
    if (window && [version, version + ".0"].includes(await fileVersion(appExecutable))) {
      visibleProcess = window;
      break;
    }
  }
  assert.ok(visibleProcess, "NSIS must install and start the updated application.");
  assert.equal(
    (await windowsState()).startup,
    true,
    "The updater must preserve the startup setting.",
  );
  await record("updated-installer-launch", {
    version,
    firstWindowVisible: true,
    startupPreserved: true,
  });
  assert.ok((await stopUpdatedProcesses()) > 0);
  const updatedApp = await electron.launch({
    executablePath: appExecutable,
    args: ["--user-data-dir=" + userProfile],
    locale: "zh-CN",
    timeout: 45000,
    env: runtimeEnvironment,
  });
  try {
    const updatedPage = await updatedApp.firstWindow({ timeout: 45000 });
    const faultsAfterRestart = [];
    updatedPage.on("pageerror", (error) => faultsAfterRestart.push(error.message));
    await updatedPage.locator('[data-app-ready="true"]').waitFor({ timeout: 45000 });
    const afterUpdate = await updatedPage.evaluate(() => window.sinan.info());
    assert.equal(afterUpdate.version, version);
    assert.equal(resolve(afterUpdate.userData).toLowerCase(), resolve(userProfile).toLowerCase());
    const documentAfterUpdate = await updatedPage.evaluate(
      (id) => window.sinan.documents.get(id),
      documentId,
    );
    assert.equal(documentAfterUpdate.title, "Isolated Windows update verification");
    assert.ok(
      documentAfterUpdate.content.content.some((node) =>
        node.content?.some((entry) => entry.text === marker),
      ),
    );
    assert.deepEqual(faultsAfterRestart, []);
    await updatedApp.close();
  } finally {
    if (updatedApp.process().exitCode === null) await updatedApp.close();
  }
  updatedAppLaunched = true;
  await record("candidate-first-launch", {
    version,
    updatePath: "public stable installer to in-app NSIS update",
    originalDocumentPreserved: true,
  });
} catch (error) {
  failure = error;
  await record("failure", { message: error.message });
} finally {
  await cleanup();
}

if (failure) throw failure;
if (!updatedAppLaunched)
  throw new Error("The NSIS-updated application never completed its first launch.");
await record("result", {
  status: "PASS",
  source: "public stable Windows installer and latest.yml",
  runner: "GitHub-hosted Windows x64",
  update: usePublicFeed
    ? "public GitHub Release installer via built-in NSIS updater"
    : "isolated candidate feed via built-in NSIS updater",
  firstLaunch: "updated binary shown in an application window",
  data: "isolated document preserved across NSIS update and relaunch",
  uninstall: "silent user-scope NSIS uninstall",
  residue:
    "shortcut, install registration, protocol, notification, profile, cache, installer downloads and runner temporary directory cleared",
});
