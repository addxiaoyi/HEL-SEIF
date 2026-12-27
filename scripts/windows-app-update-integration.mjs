import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { _electron as electron } from "playwright";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const baseVersion = process.env.HELSELF_UPDATE_BASE_VERSION || "1.17.14";
const previousInstaller = process.env.HELSELF_UPDATE_BASE_INSTALLER;
const evidencePath = process.env.HELSELF_UPDATE_EVIDENCE;
const releaseDirectory = join(root, "release", "v" + version);
const candidateInstaller = join(releaseDirectory, "Helself-" + version + "-setup.exe");
const userProfile = join(process.env.APPDATA, "Helself");
const updateCache = join(process.env.LOCALAPPDATA, "helself-updater");
const runRoot = await mkdtemp(join(process.env.RUNNER_TEMP, "helself-app-update-"));
const installDirectory = join(runRoot, "Helself");
const appExecutable = join(installDirectory, "Helself.exe");
const uninstaller = join(installDirectory, "Uninstall Helself.exe");
const documentId = "doc-qa-update-" + randomUUID();
const marker = "isolated Windows app update " + randomUUID();
const ownershipToken = "helself-update-qa-owner-" + randomUUID();
const feedCounts = { metadata: 0, package: 0, bytes: 0 };
let feedServer;
let app;
let appInfo;
let savedDocument = false;
let updatedAppLaunched = false;
let failure;

async function record(stage, detail = {}) {
  const line = JSON.stringify({ utc: new Date().toISOString(), stage, ...detail }) + "\n";
  console.log(line.trimEnd());
  if (evidencePath) await writeFile(evidencePath, line, { flag: "a" });
}

function powershell(script) {
  return execFileAsync("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ]);
}

async function fileVersion(path) {
  const escapedPath = path.replaceAll("'", "''");
  const query = "(Get-Item -LiteralPath '" + escapedPath + "').VersionInfo.ProductVersion";
  return (await powershell(query)).stdout.trim();
}

async function windowsState() {
  const ps = [
    "$keys=Get-ChildItem 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' -ErrorAction SilentlyContinue",
    "$entries=@($keys|Get-ItemProperty -ErrorAction SilentlyContinue|Where-Object {$_.DisplayName -in @('Helself','Nanpad')})",
    "$programs=Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'",
    "$links=if(Test-Path -LiteralPath $programs){@(Get-ChildItem -LiteralPath $programs -Filter '*Helself*.lnk' -File -Recurse)}else{@()}",
    "$run=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction SilentlyContinue",
    "$protocol=Get-ItemProperty 'HKCU:\\Software\\Classes\\nanpad\\shell\\open\\command' -ErrorAction SilentlyContinue",
    "$notify=Get-ItemProperty 'HKCU:\\Software\\Classes\\CLSID\\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}\\LocalServer32' -ErrorAction SilentlyContinue",
    "[pscustomobject]@{install=@($entries|Select-Object DisplayName,InstallLocation);shortcuts=@($links|Select-Object -ExpandProperty FullName);startup=$run.Helself;protocol=$protocol.'(default)';notification=$notify.'(default)'}|ConvertTo-Json -Compress -Depth 5",
  ].join("; ");
  return JSON.parse((await powershell(ps)).stdout.trim());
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

async function stopUpdatedProcesses() {
  const processes = await runningProcesses();
  for (const process of processes) {
    try {
      await execFileAsync("taskkill.exe", ["/F", "/T", "/PID", String(process.pid)]);
    } catch (error) {
      if (error.code !== "1" && !/not found|no running instance/i.test(error.stderr || "")) throw error;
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
      response.writeHead(200, { "Content-Length": installerSize, "Content-Type": "application/octet-stream" });
      const stream = createReadStream(candidateInstaller);
      stream.on("data", (chunk) => { feedCounts.bytes += chunk.byteLength; });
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
  const child = spawn(path, args, { cwd: root, windowsHide: true, stdio: "inherit" });
  const exit = child.exitCode === null
    ? await new Promise((resolveExit, rejectExit) => {
        child.once("error", rejectExit);
        child.once("exit", resolveExit);
        const timer = setTimeout(() => rejectExit(new Error("NSIS installer timed out.")), 180000);
        timer.unref();
      })
    : child.exitCode;
  if (exit !== 0) throw new Error("NSIS installer exited with code " + exit + ".");
  return exit;
}

async function waitForUpdatedProcess(child) {
  if (child.exitCode !== null) return child.exitCode;
  return Promise.race([
    new Promise((resolveExit, rejectExit) => {
      child.once("error", rejectExit);
      child.once("exit", resolveExit);
    }),
    new Promise((_, rejectTimeout) => {
      const timer = setTimeout(() => rejectTimeout(new Error("The old Helself process did not exit after update.")), 180000);
      timer.unref();
    }),
  ]);
}

async function cleanup() {
  if (app?.process().exitCode === null) {
    await stopUpdatedProcesses().catch((error) => record("cleanup-warning", { area: "application-process", error: error.message }));
    await app.close().catch(() => {});
  }
  await stopUpdatedProcesses().catch((error) => record("cleanup-warning", { area: "updater-restarted-process", error: error.message }));
  if (await readdir(installDirectory).then((items) => items.includes("Uninstall Helself.exe"), () => false)) {
    const status = await runInstaller(uninstaller, ["/S", "/currentuser"]).catch(async (error) => {
      await record("cleanup-warning", { area: "NSIS-uninstall", error: error.message });
      return -1;
    });
    await record("uninstall", { exitCode: status });
    if (status !== 0) failure ||= new Error("The updated application could not be uninstalled.");
  }
  if (feedServer?.listening) {
    feedServer.closeAllConnections();
    await new Promise((resolveClose) => feedServer.close(resolveClose));
  }
  const entries = await windowsState();
  if (entries.install.length || entries.shortcuts.length || entries.startup || entries.protocol || entries.notification)
    failure ||= new Error("Uninstall left registration, a shortcut, startup, protocol, or notification residue.");
  if (await readdir(installDirectory).then((items) => items.includes("Helself.exe"), () => false))
    failure ||= new Error("The application executable remains after uninstall.");
  const runnerTemp = resolve(process.env.RUNNER_TEMP);
  if (!resolve(runRoot).startsWith(runnerTemp + "\\"))
    failure ||= new Error("The isolated application directory escaped the runner temp directory.");
  await rm(runRoot, { recursive: true, force: true });
  if (await readdir(runRoot).then(() => true, () => false)) failure ||= new Error("The isolated application directory remains.");
  if (appInfo && resolve(appInfo.userData).toLowerCase() === resolve(userProfile).toLowerCase()) {
    const ownerFile = join(userProfile, ".helself-update-qa-owner");
    const owner = await readFile(ownerFile, "utf8").catch(() => "");
    if (owner !== ownershipToken) {
      failure ||= new Error("The test profile ownership marker changed before cleanup.");
    } else if (!savedDocument) {
      await rm(userProfile, { recursive: true, force: true });
    } else {
      const path = join(userProfile, "documents", documentId + ".json");
      const document = JSON.parse(await readFile(path, "utf8"));
      if (document.id === documentId && document.content.content.some((node) => node.content?.some((entry) => entry.text === marker)))
        await rm(userProfile, { recursive: true, force: true });
      else failure ||= new Error("Test ownership of the remaining profile could not be confirmed.");
    }
  } else if (await readdir(userProfile).then(() => true, () => false)) {
    failure ||= new Error("The remaining application profile is not a verified test-owned profile.");
  }
  if (await readdir(updateCache).then(() => true, () => false)) await rm(updateCache, { recursive: true, force: true });
  if (await readdir(updateCache).then(() => true, () => false)) failure ||= new Error("The updater cache remains after uninstall cleanup.");
  app = null;
  await record("cleanup", { installRegistration: "removed", shortcuts: "removed", startup: "removed", installedProgram: "removed", testProfile: savedDocument ? "removed" : "not created", updaterCache: "removed", runnerTemp: "removed" });
}

try {
  if (process.platform !== "win32" || process.arch !== "x64" || process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted")
    throw new Error("The updater handoff scenario requires a disposable GitHub-hosted Windows x64 runner.");
  if (!previousInstaller || !evidencePath) throw new Error("The public base installer and isolated evidence path are required.");
  await access(previousInstaller);
  await access(candidateInstaller);
  for (const path of [userProfile, updateCache])
    if (await readdir(path).then(() => true, () => false)) throw new Error("A fresh runner already contains Helself data or update cache.");
  const initialWindowsState = await windowsState();
  if (initialWindowsState.install.length || initialWindowsState.shortcuts.length || initialWindowsState.startup || initialWindowsState.protocol || initialWindowsState.notification)
    throw new Error("The disposable GitHub runner has an existing Helself identity.");
  await mkdir(userProfile, { recursive: true });
  await writeFile(join(userProfile, ".helself-update-qa-owner"), ownershipToken, "utf8");
  const originalState = await windowsState();
  if (originalState.install.length || originalState.shortcuts.length || originalState.startup || originalState.protocol || originalState.notification)
    throw new Error("The GitHub-hosted runner already has an application registration.");
  await mkdir(userProfile, { recursive: true });
  await writeFile(join(userProfile, ".helself-update-qa-owner"), ownershipToken, "utf8");

  const publicProductVersion = await fileVersion(previousInstaller);
  const candidateProductVersion = await fileVersion(candidateInstaller);
  assert.equal(publicProductVersion, baseVersion + ".0");
  assert.equal(candidateProductVersion, version + ".0");
  const metadata = await readFile(join(releaseDirectory, "latest.yml"), "utf8");
  assert.match(metadata, new RegExp("^version:\\s*['\"]?" + version + "['\"]?\\s*$", "m"));
  assert.match(metadata, new RegExp("^path:\\s*Helself-" + version + "-setup\\.exe\\s*$", "m"));
  const installerSize = (await (await import("node:fs/promises")).stat(candidateInstaller)).size;
  const digest = createHash("sha512");
  for await (const chunk of createReadStream(candidateInstaller)) digest.update(chunk);
  assert.match(metadata, new RegExp("^\\s+sha512:\\s+" + digest.digest("base64") + "\\s*$", "m"));
  await record("candidate", { from: baseVersion, to: version, installerBytes: installerSize, manifest: "electron-builder generated" });

  await runInstaller(previousInstaller, ["/S", "/currentuser", "--no-desktop-shortcut", "/D=" + installDirectory]);
  assert.equal(await fileVersion(appExecutable), publicProductVersion);
  await record("public-base-install", { version: baseVersion, source: "public stable Release" });

  const usePublicFeed = process.env.HELSELF_UPDATE_PUBLIC_FEED === "true";
  const feedUrl = usePublicFeed ? null : await serveCandidate(metadata, installerSize);
  app = await electron.launch({
    executablePath: appExecutable,
    locale: "zh-CN",
    timeout: 45000,
    env: { ...process.env, HELSELF_WINDOWS_UPDATE_TEST_FEED: feedUrl || "" },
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
  await page.evaluate(({ id, marker }) => window.sinan.documents.save({
    id,
    title: "Isolated Windows update verification",
    bindings: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: marker }] }] },
  }), { id: documentId, marker });
  const originalDocument = await page.evaluate((id) => window.sinan.documents.get(id), documentId);
  assert.equal(originalDocument.title, "Isolated Windows update verification");
  savedDocument = true;
  await record("first-launch", { version: baseVersion, isolatedProfile: true, testDocumentSaved: true, pageErrors: faults.length });

  const updateInfo = await page.evaluate(() => window.sinan.checkUpdate());
  assert.equal(updateInfo.state, "outdated");
  assert.equal(updateInfo.current, baseVersion);
  assert.equal(updateInfo.latest, version);
  const downloaded = await page.evaluate(() => window.sinan.updates.download());
  assert.equal(downloaded.state, "downloaded", "NSIS candidate must download and pass the updater's built-in integrity verification.");
  if (usePublicFeed) {
    const cacheFiles = await readdir(join(updateCache, "pending"));
    const updateFile = cacheFiles.find((name) => name === "Helself-" + version + "-setup.exe");
    assert.ok(updateFile, "The public update installer must reach the application cache.");
    assert.equal((await readFile(join(updateCache, "pending", updateFile))).byteLength, installerSize);
  } else {
    assert.ok(feedCounts.metadata > 0 && feedCounts.package > 0 && feedCounts.bytes === installerSize);
  }
  assert.deepEqual(faults, []);
  await record("verified-update-download", { from: baseVersion, to: version, source: usePublicFeed ? "public latest Release" : "candidate feed", manifestRequests: feedCounts.metadata, installerRequests: feedCounts.package, bytes: usePublicFeed ? installerSize : feedCounts.bytes });
  const state = await page.evaluate(() => window.sinan.updates.install());
  assert.equal(state.state, "installing");
  assert.equal(await waitForUpdatedProcess(app.process()), 0);
  app = null;

  const relaunchDeadline = Date.now() + 180000;
  let visibleProcess = false;
  while (Date.now() < relaunchDeadline) {
    assert.equal(await fileVersion(appExecutable), version + ".0");
    visibleProcess = (await runningProcesses()).some((process) => process.visible);
    if (visibleProcess) break;
    await new Promise((resume) => setTimeout(resume, 500));
  }
  assert.ok(visibleProcess, "NSIS must install and start the updated application.");
  assert.ok((await stopUpdatedProcesses()) > 0);
  const updatedApp = await electron.launch({ executablePath: appExecutable, locale: "zh-CN", timeout: 45000 });
  try {
    const updatedPage = await updatedApp.firstWindow({ timeout: 45000 });
    const faultsAfterRestart = [];
    updatedPage.on("pageerror", (error) => faultsAfterRestart.push(error.message));
    await updatedPage.locator('[data-app-ready="true"]').waitFor({ timeout: 45000 });
    const afterUpdate = await updatedPage.evaluate(() => window.sinan.info());
    assert.equal(afterUpdate.version, version);
    assert.equal(resolve(afterUpdate.userData).toLowerCase(), resolve(userProfile).toLowerCase());
    const documentAfterUpdate = await updatedPage.evaluate((id) => window.sinan.documents.get(id), documentId);
    assert.equal(documentAfterUpdate.title, "Isolated Windows update verification");
    assert.ok(documentAfterUpdate.content.content.some((node) => node.content?.some((entry) => entry.text === marker)));
    assert.deepEqual(faultsAfterRestart, []);
    await updatedApp.close();
  } finally {
    if (updatedApp.process().exitCode === null) await updatedApp.close();
  }
  updatedAppLaunched = true;
  await record("candidate-first-launch", { version, updatePath: "public stable installer to in-app NSIS update", originalDocumentPreserved: true });
} catch (error) {
  failure = error;
  await record("failure", { stage: "Windows app updater integration", message: error.message });
} finally {
  await cleanup();
}

if (failure) throw failure;
if (!updatedAppLaunched) throw new Error("The NSIS-updated application never completed its first launch.");
await record("result", { status: "PASS", source: "public stable Windows installer", update: "current candidate package via built-in NSIS updater and generated latest.yml", firstLaunch: "updated binary shown in an application window", data: "isolated document preserved", uninstall: "silent user-scope NSIS uninstall", residue: "shortcut, install registration, profile, cache and temporary root cleared" });
