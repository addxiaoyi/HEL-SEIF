import { Suspense, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { ViewErrorBoundary } from "./view-error-boundary";

export function LazyView({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const loading = (
    <div role="status" className="p-6 text-sm text-muted">
      {t("正在加载…")}
    </div>
  );
  return (
    <ViewErrorBoundary>
      <Suspense fallback={fallback ?? loading}>{children}</Suspense>
    </ViewErrorBoundary>
  );
}
