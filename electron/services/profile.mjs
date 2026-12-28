import { readFile, writeFile, rename, mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { validateImageDataUrl } from "./image-data.mjs";

export const LEGACY_PROFILE_FILE = "main-identity.enc";
const MAX_NAME_LENGTH = 40;

export function readLegacyProfile(serialized) {
  if (typeof serialized !== "string") return;
  try {
    const saved = JSON.parse(serialized);
    if (saved?.version !== 1) return;
    const identity = saved.identity;
    if (identity === null) return null;
    if (!identity || typeof identity !== "object" || Array.isArray(identity)) return;
    return {
      syncName: identity.syncName,
      syncAvatar: identity.syncAvatar,
      profile: { name: identity.profile?.name, username: identity.profile?.username },
      avatarDataUrl: identity.avatarDataUrl,
    };
  } catch {
    // 其他版本格式的记录继续留给原版本处理。
  }
}

export function decryptLegacyProfile(ciphertext, storage) {
  if (!ciphertext?.length) return;
  try {
    if (!storage?.isEncryptionAvailable() || storage.getSelectedStorageBackend?.() === "basic_text")
      return;
    return storage.decryptString(ciphertext);
  } catch {
    // 系统安全存储只允许原设备和账户解密。
  }
}

export function encryptLegacyProfile(serialized, storage) {
  if (typeof serialized !== "string") return;
  try {
    if (!storage?.isEncryptionAvailable() || storage.getSelectedStorageBackend?.() === "basic_text")
      return;
    return storage.encryptString(serialized);
  } catch {
    // 系统安全存储不可用时不把旧身份明文写入备份。
  }
}

export function mergeLegacyProfile(local, legacy, normalizeImage = validateImageDataUrl) {
  const displayName = legacy?.profile?.name || legacy?.profile?.username;
  const name =
    legacy?.syncName === true && typeof displayName === "string" && displayName.trim()
      ? displayName.slice(0, MAX_NAME_LENGTH)
      : local.name;
  let avatarDataUrl = local.avatarDataUrl;
  if (legacy?.syncAvatar === true && legacy.avatarDataUrl) {
    try {
      avatarDataUrl = normalizeImage(legacy.avatarDataUrl) || local.avatarDataUrl;
    } catch {
      // 旧头像无法校验时保留本机头像。
    }
  }
  return { name, avatarDataUrl };
}

export class ProfileService {
  constructor(file, vault, normalizeImage = validateImageDataUrl, legacyFile, safeStorage) {
    this.file = file;
    this.vault = vault;
    this.normalizeImage = normalizeImage;
    this.legacyFile = legacyFile;
    this.safeStorage = safeStorage;
    this.queue = Promise.resolve();
  }
  get() {
    return this.#enqueue(() => this.#read());
  }
  async #read() {
    let avatarDataUrl = "";
    let profile = {};
    try {
      profile = JSON.parse(await readFile(this.file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw new Error("个人资料读取失败，请检查数据目录。");
    }
    const name = typeof profile?.name === "string" ? profile.name : "";
    try {
      avatarDataUrl = this.normalizeImage(profile?.avatarDataUrl);
    } catch {
      // 损坏的旧头像不应阻止用户访问已有资料和密钥库。
    }
    const local = await this.#migrate({ name, avatarDataUrl });
    const status = await this.vault.status();
    return {
      ...local,
      ready: Boolean(local.name && status.exists),
      vaultExists: status.exists,
    };
  }
  async #migrate(local) {
    if (!this.legacyFile || !this.safeStorage) return local;
    let encrypted;
    try {
      encrypted = await readFile(this.legacyFile);
    } catch (error) {
      if (error.code === "ENOENT") return local;
      throw new Error("旧版个人资料迁移失败，请检查资料目录。");
    }
    const legacy = readLegacyProfile(decryptLegacyProfile(encrypted, this.safeStorage));
    if (legacy === undefined) return local;
    const next = mergeLegacyProfile(local, legacy, this.normalizeImage);
    if (next.name !== local.name || next.avatarDataUrl !== local.avatarDataUrl)
      await this.#write(next);
    await rm(this.legacyFile, { force: true });
    return next;
  }
  async #write(profile) {
    await mkdir(dirname(this.file), { recursive: true });
    const temporary = this.file + ".tmp";
    await writeFile(temporary, JSON.stringify(profile), "utf8");
    await rename(temporary, this.file);
  }
  #enqueue(run) {
    const task = this.queue.then(run);
    this.queue = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  save({ name, password, avatarDataUrl } = {}) {
    return this.#enqueue(async () => {
      if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_NAME_LENGTH)
        throw new Error("姓名需要 1 至 40 个字符。");
      const current = await this.#read();
      const avatar =
        avatarDataUrl === undefined ? current.avatarDataUrl : this.normalizeImage(avatarDataUrl);
      if (!current.ready) {
        if (current.vaultExists) await this.vault.unlock(password ?? "");
        else {
          if (typeof password !== "string" || password.length < 10 || password.length > 256)
            throw new Error("主密码需要 10 至 256 个字符。");
          await this.vault.create(password);
        }
      }
      await this.#write({ name: name.trim(), avatarDataUrl: avatar });
      return this.#read();
    });
  }
}
