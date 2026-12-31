import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SetStateAction } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ListChecks,
  Network,
  Pencil,
  Search,
  X,
} from "lucide-react";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/lib/store";
import { useAssetSelectionStore } from "@/lib/asset-selection";
import { useSettings } from "@/lib/settings";
import { useDocuments } from "@/lib/documents";
import {
  confirmedRelations,
  relatedResources,
  resourceImpact,
  resourceKey,
  resourceRows,
} from "@/lib/resource-relations.mjs";
import {
  activeServiceType,
  assetCollections,
  assetRows,
  filterAssetRows,
  VIEW_ASSET_KIND,
  type AssetRow,
} from "@/lib/asset-view";
import type { AssetKind } from "@/lib/types";
import { formatBilling } from "@/lib/billing";
import { refKey } from "@/lib/operations";
import { KIND_LABEL } from "@/lib/status";
import { t, getLocale, intlLocale } from "@/lib/i18n";
import { daysUntil, formatDate, formatUsd } from "@/lib/utils";
import { openFromEvent } from "@/lib/open-asset";
import { AssetOrganizer } from "./asset-organizer";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/input";
import { StatusBadge } from "./ui/status-badge";
import { DnsManager } from "./integrations/dns-manager";
import "./asset-organization.css";

const AssetGraph = lazy(() => import("./asset-graph"));
const SELECTION_PREVIEW_LIMIT = 4;

export function AssetWorkspace() {
  const assets = useAppStore(useShallow(assetCollections));
  const { view, query, filter, tagFilter } = useAppStore(
    useShallow((state) => ({
      view: state.view,
      query: state.query,
      filter: state.filter,
      tagFilter: state.tagFilter,
    })),
  );
  const configuredLayout = useSettings((state) => state.assetLayout);
  const savedServiceType = useSettings((state) =>
    view === "services" ? state.serviceTypeFilter : "all",
  );
  const serviceTypeId = activeServiceType(assets.assetTypes, savedServiceType);
  const layout = view === "relations" ? "graph" : configuredLayout;
  const graph = layout === "graph";
  const relationFocus = useAppStore((state) => (view === "relations" ? state.relationFocus : null));
  const links = useAppStore((state) => (graph ? state.links : undefined));
  const documents = useDocuments(
    useShallow((state) =>
      graph
        ? state.list.map((doc) =>
            state.status[doc.id] && state.status[doc.id] !== "saved"
              ? (state.savedSummaries[doc.id] ?? doc)
              : doc,
          )
        : undefined,
    ),
  );
  const kind = VIEW_ASSET_KIND[view];
  const [all, setAll] = useState(false);
  const selection = useAssetSelectionStore((state) => state.selection);
  const setSelection = useAssetSelectionStore((state) => state.setSelection);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState("");
  const loadDocuments = useCallback(async (force = false) => {
    setDocumentsLoading(true);
    setDocumentsError("");
    try {
      await useDocuments.getState().load(force);
    } catch (error) {
      setDocumentsError(error instanceof Error ? error.message : t("无法读取文档列表。"));
    } finally {
      setDocumentsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (layout === "graph") void loadDocuments();
  }, [layout, loadDocuments]);
  const base = useMemo(() => assetRows(assets), [assets]);
  const rowByKey = useMemo(() => new Map(base.map((row) => [refKey(row), row])), [base]);
  const picked = useMemo(() => {
    const keys: string[] = [];
    const rows: AssetRow[] = [];
    for (const key of Object.keys(selection)) {
      if (!selection[key]) continue;
      const row = rowByKey.get(key);
      if (!row) continue;
      keys.push(key);
      rows.push(row);
    }
    return { keys, rows, entries: rows.map(({ kind, id, name }) => ({ kind, id, label: name })) };
  }, [rowByKey, selection]);
  useEffect(() => {
    setSelection((current) => {
      let next: RowSelectionState | null = null;
      for (const key of Object.keys(current)) {
        if (rowByKey.has(key)) continue;
        next ??= { ...current };
        delete next[key];
      }
      return next ?? current;
    });
  }, [rowByKey, setSelection]);
  function clearSelection() {
    setSelectedOnly(false);
    setSelection({});
  }
  function removeSelection(key: string) {
    setSelection((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }
  const rows = useMemo(
    () => filterAssetRows(base, view, query, filter === "attention", tagFilter, serviceTypeId),
    [base, view, query, filter, tagFilter, serviceTypeId],
  );
  const filteredKeys = useMemo(() => new Set(rows.map(refKey)), [rows]);
  const selectedCount = picked.keys.length;
  const hiddenCount = picked.keys.reduce((count, key) => count + Number(!filteredKeys.has(key)), 0);
  const visibleSelectedCount = picked.keys.length - hiddenCount;
  const unselectedCount = rows.length - visibleSelectedCount;
  const tableRows = selectedOnly ? picked.rows.filter((row) => row.kind === kind) : rows;
  const overflowCount = selectedCount - SELECTION_PREVIEW_LIMIT;
  const reviewSelection = () => setSelectedOnly((current) => !current);

  function selectFilteredRows() {
    setSelection((current) => {
      const next = { ...current };
      for (const key of filteredKeys) next[key] = true;
      return next;
    });
  }
  const resources = useMemo(
    () => (documents ? resourceRows(base, documents, assets) : []),
    [assets, base, documents],
  );
  const relations = useMemo(
    () => (documents ? confirmedRelations(resources, links, documents) : []),
    [resources, links, documents],
  );
  const impact = useMemo(
    () =>
      relationFocus?.impact
        ? resourceImpact(resources, relations, assets.services ?? [], relationFocus)
        : null,
    [assets.services, relationFocus, relations, resources],
  );
  const graphRelations = impact ? impact.relations : relations;
  const graphRows = useMemo(() => {
    if (!graph) return [];
    if (impact) {
      const search = query.trim().toLocaleLowerCase();
      if (!search) return impact.rows;
      const matches = impact.rows.filter((row) => row.search.includes(search));
      return relatedResources(impact.rows, impact.relations, matches);
    }
    if (view !== "relations" && !all) return relatedResources(resources, relations, rows);
    const visible = relationFocus
      ? relatedResources(resources, relations, [relationFocus])
      : resources;
    const search = query.trim().toLocaleLowerCase();
    const scoped = search
      ? relatedResources(
          visible,
          relations,
          visible.filter((row) => row.search.includes(search)),
        )
      : visible;
    if (!relationFocus) return scoped;
    const id = resourceKey(relationFocus);
    const index = scoped.findIndex((row) => resourceKey(row) === id);
    return index > 0
      ? [scoped[index], ...scoped.slice(0, index), ...scoped.slice(index + 1)]
      : scoped;
  }, [all, graph, impact, query, relationFocus, relations, resources, rows, view]);
  const showAllRelations = () => useAppStore.setState({ relationFocus: null });
  return (
    <div className="asset-workspace">
      <div className="workspace-summary flex flex-wrap items-center justify-between gap-2">
        <span>
          {layout === "graph"
            ? t("{0} 项资源", graphRows.length.toLocaleString(intlLocale()))
            : t("{0} 项资产", tableRows.length.toLocaleString(intlLocale()))}
        </span>
        {relationFocus && (
          <Button size="sm" variant="ghost" onClick={showAllRelations}>
            {t("显示全部资源")}
          </Button>
        )}
        {graph && view !== "relations" && (
          <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
            {t(all ? "当前资产与关联资源" : "全部资源")}
          </Button>
        )}
        {graph && view === "relations" && (
          <label className="asset-list-search">
            <Search className="asset-list-search-icon" aria-hidden="true" />
            <Input
              aria-label={t("筛选关系图")}
              value={query}
              onChange={(event) => useAppStore.getState().setQuery(event.target.value)}
              placeholder={t("筛选关系图")}
              className="h-9 pl-9 text-meta"
            />
          </label>
        )}
      </div>
      {(selectedCount > 0 || (!graph && selectedOnly)) && (
        <section className="asset-selection-tray" aria-label={t("已选资产")}>
          <div className="asset-selection-tray-heading">
            <p className="asset-selection-tray-count" role="status">
              <ListChecks aria-hidden="true" />
              <span>{t("已选 {0} 项资产", selectedCount)}</span>
              {!graph && !selectedOnly && hiddenCount > 0 && (
                <small>{t("{0} 项不在当前筛选中", hiddenCount)}</small>
              )}
            </p>
            <div className="asset-selection-tray-actions">
              {!graph && (
                <Button
                  variant={selectedOnly ? "secondary" : "ghost"}
                  size="sm"
                  aria-pressed={selectedOnly}
                  onClick={reviewSelection}
                >
                  {t("仅看已选")}
                </Button>
              )}
              {!graph && !selectedOnly && unselectedCount > 0 && (
                <Button variant="ghost" size="sm" onClick={selectFilteredRows}>
                  {t("选中筛选中其余 {0} 项", unselectedCount)}
                </Button>
              )}
              {selectedCount > 0 && (
                <>
                  <Button variant="ghost" size="sm" onClick={clearSelection}>
                    {t("清除已选")}
                  </Button>
                  <AssetOrganizer
                    initial={picked.keys}
                    entries={picked.entries}
                    onApplied={clearSelection}
                  />
                </>
              )}
            </div>
          </div>
          {selectedCount > 0 && (
            <ul className="asset-selection-chips" aria-label={t("选择的资产")}>
              {picked.rows.slice(0, SELECTION_PREVIEW_LIMIT).map((row) => {
                const key = refKey(row);
                return (
                  <li key={key}>
                    <span className="asset-selection-chip-name" title={row.name}>
                      {row.name}
                    </span>
                    <span className="asset-selection-chip-kind">{t(KIND_LABEL[row.kind])}</span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("从选择中移除 {0}", row.name)}
                      onClick={() => removeSelection(key)}
                    >
                      <X />
                    </Button>
                  </li>
                );
              })}
              {overflowCount > 0 && (
                <li
                  className="asset-selection-overflow"
                  aria-label={t("另有 {0} 项资产", overflowCount)}
                >
                  +{overflowCount.toLocaleString(intlLocale())}
                </li>
              )}
            </ul>
          )}
        </section>
      )}
      {documentsLoading && (
        <p className="text-sm text-muted" role="status">
          {t("正在读取文档列表…")}
        </p>
      )}
      {documentsError && (
        <div className="flex flex-wrap items-center gap-2 py-2" role="alert">
          <p className="text-sm text-crit">{documentsError}</p>
          <Button size="sm" variant="ghost" onClick={() => void loadDocuments(true)}>
            {t("重试")}
          </Button>
        </div>
      )}
      {graph && (query.trim() || (!all && serviceTypeId)) && graphRows.length === 0 && (
        <p className="workspace-empty">{t("没有匹配的资源")}</p>
      )}
      {layout === "graph" ? (
        <Suspense
          fallback={
            <p className="workspace-empty" role="status">
              {t("读取中…")}
            </p>
          }
        >
          <AssetGraph
            rows={graphRows}
            resources={resources}
            relations={relations}
            graphRelations={graphRelations}
            impact={Boolean(impact)}
            impactServiceCount={impact?.serviceCount}
          />
        </Suspense>
      ) : tableRows.length === 0 ? (
        <p className="workspace-empty">{t(selectedOnly ? "尚未选择资产" : "没有匹配的资产")}</p>
      ) : (
        <AssetTable
          key={selectedOnly ? "selected" : "filtered"}
          rows={tableRows}
          kind={kind}
          selection={selection}
          onSelectionChange={setSelection}
        />
      )}
    </div>
  );
}

/** 各类资产在表格里关心的列不同：主机看 CPU 与内存，AI 订阅看用量与续费，域名看注册商与 NS。 */
declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 声明合并要求泛型参数与原接口一致
  interface ColumnMeta<TData, TValue> {
    width?: number;
  }
}

const SECRET_KIND_LABEL: Record<string, string> = {
  api: "API 密钥",
  ssh: "SSH 密钥",
  password: "密码",
  token: "访问令牌",
  account: "账号",
};
const MAIL_KIND_LABEL: Record<string, string> = {
  mailbox: "邮箱",
  alias: "别名",
  forward: "转发",
};
const SERVICE_CATEGORY_LABEL: Record<string, string> = {
  worker: "Workers",
  blog: "博客",
  mail: "邮件",
  custom: "自建服务",
};

function AssetTable({
  rows,
  kind,
  selection,
  onSelectionChange,
}: {
  rows: AssetRow[];
  kind?: AssetKind;
  selection: RowSelectionState;
  onSelectionChange: (updater: SetStateAction<RowSelectionState>) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: "name", desc: false }]);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 25 });
  const [dns, setDns] = useState<AssetRow | null>(null);
  const tableRegion = useRef<HTMLDivElement>(null);
  const locale = getLocale();
  const columns = useMemo<ColumnDef<AssetRow>[]>(() => {
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    const dash = "-";
    const name = (header: string): ColumnDef<AssetRow> => ({
      accessorKey: "name",
      header,
      meta: { width: 210 },
      sortingFn: (a, b) => collator.compare(a.original.name, b.original.name),
      cell: ({ row }) => (
        <button
          className="asset-name"
          onClick={(e) => openFromEvent(e, row.original.kind, row.original.id)}
        >
          <span>{row.original.name}</span>
          <small>{row.original.detail}</small>
        </button>
      ),
    });
    const type: ColumnDef<AssetRow> = {
      accessorKey: "kind",
      header: t("类型"),
      meta: { width: 90 },
      cell: ({ row }) => t(KIND_LABEL[row.original.kind]),
    };
    const status: ColumnDef<AssetRow> = {
      accessorKey: "status",
      header: t("状态"),
      meta: { width: 90 },
      sortingFn: (a, b) =>
        ({ offline: 0, warning: 1, online: 2 })[a.original.status] -
        { offline: 0, warning: 1, online: 2 }[b.original.status],
      cell: ({ row }) => (
        <StatusBadge status={row.original.status} pending={row.original.pending} />
      ),
    };
    const expires = (header: string): ColumnDef<AssetRow> => ({
      accessorKey: "expires",
      header,
      meta: { width: 140 },
      sortUndefined: "last",
      cell: ({ row }) => {
        const value = row.original.expires;
        if (!value) return dash;
        const days = daysUntil(value);
        return (
          <span className="table-stack">
            <span>{formatDate(value)}</span>
            {Number.isFinite(days) && (
              <small className={days <= 7 ? "table-stack-warn" : undefined}>
                {days <= 0 ? t("已过期") : t("{0} 天后", days)}
              </small>
            )}
          </span>
        );
      },
    });
    const metric = (id: "cpu" | "memory" | "disk", header: string): ColumnDef<AssetRow> => ({
      accessorKey: id,
      header,
      meta: { width: 76 },
      sortUndefined: "last",
      cell: ({ row }) => percent(row.original[id]),
    });
    const text = (
      id: string,
      header: string,
      value: (row: AssetRow) => string | undefined,
      width = 110,
    ): ColumnDef<AssetRow> => ({
      id,
      header,
      meta: { width },
      accessorFn: (row) => value(row) ?? "",
      sortingFn: (a, b) => collator.compare(value(a.original) ?? "", value(b.original) ?? ""),
      cell: ({ row }) => <span className="table-ellipsis">{value(row.original) || dash}</span>,
    });
    const cost: ColumnDef<AssetRow> = {
      id: "cost",
      header: t("费用"),
      meta: { width: 100 },
      accessorFn: (row) => row.billing?.amount ?? row.monthlyUsd ?? -1,
      cell: ({ row }) =>
        row.original.billing
          ? formatBilling(row.original.billing)
          : row.original.monthlyUsd === undefined
            ? dash
            : formatUsd(row.original.monthlyUsd),
    };
    const tags: ColumnDef<AssetRow> = {
      id: "tags",
      header: t("标签"),
      meta: { width: 110 },
      enableSorting: false,
      cell: ({ row }) => (
        <div className="table-tags">
          {row.original.tags.map((tag) => (
            <button key={tag} title={tag} onClick={() => useAppStore.getState().toggleTag(tag)}>
              {tag}
            </button>
          ))}
        </div>
      ),
    };
    const actions: ColumnDef<AssetRow> = {
      id: "actions",
      header: t("操作"),
      meta: { width: kind === "domain" ? 128 : 94 },
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center">
          {row.original.kind === "domain" &&
            row.original.integration?.provider === "cloudflare" &&
            row.original.integration.resourceType === "zone" && (
              <Button
                size="icon-sm"
                variant="ghost"
                title={t("管理 DNS")}
                aria-label={t("管理 {0} 的 DNS", row.original.name)}
                onClick={() => setDns(row.original)}
              >
                <Network className="size-4" />
              </Button>
            )}
          <Button
            size="icon-sm"
            variant="ghost"
            title={t("资产详情")}
            aria-label={t("查看 {0}", row.original.name)}
            onClick={(e) => openFromEvent(e, row.original.kind, row.original.id)}
          >
            <ExternalLink className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={t("编辑")}
            aria-label={t("编辑 {0}", row.original.name)}
            onClick={() => useAppStore.getState().openComposer(row.original.kind, row.original.id)}
          >
            <Pencil className="size-4" />
          </Button>
        </div>
      ),
    };
    switch (kind) {
      case "server":
        return [
          name(t("主机")),
          status,
          metric("cpu", "CPU"),
          metric("memory", t("内存")),
          metric("disk", t("磁盘")),
          text("system", t("系统 / 地区"), (r) => [r.os, r.region].filter(Boolean).join(" · ")),
          expires(t("到期 / 续费")),
          cost,
          tags,
          actions,
        ];
      case "domain":
        return [
          name(t("域名")),
          status,
          expires(t("到期时间")),
          text("registrar", t("注册商"), (r) => r.registrar),
          text("dns", t("DNS 服务商"), (r) => r.dns),
          text("autoRenew", t("续费方式"), (r) =>
            r.autoRenew === undefined ? undefined : r.autoRenew ? t("自动续费") : t("手动续费"),
          ),
          cost,
          tags,
          actions,
        ];
      case "cert":
        return [
          name(t("证书域名")),
          status,
          expires(t("到期时间")),
          text("issuer", t("颁发者"), (r) => r.issuer, 180),
          tags,
          actions,
        ];
      case "ai":
        return [
          name(t("账号")),
          status,
          text("provider", t("服务商"), (r) => r.provider),
          text("plan", t("套餐"), (r) => r.plan),
          text("usage", t("额度 / 用量"), (r) => r.usageText, 150),
          expires(t("续费日")),
          {
            accessorKey: "monthlyUsd",
            header: t("月费"),
            meta: { width: 94 },
            sortUndefined: "last",
            cell: ({ row }) =>
              row.original.monthlyUsd === undefined ? dash : formatUsd(row.original.monthlyUsd),
          },
          tags,
          actions,
        ];
      case "mail":
        return [
          name(t("邮箱地址")),
          status,
          text(
            "mailKind",
            t("类型"),
            (r) => (r.mailKind ? t(MAIL_KIND_LABEL[r.mailKind]) : undefined),
            90,
          ),
          {
            accessorKey: "mailUsedPct",
            header: t("容量已用"),
            meta: { width: 100 },
            sortUndefined: "last",
            cell: ({ row }) => percent(row.original.mailUsedPct),
          },
          tags,
          actions,
        ];
      case "secret":
        return [
          name(t("名称")),
          text(
            "secretKind",
            t("类型"),
            (r) => (r.secretKind ? t(SECRET_KIND_LABEL[r.secretKind] ?? r.secretKind) : undefined),
            110,
          ),
          {
            accessorKey: "lastRotated",
            header: t("上次轮换"),
            meta: { width: 130 },
            sortUndefined: "last",
            cell: ({ row }) =>
              row.original.lastRotated ? formatDate(row.original.lastRotated) : dash,
          },
          tags,
          actions,
        ];
      case "service":
        return [
          name(t("名称")),
          status,
          text(
            "category",
            t("类型"),
            (r) =>
              r.serviceTypeName ??
              (r.serviceCategory
                ? t(SERVICE_CATEGORY_LABEL[r.serviceCategory] ?? r.serviceCategory)
                : undefined),
          ),
          text("provider", t("服务商"), (r) => r.provider),
          text("url", t("地址"), (r) => r.url?.replace(/^https?:\/\//, ""), 170),
          expires(t("到期 / 续费")),
          cost,
          tags,
          actions,
        ];
      default:
        return [name(t("名称")), type, status, expires(t("到期 / 续费")), cost, tags, actions];
    }
  }, [locale, kind]);
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, pagination, rowSelection: selection },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    onRowSelectionChange: onSelectionChange,
    getRowId: refKey,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const columnWidth = table
    .getVisibleLeafColumns()
    .reduce((sum, column) => sum + (column.columnDef.meta?.width ?? 120), 0);

  function returnToTable() {
    requestAnimationFrame(() => {
      const region = tableRegion.current;
      if (!region) return;
      // Start above the sticky filters so the first row is reachable after paging.
      region.closest("[data-workspace-scroll]")?.scrollTo({ top: 0, behavior: "instant" });
      region.focus({ preventScroll: true });
    });
  }

  function previousPage() {
    table.previousPage();
    returnToTable();
  }

  function nextPage() {
    table.nextPage();
    returnToTable();
  }

  function changePageSize(value: string) {
    table.setPageSize(Number(value));
    returnToTable();
  }

  return (
    <>
      <div
        ref={tableRegion}
        className="asset-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={t("资产表格")}
      >
        <table
          className="asset-table asset-table-selectable"
          style={{ minWidth: `calc(var(--asset-selection-width) + ${columnWidth}px)` }}
        >
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                <th scope="col" className="asset-selection-cell">
                  <label className="asset-selection-control">
                    <input
                      type="checkbox"
                      aria-label={t("选择本页资产")}
                      checked={table.getIsAllPageRowsSelected()}
                      ref={(input) => {
                        if (input) input.indeterminate = table.getIsSomePageRowsSelected();
                      }}
                      onChange={table.getToggleAllPageRowsSelectedHandler()}
                    />
                  </label>
                </th>
                {group.headers.map((header) => (
                  <th
                    key={header.id}
                    scope="col"
                    style={{ width: header.column.columnDef.meta?.width }}
                    aria-sort={
                      header.column.getIsSorted() === "asc"
                        ? "ascending"
                        : header.column.getIsSorted() === "desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    {header.column.getCanSort() ? (
                      <button onClick={header.column.getToggleSortingHandler()}>
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {header.column.getIsSorted() === "asc" ? (
                          <ArrowUp />
                        ) : header.column.getIsSorted() === "desc" ? (
                          <ArrowDown />
                        ) : (
                          <ArrowUpDown />
                        )}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                data-selected={row.getIsSelected() || undefined}
                data-asset-id={row.original.id}
                data-asset-kind={row.original.kind}
              >
                <td className="asset-selection-cell">
                  <label className="asset-selection-control">
                    <input
                      type="checkbox"
                      aria-label={t("选择资产 {0}", row.original.name)}
                      checked={row.getIsSelected()}
                      onChange={row.getToggleSelectedHandler()}
                    />
                  </label>
                </td>
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-pagination">
        <Select
          className="w-36 text-meta"
          aria-label={t("每页条数")}
          value={String(pagination.pageSize)}
          onValueChange={changePageSize}
          options={[25, 50, 100].map((n) => ({ value: String(n), label: t("每页 {0} 项", n) }))}
        />
        <span className="ml-auto" aria-live="polite">
          {t("第 {0} / {1} 页", pagination.pageIndex + 1, table.getPageCount())}
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          title={t("上一页")}
          aria-label={t("上一页")}
          disabled={!table.getCanPreviousPage()}
          onClick={previousPage}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title={t("下一页")}
          aria-label={t("下一页")}
          disabled={!table.getCanNextPage()}
          onClick={nextPage}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
      {dns?.integration && (
        <DnsManager
          connectionId={dns.integration.connectionId}
          zoneId={dns.integration.remoteId}
          name={dns.name}
          onClose={() => setDns(null)}
        />
      )}
    </>
  );
}

function percent(value?: number) {
  return value === undefined
    ? "-"
    : `${value.toLocaleString(intlLocale(), { maximumFractionDigits: 1 })}%`;
}
