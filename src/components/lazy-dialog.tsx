import { Suspense, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { EditorDialog } from "./ui/editor-dialog";
import { ViewErrorBoundary } from "./view-error-boundary";

export function LazyDialog({
  children,
  title,
  onClose,
}: {
  children: ReactNode;
  title: string;
  onClose: () => void;
}) {
  const loading = (
    <EditorDialog title={title} onClose={onClose}>
      <p role="status" className="text-sm text-muted">{t("正在加载…")}</p>
    </EditorDialog>
  );
  return (
    <ViewErrorBoundary>
      <Suspense fallback={loading}>{children}</Suspense>
    </ViewErrorBoundary>
  );
}
