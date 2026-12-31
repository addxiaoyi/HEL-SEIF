import type { StateStorage } from "zustand/middleware";
import { toast } from "sonner";
import { webApi, WebConflictError } from "./web";
import { createWebSaveQueue } from "./web-save-queue";
import { t } from "./i18n";

type WebSnapshot = { revision: string | null; value: string | null; epoch: number };

// undefined is uninitialized; null is the server revision of an empty library.
let revision: string | null | undefined;
let loadEpoch = 0;
let reload: (() => Promise<void>) | null = null;
let pendingHydration: WebSnapshot | null = null;
const SAVE_ERROR_ID = "web-store-save";

function showSaveError(error: unknown) {
  toast.error(t("保存失败：{0}", error instanceof Error ? error.message : String(error)), {
    id: SAVE_ERROR_ID,
    duration: Infinity,
    action: { label: t("重试"), onClick: () => saves.retry() },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function readSnapshot(): Promise<WebSnapshot> {
  const response = await webApi<unknown>("store");
  if (!isRecord(response)) throw new Error("Could not load web data");
  const { revision: nextRevision, data } = response;
  if (nextRevision === null && data === null)
    return { revision: null, value: null, epoch: loadEpoch };
  if (
    typeof nextRevision !== "string" ||
    !isRecord(data) ||
    !isRecord(data.state) ||
    (data.version !== undefined && data.version !== 0)
  ) {
    throw new Error("Could not load web data");
  }
  return { revision: nextRevision, value: JSON.stringify(data), epoch: loadEpoch };
}

/** Called after Zustand reports that the matching snapshot was merged. */
export function commitWebHydration() {
  if (!pendingHydration || pendingHydration.epoch !== loadEpoch) return false;
  revision = pendingHydration.revision;
  saves.acknowledge(pendingHydration.value);
  pendingHydration = null;
  return true;
}

const saves = createWebSaveQueue({
  async write(value) {
    loadEpoch++;
    const response = await webApi<{ revision?: unknown }>("store", {
      method: "PUT",
      body: { revision, data: JSON.parse(value) },
    });
    if (typeof response.revision !== "string")
      throw new Error("Save response did not include a revision");
    revision = response.revision;
    pendingHydration = null;
    toast.dismiss(SAVE_ERROR_ID);
  },
  isConflict: (error) => error instanceof WebConflictError,
  async recover() {
    loadEpoch++;
    const snapshot = await readSnapshot();
    pendingHydration = { ...snapshot, epoch: loadEpoch };
    if (!reload) throw new Error("Could not reload web data");
    await reload();
    if (pendingHydration) throw new Error("Web data was not rehydrated");
    toast.dismiss(SAVE_ERROR_ID);
    toast.warning(t("资料已在另一台设备更新，已载入最新内容；刚才的修改请再做一次"));
  },
  onError: showSaveError,
});

export async function flushWebStore(): Promise<"saved" | "reloaded" | "failed"> {
  try {
    return await saves.flush();
  } catch (error) {
    showSaveError(error);
    return "failed";
  }
}

export const webStorage: StateStorage = {
  async getItem() {
    if (pendingHydration) return pendingHydration.value;
    if (saves.hasPending() && !saves.isRecovering()) return saves.latest();
    const startedAt = loadEpoch;
    const snapshot = await readSnapshot();
    if (startedAt !== loadEpoch || saves.hasPending() || saves.isRecovering())
      return saves.latest();
    pendingHydration = snapshot;
    return snapshot.value;
  },
  setItem: (_name, value) => {
    if (revision !== undefined) saves.enqueue(value);
  },
  removeItem: () => {},
};

/** Load the shared snapshot, then check for changes when the page is visible. */
export function startWebSync(
  rehydrate: () => Promise<void>,
  onLoadState: (state: "loading" | "failed") => void,
) {
  reload = rehydrate;
  let checking = false;
  const check = async () => {
    // The first load must proceed even in a background tab. Later polling waits
    // for visibility so a hidden tab does not keep requesting full snapshots.
    if (
      checking ||
      reload !== rehydrate ||
      (document.visibilityState !== "visible" && revision !== undefined)
    )
      return;
    if (saves.hasPending()) {
      saves.retry();
      return;
    }
    checking = true;
    const startedAt = loadEpoch;
    try {
      if (revision === undefined) onLoadState("loading");
      const snapshot = await readSnapshot();
      if (reload !== rehydrate || startedAt !== loadEpoch || saves.hasPending()) return;
      if (snapshot.revision !== revision) {
        pendingHydration = snapshot;
        await rehydrate();
        if (pendingHydration) throw new Error("Web data was not rehydrated");
      }
    } catch (error) {
      console.warn("[web-store] Could not load shared data", error);
      if (reload === rehydrate && revision === undefined) onLoadState("failed");
    } finally {
      checking = false;
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "hidden") saves.retry();
    else void check();
  };
  const onHide = () => saves.retry();
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!saves.hasPending()) return;
    saves.retry();
    event.preventDefault();
    event.returnValue = "";
  };
  window.addEventListener("focus", onVisible);
  window.addEventListener("online", onVisible);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("beforeunload", onBeforeUnload);
  const interval = setInterval(onVisible, 60_000);
  void check();
  return {
    retry: () => void check(),
    stop() {
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      clearInterval(interval);
      if (reload === rehydrate) reload = null;
    },
  };
}
