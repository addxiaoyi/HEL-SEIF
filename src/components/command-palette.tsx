import { lazy, useEffect } from "react";
import { usePresence } from "@/lib/motion";
import { useAppStore } from "@/lib/store";
import { t } from "@/lib/i18n";
import { LazyDialog } from "./lazy-dialog";

const Palette = lazy(() => import("./command-palette-content"));

export function CommandPalette() {
  const open = useAppStore((s) => s.commandOpen);
  const setOpen = useAppStore((s) => s.setCommandOpen);
  const { mounted, shown } = usePresence(open, 160);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && useAppStore.getState().commandOpen) {
        e.preventDefault();
        setOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useAppStore.getState().commandOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  if (!mounted) return null;
  const close = () => setOpen(false);
  return (
    <LazyDialog title={t("搜索资产、文档与操作")} onClose={close}>
      <Palette shown={shown} onClose={close} />
    </LazyDialog>
  );
}
