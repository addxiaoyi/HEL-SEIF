const repository = "addxiaoyi/HEL-SEIF";
const website = "https://addxiaoyi.github.io/HEL-SEIF";
const api = "https://api.github.com/repos/" + repository + "/releases/latest";
const timeoutMs = 20_000;
const userAgent = "Helself-public-release-monitor";

function report(stage, detail) {
  console.log(new Date().toISOString() + " [" + stage + "] " + detail);
}

async function request(url, options = {}) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status < 500) return response;
      await response.body?.cancel();
      lastError = new Error("HTTP " + response.status);
    } catch (error) {
      lastError = error;
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }
  const reason = lastError?.cause?.code || lastError?.message || "network timeout";
  throw new Error("Public endpoint " + url + " remained unavailable after three attempts (" + reason + ").");
}

function requireStatus(response, expected, label) {
  if (response.status !== expected) {
    throw new Error(label + " returned HTTP " + response.status + ", expected HTTP " + expected + ".");
  }
}

const token = process.env.GITHUB_TOKEN;
const headers = {
  accept: "application/vnd.github+json",
  "user-agent": userAgent,
  ...(token ? { authorization: "Bearer " + token } : {}),
};
const releaseResponse = await request(api, { headers });
requireStatus(releaseResponse, 200, "GitHub latest-release API");
const release = await releaseResponse.json();
if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) {
  throw new Error("GitHub latest-release API did not return a published stable version.");
}

const version = release.tag_name.slice(1);
const onlineInstallerName = "Helself-" + version + "-online-setup.exe";
const expectedNames = [
  "Helself-" + version + "-browser-extension.zip",
  onlineInstallerName,
  "Helself-" + version + "-portable-x64.zip",
  "Helself-" + version + "-setup.exe",
  "Helself-" + version + "-setup.exe.blockmap",
  "latest.yml",
  "SHA256SUMS.txt",
  "WINDOWS-SIGNATURES.json",
];
const assets = new Map(release.assets.map((asset) => [asset.name, asset]));
if (expectedNames.some((name) => !assets.has(name))) {
  throw new Error("Release " + release.tag_name + " does not expose the complete eight-file attachment set.");
}
report("release", release.tag_name + " is public with all eight required Windows attachments");

for (const name of expectedNames) {
  const asset = assets.get(name);
  if (asset.state !== "uploaded" || !Number.isSafeInteger(asset.size) || asset.size < 1) {
    throw new Error("Release attachment " + name + " is not uploaded with a valid size.");
  }
  if (name === "latest.yml") continue;
  const method = name === onlineInstallerName ? "GET" : "HEAD";
  const response = await request(asset.browser_download_url, {
    method,
    headers: { "user-agent": userAgent },
  });
  requireStatus(response, 200, "Public download for " + name);
  const contentLength = Number(response.headers.get("content-length"));
  if (contentLength !== asset.size) {
    await response.body?.cancel();
    throw new Error("Public download for " + name + " advertises " + contentLength + " bytes, expected " + asset.size + ".");
  }
  if (method === "GET") {
    const payload = await response.arrayBuffer();
    if (payload.byteLength !== asset.size) {
      throw new Error("Public online installer returned " + payload.byteLength + " bytes, expected " + asset.size + ".");
    }
  }
  report("attachment", name + " returned HTTP 200 with " + asset.size + " bytes advertised; downloads=" + asset.download_count);
}

const updateAsset = assets.get("latest.yml");
const updateResponse = await request(updateAsset.browser_download_url, {
  headers: { "user-agent": userAgent },
});
requireStatus(updateResponse, 200, "Public latest.yml");
const updateMetadata = await updateResponse.text();
const installerName = "Helself-" + version + "-setup.exe";
const updateVersion = /^version:\s*["']?(\d+(?:\.\d+){2})["']?\s*$/m.exec(updateMetadata)?.[1];
if (updateVersion !== version) {
  throw new Error("Public latest.yml version does not match the latest stable Release.");
}
if (!updateMetadata.includes("path: " + installerName)) {
  throw new Error("Public latest.yml does not point to this Release's Windows installer.");
}
if (!/^\s+sha512:\s+\S+\s*$/m.test(updateMetadata)) {
  throw new Error("Public latest.yml is missing the application update integrity metadata.");
}
report("updates", "latest.yml identifies " + release.tag_name + " and its Windows installer");

for (const [path, requiredText] of [
  ["/", ["v" + version]],
  ["/guide.html", ["使用指南 · v" + version + "</p>", 'href="./#download"']],
]) {
  const response = await request(website + path, {
    headers: { "user-agent": userAgent },
  });
  requireStatus(response, 200, "Product page " + path);
  const html = await response.text();
  if (!requiredText.every((text) => html.includes(text))) {
    throw new Error("Product page " + path + " does not show the expected " + release.tag_name + " release state.");
  }
  const linkedNames = path === "/"
    ? [onlineInstallerName, installerName, "Helself-" + version + "-portable-x64.zip", "SHA256SUMS.txt", "WINDOWS-SIGNATURES.json"]
    : [];
  for (const name of linkedNames) {
    if (!html.includes(assets.get(name).browser_download_url)) {
      throw new Error("Product page " + path + " does not link to " + name + ".");
    }
  }
  report("website", path + " returned HTTP 200 with its " + release.tag_name + " download links");
}

report("result", "PASS public " + release.tag_name + " attachments, update metadata and product pages");
