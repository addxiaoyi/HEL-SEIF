import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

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

export function parseCaptureUrl(value) {
  if (typeof value !== "string" || value.length > 8192) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "nanpad:" ||
      url.hostname !== "capture" ||
      !["", "/"].includes(url.pathname) ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    )
      return null;
    if (
      [...url.searchParams.keys()].some((key) => !["url", "title"].includes(key)) ||
      url.searchParams.getAll("url").length !== 1 ||
      url.searchParams.getAll("title").length > 1
    )
      return null;
    return normalizeCapture({
      url: url.searchParams.get("url"),
      title: url.searchParams.get("title"),
    });
  } catch {
    return null;
  }
}

export class CaptureQueue {
  #items = [];
  #queue = Promise.resolve();

  constructor(file = null) {
    this.file = file;
  }

  async load() {
    if (!this.file) return;
    try {
      const saved = JSON.parse(await readFile(this.file, "utf8"));
      const items = [];
      for (const item of Array.isArray(saved) ? saved.slice(-10) : []) {
        if (!item || typeof item.id !== "string" || !item.id) continue;
        try {
          const capture = normalizeCapture(item);
          if (!items.some((entry) => entry.id === item.id || entry.url === capture.url))
            items.push({ ...capture, id: item.id });
        } catch {
          continue;
        }
      }
      this.#items = items;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      this.#items = [];
    }
  }

  #enqueue(work) {
    const task = this.#queue.then(work);
    this.#queue = task.catch(() => {});
    return task;
  }

  async #save(items) {
    if (!this.file) return;
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(temporary, JSON.stringify(items), "utf8");
    await rename(temporary, this.file);
  }

  add(value) {
    return this.#enqueue(async () => {
      const capture = parseCaptureUrl(value);
      if (!capture || this.#items.length >= 10) return false;
      if (this.#items.some((item) => item.url === capture.url)) return false;
      const next = [...this.#items, { ...capture, id: randomUUID() }];
      await this.#save(next);
      this.#items = next;
      return true;
    });
  }

  list() {
    return this.#items.map((item) => ({ ...item }));
  }

  discard(id) {
    return this.#enqueue(async () => {
      const next = this.#items.filter((item) => item.id !== id);
      if (next.length === this.#items.length) return false;
      await this.#save(next);
      this.#items = next;
      return true;
    });
  }
}
