import { useEffect, useMemo, type MouseEvent } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { calendarDay } from "../../electron/services/renewals.mjs";
import { assetCollections, assetRows } from "@/lib/asset-view";
import { formatBilling, formatMoney } from "@/lib/billing";
import { useDocuments } from "@/lib/documents";
import { t } from "@/lib/i18n";
import { openFromEvent } from "@/lib/open-asset";
import type { AssetRef } from "@/lib/operations";
import {
  confirmedRelations,
  resourceKey,
  resourceRows,
  type ResourceRow,
} from "@/lib/resource-relations.mjs";
import { KIND_LABEL } from "@/lib/status";
import { useAppStore } from "@/lib/store";
import { Button } from "./ui/button";
import { StatusBadge } from "./ui/status-badge";
import "./asset-organization.css";

const RELATED_PREVIEW = 3;

function needsAttention(row: ResourceRow) {
  return !row.pending && row.status !== "online";
}

function showDocumentError(error: unknown) {
  toast.error(error instanceof Error ? error.message : String(error));
}

function openRelated(event: MouseEvent<HTMLButtonElement>, row: ResourceRow) {
  if (row.kind !== "document") {
    openFromEvent(event, row.kind, row.id);
    return;
  }
  void useDocuments
    .getState()
    .open(row.id)
    .then(() => useAppStore.getState().setView("docs"))
    .catch(showDocumentError);
}

export function AssetBrief({
  asset,
  onOpenRelations,
}: {
  asset: AssetRef;
  onOpenRelations: (asset: AssetRef) => void;
}) {
  const assets = useAppStore(useShallow(assetCollections));
  const links = useAppStore((s) => s.links);
  const documents = useDocuments((s) => s.list);
  useEffect(() => {
    void useDocuments.getState().load().catch(showDocumentError);
  }, []);

  const key = resourceKey(asset);
  const base = useMemo(() => assetRows(assets), [assets]);
  const rows = useMemo(() => resourceRows(base, documents, assets), [base, documents, assets]);
  const relations = useMemo(
    () => confirmedRelations(rows, links, documents),
    [rows, links, documents],
  );
  const byKey = useMemo(() => new Map(rows.map((row) => [resourceKey(row), row])), [rows]);
  const { current, relationCount, related } = useMemo(() => {
    const related: ResourceRow[] = [];
    for (const { from, to } of relations) {
      const fromKey = resourceKey(from);
      const toKey = resourceKey(to);
      if (fromKey !== key && toKey !== key) continue;
      const neighbor = byKey.get(fromKey === key ? toKey : fromKey);
      if (neighbor) related.push(neighbor);
    }
    related.sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)));
    return {
      current: byKey.get(key),
      relationCount: related.length,
      related: related.filter((row) => row.kind !== "document" || asset.kind === "server"),
    };
  }, [byKey, relations, key, asset.kind]);

  if (!current) return null;
  const expires = calendarDay(current.expires);
  const charge = current.billing
    ? formatBilling(current.billing)
    : current.monthlyUsd == null
      ? null
      : t("{0}/月", formatMoney(current.monthlyUsd, "USD"));
  const showRelations = () => onOpenRelations({ kind: asset.kind, id: asset.id });

  return (
    <section className="asset-brief" aria-label={t("资产速览")}>
      <div className="asset-brief-meta">
        <strong>{t(KIND_LABEL[asset.kind])}</strong>
        <StatusBadge status={current.status} pending={current.pending} sonar={false} />
        {expires && <span>{t("到期 {0}", expires)}</span>}
        {charge && <span>{charge}</span>}
      </div>
      <div className="asset-brief-links">
        <Button variant="outline" onClick={showRelations}>
          <Link2 aria-hidden="true" />
          {t("关联图")} · {relationCount}
        </Button>
        {related.slice(0, RELATED_PREVIEW).map((row) => (
          <Button
            key={resourceKey(row)}
            variant="ghost"
            className="asset-brief-link"
            title={t(row.kind === "document" ? "文档" : KIND_LABEL[row.kind]) + " · " + row.name}
            onClick={(event) => openRelated(event, row)}
          >
            {needsAttention(row) && <span className="text-crit">{t("注意")} ·</span>}
            <span className="truncate">{row.name}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}
