import { lazy, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { usePresence } from "@/lib/motion";
import { useAppStore } from "@/lib/store";
import { useVault } from "@/lib/vault-state";
import { LazyDialog } from "./lazy-dialog";

const ComposerBody = lazy(() => import("./composer-body"));

export function Composer() {
  const open = useAppStore((s) => s.composerOpen);
  const kind = useAppStore((s) => s.composerKind);
  const editingId = useAppStore((s) => s.editingId);
  const close = useAppStore((s) => s.closeComposer);
  const captureId = useAppStore((s) => s.composerPreset?._captureId);
  const unlocked = useVault((s) => s.unlocked);
  const captured = useRef(false);
  if (open) captured.current = Boolean(captureId);
  const { mounted, shown } = usePresence(open, 180);
  // Closing clears `editingId`, so the exit would otherwise re-title itself
  // from "编辑" to "添加" halfway out.
  const last = useRef({ kind, editingId });
  const [sessionRevision, setSessionRevision] = useState(0);
  useEffect(
    () =>
      useAppStore.subscribe((state, previous) => {
        if (
          state.composerOpen &&
          (!previous.composerOpen ||
            state.composerKind !== previous.composerKind ||
            state.editingId !== previous.editingId ||
            state.composerPreset !== previous.composerPreset)
        ) {
          setSessionRevision((revision) => revision + 1);
        }
      }),
    [],
  );
  if (open) last.current = { kind, editingId };
  if (!mounted || (captured.current && (!open || !unlocked))) return null;
  return (
    <LazyDialog key={sessionRevision} title={t(last.current.editingId ? "编辑" : "添加")} onClose={close}>
      <ComposerBody
      kind={last.current.kind}
      editingId={last.current.editingId}
      shown={shown}
      onClose={close}
      />
    </LazyDialog>
  );
}
