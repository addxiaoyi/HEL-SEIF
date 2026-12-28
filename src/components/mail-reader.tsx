import { lazy } from "react";
import { hostBridge } from "@/lib/web-bridge";
import { t } from "@/lib/i18n";
import { useAppStore } from "@/lib/store";
import { useVault } from "@/lib/vault-state";
import { LazyDialog } from "./lazy-dialog";

const ReaderBody = lazy(() => import("./mail-reader-body"));

export function MailReader({ mailboxId, close }: { mailboxId: string; close: () => void }) {
  const mailbox = useAppStore((state) => state.mailboxes.find((item) => item.id === mailboxId));
  const unlocked = useVault((state) => state.unlocked);
  // 锁库后卸载整个阅读区，清除正文、收件人和附件的内存状态。
  if (!mailbox || !unlocked || !hostBridge()) return null;
  return (
    <LazyDialog key={mailboxId} title={t("收件箱")} onClose={close}>
      <ReaderBody mailbox={mailbox} close={close} />
    </LazyDialog>
  );
}
