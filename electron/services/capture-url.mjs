export function normalizeCapture(value) {
  if (!value || typeof value.url !== "string" || value.url.length > 4096)
    throw new Error("网站地址不正确。");
  const url = new URL(value.url);
  if (!["https:", "http:"].includes(url.protocol) || !url.hostname)
    throw new Error("仅支持 HTTP 或 HTTPS 网站。");
  // Paths and query strings can contain reset tokens, so only the site root crosses into Helself.
  return {
    url: `${url.origin}/`,
    title:
      typeof value.title === "string"
        ? value.title
            .replace(/\p{Cc}/gu, "")
            .trim()
            .slice(0, 120) || url.hostname
        : url.hostname,
  };
}

export function captureUrl(value) {
  const capture = normalizeCapture(value);
  const url = new URL("nanpad://capture");
  url.searchParams.set("url", capture.url);
  url.searchParams.set("title", capture.title);
  return url.href;
}
