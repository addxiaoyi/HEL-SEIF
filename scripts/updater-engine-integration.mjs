import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync, spawn } from "node:child_process";
import electron from "electron";

if (!process.versions.electron) {
  const directory = await mkdtemp(join(tmpdir(), "helself-update-engine-"));
  try {
    const env = { ...process.env, HELSELF_UPDATE_FIXTURE: directory };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [fileURLToPath(import.meta.url)], {
      env,
      stdio: "inherit",
      windowsHide: true,
    });
    const code = await new Promise((done, reject) => {
      child.on("error", reject);
      child.on("exit", done);
    });
    assert.equal(code, 0);
  } finally {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true });
  }
} else {
  const directory = process.env.HELSELF_UPDATE_FIXTURE;
  const { app } = electron;
  app.setPath("userData", directory);
  void app.whenReady().then(async () => {
    const { DesktopUpdater } = await import("../electron/services/app-updater.mjs");
    const { default: library } = await import("electron-updater");
    const payload = Buffer.alloc(256 * 1024, 42);
    const checksum = createHash("sha512").update(payload).digest("base64");
    let corrupt = false;
    let interrupted = false;
    let requests = 0;
    const server = createServer((request, response) => {
      const path = new URL(request.url, "http://127.0.0.1").pathname;
      if (path === "/stats") {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ downloads: requests }));
      } else if (path === "/latest.yml") {
        const releaseVersion = "99.0.0";
        response.end(
          `version: ${releaseVersion}\nfiles:\n  - url: Nanpad-${releaseVersion}-setup.exe\n    sha512: ${checksum}\n    size: ${payload.length}\npath: Nanpad-${releaseVersion}-setup.exe\nsha512: ${checksum}\nreleaseDate: '2026-10-08T00:00:00.000Z'\n`,
        );
      } else if (path === "/downgrade/latest.yml") {
        const releaseVersion = "0.1.0";
        response.end(
          `version: ${releaseVersion}\nfiles:\n  - url: Nanpad-${releaseVersion}-setup.exe\n    sha512: ${checksum}\n    size: ${payload.length}\npath: Nanpad-${releaseVersion}-setup.exe\nsha512: ${checksum}\nreleaseDate: '2026-10-08T00:00:00.000Z'\n`,
        );
      } else if (path.endsWith(".exe")) {
        requests++;
        response.writeHead(200, { "Content-Length": payload.length });
        if (interrupted) {
          response.write(payload.subarray(0, payload.length / 2));
          response.destroy();
        } else {
          response.end(corrupt ? Buffer.alloc(payload.length, 43) : payload);
        }
      } else {
        response.writeHead(404);
        response.end();
      }
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${server.address().port}`;
    if (process.env.HELSELF_UPDATE_RESTART_PROBE === "1") {
      try {
        const config = join(directory, "feed-true.yml");
        const engine = new library.NsisUpdater({ provider: "generic", url });
        engine.forceDevUpdateConfig = true;
        engine.updateConfigPath = config;
        engine.disableDifferentialDownload = true;
        engine.logger = null;
        Object.defineProperty(engine.app, "baseCachePath", { get: () => directory });
        const updater = new DesktopUpdater({ engine, current: app.getVersion(), supported: true });
        assert.equal((await updater.check()).state, "outdated");
        const before = await fetch(`${url}/stats`).then((response) => response.json());
        assert.equal((await updater.download()).state, "downloaded");
        const after = await fetch(`${url}/stats`).then((response) => response.json());
        assert.deepEqual(after, before, "a restarted Electron process reuses the verified installer cache");
        console.log(JSON.stringify({ updaterRestarted: true, verifiedCacheRestored: true }));
        app.exit(0);
      } catch (error) {
        console.error(error);
        app.exit(1);
      }
      return;
    }
    try {
      const downgradeConfig = join(directory, "feed-downgrade.yml");
      await writeFile(
        downgradeConfig,
        `provider: generic\nurl: ${url}/downgrade\nupdaterCacheDirName: isolated-downgrade\n`,
      );
      const downgradeEngine = new library.NsisUpdater({ provider: "generic", url: `${url}/downgrade` });
      downgradeEngine.forceDevUpdateConfig = true;
      downgradeEngine.updateConfigPath = downgradeConfig;
      downgradeEngine.disableDifferentialDownload = true;
      downgradeEngine.logger = null;
      Object.defineProperty(downgradeEngine.app, "baseCachePath", { get: () => directory });
      const downgradeUpdater = new DesktopUpdater({
        engine: downgradeEngine,
        current: app.getVersion(),
        supported: true,
      });
      assert.equal((await downgradeUpdater.check()).state, "current");

      for (const broken of [false, true]) {
        corrupt = broken;
        const config = join(directory, `feed-${broken}.yml`);
        await writeFile(
          config,
          `provider: generic\nurl: ${url}\nupdaterCacheDirName: isolated-${broken}\n`,
        );
        const engine = new library.NsisUpdater({ provider: "generic", url });
        engine.forceDevUpdateConfig = true;
        engine.updateConfigPath = config;
        engine.disableDifferentialDownload = true;
        engine.logger = null;
        Object.defineProperty(engine.app, "baseCachePath", { get: () => directory });
        const updater = new DesktopUpdater({ engine, current: app.getVersion(), supported: true });
        assert.equal(engine.allowDowngrade, false);
        assert.equal((await updater.check()).state, "outdated");
        const before = requests;
        const pending = updater.download();
        assert.equal(updater.download(), pending, "overlapping download requests share one operation");
        const result = await pending;
        assert.equal(requests, before + 1);
        assert.equal(result.state, broken ? "error" : "downloaded");
        if (!broken) {
          let preparationReady = false;
          let preparationInstallCalls = 0;
          const preparationFailure = new DesktopUpdater({
            engine: {
              on() {},
            },
            current: app.getVersion(),
            supported: true,
            prepare: async () => {
              if (!preparationReady) throw new Error("Simulated update preparation failure");
            },
          });
          preparationFailure.available = true;
          preparationFailure.info = {
            files: [{ url: "verified-install.exe", size: payload.length, sha512: checksum }],
          };
          preparationFailure.verifyDownload = async (file, expected) => {
            assert.equal(file, "verified-install.exe");
            assert.deepEqual(expected, preparationFailure.info.files[0]);
            preparationFailure.downloaded = { file, expected };
          };
          preparationFailure.engine.quitAndInstall = () => {
            preparationInstallCalls++;
          };
          preparationFailure.downloaded = {
            file: "verified-install.exe",
            expected: preparationFailure.info.files[0],
          };
          preparationFailure.state = { ...preparationFailure.state, state: "downloaded" };
          const installFailure = await preparationFailure.install();
          assert.equal(installFailure.state, "error");
          assert.equal(installFailure.retry, "install");
          assert.equal(preparationFailure.downloaded.file, "verified-install.exe");
          preparationReady = true;
          const retry = await preparationFailure.install();
          assert.equal(retry.state, "installing");
          await new Promise((done) => setTimeout(done, 350));
          assert.equal(preparationInstallCalls, 1);
        }
        if (broken) {
          assert.match(result.reason, /checksum|sha512/i);
          assert.equal(result.retry, "download");
          corrupt = false;
          const retryBefore = requests;
          assert.equal((await updater.download()).state, "downloaded");
          assert.equal(requests, retryBefore + 1, "a corrected payload can be downloaded after checksum failure");
          const restoredEngine = new library.NsisUpdater({ provider: "generic", url });
          restoredEngine.forceDevUpdateConfig = true;
          restoredEngine.updateConfigPath = config;
          restoredEngine.disableDifferentialDownload = true;
          restoredEngine.logger = null;
          Object.defineProperty(restoredEngine.app, "baseCachePath", { get: () => directory });
          const restoredUpdater = new DesktopUpdater({
            engine: restoredEngine,
            current: app.getVersion(),
            supported: true,
          });
          assert.equal((await restoredUpdater.check()).state, "outdated");
          assert.equal((await restoredUpdater.download()).state, "downloaded");
          assert.equal(requests, retryBefore + 1, "a fresh updater can reuse a checksum-verified cache file");
          const restartEnv = { ...process.env, HELSELF_UPDATE_RESTART_PROBE: "1" };
          delete restartEnv.ELECTRON_RUN_AS_NODE;
          const restartedProcess = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
            env: restartEnv,
            stdio: "inherit",
            windowsHide: true,
          });
          const restartedCode = await new Promise((done, reject) => {
            restartedProcess.on("error", reject);
            restartedProcess.on("exit", done);
          });
          assert.equal(restartedCode, 0, "a new Electron process can resume from the on-disk verified cache");
        }
      }
      const interruptedConfig = join(directory, "feed-interrupted.yml");
      await writeFile(
        interruptedConfig,
        `provider: generic\nurl: ${url}\nupdaterCacheDirName: isolated-interrupted\n`,
      );
      const interruptedEngine = new library.NsisUpdater({ provider: "generic", url });
      interruptedEngine.forceDevUpdateConfig = true;
      interruptedEngine.updateConfigPath = interruptedConfig;
      interruptedEngine.disableDifferentialDownload = true;
      interruptedEngine.logger = null;
      Object.defineProperty(interruptedEngine.app, "baseCachePath", { get: () => directory });
      const existingInstallation = join(directory, "Helself with spaces");
      await mkdir(existingInstallation);
      interruptedEngine.installDirectory = existingInstallation;
      let installCalls = 0;
      let installerLaunchReady = false;
      let launchedWith = null;
      const interruptedUpdater = new DesktopUpdater({
        engine: interruptedEngine,
        current: app.getVersion(),
        supported: true,
        prepare: async () => {},
      });
      interruptedEngine.quitAndInstall = (...args) => {
        assert.deepEqual(args, [true, true]);
        return interruptedEngine.install(...args);
      };
      interruptedEngine.spawnLog = async (executable, args) => {
        installCalls++;
        launchedWith = { executable, args };
        if (!installerLaunchReady) throw new Error("Simulated installer launch failure");
        return true;
      };
      interruptedEngine.dispatchError = (error) => {
        interruptedEngine.emit("error", error);
      };
      interruptedEngine.onQuit = () => {};
      await interruptedUpdater.check();
      interrupted = true;
      const interruptedBefore = requests;
      const failure = await interruptedUpdater.download();
      assert.equal(failure.state, "error");
      assert.equal(failure.retry, "download");
      assert.ok(requests > interruptedBefore, "a dropped connection reaches the update server");
      interrupted = false;
      const retryBefore = requests;
      assert.equal((await interruptedUpdater.download()).state, "downloaded");
      assert.equal(requests, retryBefore + 1, "a dropped connection can be retried from a clean download");
      const restrictedDirectory = join(directory, "restricted-update-preparation");
      await mkdir(restrictedDirectory);
      const deniedWrite = join(restrictedDirectory, "flush.marker");
      const userSid = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", "[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value"],
        { encoding: "utf8" },
      ).trim();
      assert.match(userSid, /^S-1-/);
      execFileSync("icacls.exe", [restrictedDirectory, "/deny", `*${userSid}:(OI)(CI)(W)`, "/Q"]);
      try {
        interruptedUpdater.prepare = () => writeFile(deniedWrite, "blocked");
        const permissionFailure = await interruptedUpdater.install();
        assert.equal(permissionFailure.state, "error");
        assert.equal(permissionFailure.retry, "install");
        assert.match(permissionFailure.reason, /EACCES|EPERM|permission denied/i);
        assert.ok(interruptedUpdater.downloaded, "permission errors preserve the verified installer");
      } finally {
        execFileSync("icacls.exe", [restrictedDirectory, "/remove:d", `*${userSid}`, "/Q"]);
      }
      const installPending = interruptedUpdater.install();
      assert.equal(interruptedUpdater.install(), installPending, "overlapping install requests share one operation");
      assert.equal((await installPending).state, "installing");
      await new Promise((done) => setTimeout(done, 350));
      assert.equal(interruptedUpdater.status().state, "error");
      assert.match(interruptedUpdater.status().reason, /安装程序启动失败/);
      assert.equal(interruptedUpdater.status().retry, "install");
      assert.equal(launchedWith.executable, interruptedEngine.installerPath);
      assert.deepEqual(launchedWith.args, [
        "--updated",
        "/S",
        "--force-run",
        `/D=${existingInstallation}`,
      ]);
      assert.equal(
        launchedWith.args.at(-1),
        `/D=${existingInstallation}`,
        "NSIS receives its install directory as its final argument",
      );
      assert.equal(interruptedEngine.installDirectory, existingInstallation);
      assert.equal(installCalls, 1, "an installer launch failure preserves its verified payload for retry");
      installerLaunchReady = true;
      assert.equal(interruptedEngine.quitAndInstallCalled, false);
      const launchRetry = interruptedUpdater.install();
      assert.equal(interruptedUpdater.install(), launchRetry, "overlapping install retries share one operation");
      assert.equal((await launchRetry).state, "installing");
      await new Promise((done) => setTimeout(done, 350));
      assert.equal(installCalls, 2, "the verified installer launches after a transient spawn failure");
      console.log(
        JSON.stringify({
          ok: true,
          realNsisEngine: true,
          realHttpDownload: true,
          corruptedDownloadRejected: true,
          checksumFailureRetry: true,
          interruptedDownloadRetry: true,
          windowsFileWritePermissionRetry: true,
          installerStartupFailureRetry: true,
          nsisArgumentsPreserveInstallDirectory: true,
          updaterProcessRestartRecovery: true,
          overlappingRequestsDeduplicated: true,
          downgradeBlocked: true,
          installerExecuted: false,
          isolated: true,
        }),
      );
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    } finally {
      await new Promise((done) => server.close(done));
      app.exit(process.exitCode || 0);
    }
  });
}
