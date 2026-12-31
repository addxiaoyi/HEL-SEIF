import { useRef, useState } from "react";
import { toast } from "sonner";
import { folderIdOf, restoreFolderMove } from "./asset-folders";
import { t } from "./i18n";
import { moveMailboxes, normalizeMailFolders } from "./mail-folders";
import { moveSecrets, normalizeSecretFolders } from "./secret-folders";
import { useAppStore } from "./store";
import { isWeb } from "./web";
import { flushWebStore } from "./web-store";

export function useFolderMove(kind: "mail" | "secret", source: string | null) {
  const [busy, setBusy] = useState(false);
  const moving = useRef(false);

  async function move(target: string, ids: readonly string[], clear: () => void) {
    if (moving.current || source === null || source === target || !ids.length) return false;

    const initial = useAppStore.getState();
    const list = kind === "mail" ? initial.mailboxes : initial.secrets;
    const folders = kind === "mail" ? initial.mailFolders : initial.secretFolders;
    const normalized =
      kind === "mail" ? normalizeMailFolders(folders) : normalizeSecretFolders(folders);
    if (target && !normalized.some((folder) => folder.id === target)) {
      toast.warning(t("目标分组已不存在，请重新选择。"));
      return false;
    }
    const picked = new Set(ids);
    const previous = new Map<string, string | undefined>();
    for (const item of list) {
      if (picked.has(item.id) && folderIdOf(item, normalized) === source) {
        previous.set(item.id, item.folderId);
      }
    }
    if (previous.size !== picked.size) {
      toast.warning(t("所选项目的分组已变更，请重新选择。"));
      return false;
    }

    const selected = [...previous.keys()];
    moving.current = true;
    setBusy(true);
    try {
      await useAppStore.setState((latest) =>
        kind === "mail"
          ? { mailboxes: moveMailboxes(latest.mailboxes, selected, target, normalized) }
          : { secrets: moveSecrets(latest.secrets, selected, target, normalized) },
      );

      if (isWeb()) {
        const outcome = await flushWebStore();
        if (outcome === "reloaded") return false;
        if (outcome === "failed") {
          await restore();
          return false;
        }
      }

      const saved = useAppStore.getState();
      const items = kind === "mail" ? saved.mailboxes : saved.secrets;
      let moved = 0;
      for (const item of items) {
        if (previous.has(item.id) && (item.folderId ?? "") === target) moved++;
      }
      // Another edit may have moved a selected item while the write was in flight.
      if (moved !== previous.size) {
        toast.warning(t("所选项目的分组已变更，请重新选择。"));
        return false;
      }

      clear();
      toast.success(t(kind === "mail" ? "邮箱已移动" : "密钥已移动"));
      return true;
    } catch (error) {
      await restore();
      console.error("[folder-move] Saving folder move failed", error);
      toast.error(t("未能保存分组移动，请重试。"));
      return false;
    } finally {
      moving.current = false;
      setBusy(false);
    }

    async function restore() {
      try {
        await useAppStore.setState((latest) =>
          kind === "mail"
            ? { mailboxes: restoreFolderMove(latest.mailboxes, previous, target) }
            : { secrets: restoreFolderMove(latest.secrets, previous, target) },
        );
      } catch (error) {
        console.error("[folder-move] Saving original folders failed", error);
        toast.error(t("未能保存原分组，请重试。"));
      }
    }
  }

  return { busy, move };
}
