import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  Network,
  ShieldCheck,
  Server,
  Globe,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/lib/store";
import { t, intlLocale } from "@/lib/i18n";
import { KIND_LABEL } from "@/lib/status";
import { operationalStatus } from "@/lib/ops-health";
import { refKey } from "@/lib/operations";
import { openFromEvent } from "@/lib/open-asset";
import { StatusBadge } from "./ui/status-badge";
import { Input } from "./ui/input";
import { calendarDay } from "../../electron/services/renewals.mjs";
import { countdown } from "@/lib/reminder-labels";
import { daysUntil } from "../../electron/services/reminders.mjs";
import { useLocalDay } from "@/lib/use-local-day";

const priority = { offline: 0, warning: 1, pending: 2, paused: 3, online: 4 };
const INITIAL_ROWS = 5;
const MORE_ROWS = 10;
type AssetFilter = "all" | "alerts" | "server" | "domain" | "cert";
type OperationsFilter = AssetFilter | "history";

export function OperationsCenter() {
  const { servers, domains, certs, activity, hydrated } = useAppStore(
    useShallow((s) => ({
      servers: s.servers,
      domains: s.domains,
      certs: s.certs,
      activity: s.activity,
      hydrated: s.hydrated,
    })),
  );
  const [filter, select] = useState<OperationsFilter>("all");
  const [search, query] = useState("");
  const [limit, show] = useState(INITIAL_ROWS);
  const today = useLocalDay();
  const { assets, byRef, good } = useMemo(() => {
    const sorted = [
      ...servers.map((asset) => ({
        asset,
        kind: "server" as const,
        name: asset.name,
        Icon: Server,
      })),
      ...domains.map((asset) => ({
        asset,
        kind: "domain" as const,
        name: asset.name,
        Icon: Globe,
      })),
      ...certs.map((asset) => ({
        asset,
        kind: "cert" as const,
        name: asset.cn,
        Icon: ShieldCheck,
      })),
    ]
      .map((row) => ({
        ...row,
        status: operationalStatus(row.asset),
        date: calendarDay(row.asset.expiresAt),
        searchText: row.name.toLowerCase(),
      }))
      .sort(
        (a, b) =>
          priority[a.status] - priority[b.status] ||
          (a.date || "9999").localeCompare(b.date || "9999") ||
          a.name.localeCompare(b.name),
      );
    const assets: Record<AssetFilter, typeof sorted> = {
      all: sorted,
      alerts: [],
      server: [],
      domain: [],
      cert: [],
    };
    const byRef = new Map<string, (typeof sorted)[number]>();
    let good = 0;
    for (const row of sorted) {
      assets[row.kind].push(row);
      if (row.status === "online") good += 1;
      if (row.status === "warning" || row.status === "offline") assets.alerts.push(row);
      const key = refKey({ kind: row.kind, id: row.asset.id });
      if (!byRef.has(key)) byRef.set(key, row);
    }
    return { assets, byRef, good };
  }, [servers, domains, certs]);
  const events = useMemo(
    () =>
      activity
        .filter((item) => item.incident)
        .map((item) => ({ item, searchText: item.text.toLowerCase() })),
    [activity],
  );
  const available = filter === "history" ? events : assets[filter];
  const searchTerm = search.trim().toLowerCase();
  const matches = useMemo(
    () => (searchTerm ? available.filter((row) => row.searchText.includes(searchTerm)) : available),
    [available, searchTerm],
  );
  const totalAssets = assets.all.length;
  const alertCount = assets.alerts.length;
  const counts = [good, alertCount, totalAssets - good - alertCount];
  const groups = [
    ["all", t("全部"), totalAssets],
    ["alerts", t("需处理"), alertCount],
    ["server", t("服务器"), assets.server.length],
    ["domain", t("域名"), assets.domain.length],
    ["cert", t("证书"), assets.cert.length],
    ["history", t("异常记录"), events.length],
  ] as const;
  const count = matches.length;
  if (!hydrated) return null;
  return (
    <section className="insight" aria-label={t("运维中心")}>
      <div className="insight-head">
        <h2>
          <Activity />
          {t("运维中心")}
        </h2>
        <span className="insight-caption">{t("共 {0} 项", totalAssets)}</span>
      </div>
      <div className="ops-track" aria-hidden="true">
        {counts.map((n, i) => (
          <i key={i} style={{ flexGrow: n }} />
        ))}
      </div>
      <div className="ops-legend">
        {[t("正常"), t("需处理"), t("未采集或暂停")].map((label, i) => (
          <span key={label}>
            {label} <b>{counts[i]}</b>
          </span>
        ))}
      </div>
      <div className="ops-filters" role="group" aria-label={t("运维筛选")}>
        {groups.map(([key, label, n]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              select(key);
              show(INITIAL_ROWS);
            }}
          >
            {label} {n}
          </button>
        ))}
      </div>
      {(totalAssets > INITIAL_ROWS || events.length > INITIAL_ROWS || search) && (
        <Input
          type="search"
          className="h-9"
          aria-label={t("搜索资产或记录")}
          placeholder={t("搜索资产或记录")}
          value={search}
          onChange={(e) => {
            query(e.target.value);
            show(INITIAL_ROWS);
          }}
        />
      )}
      <div className="insight-list">
        {matches.slice(0, limit).map((row) => {
          if ("item" in row) {
            const { item } = row;
            const related = item.asset && byRef.get(refKey(item.asset));
            const details = (
              <>
                <span className="min-w-0 flex-1">{item.text}</span>
                <time dateTime={item.at}>{new Date(item.at).toLocaleString(intlLocale())}</time>
              </>
            );
            if (!related)
              return (
                <div className="ops-event" key={item.id}>
                  {details}
                </div>
              );
            return (
              <div className="ops-event" key={item.id}>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={(event) => openFromEvent(event, related.kind, related.asset.id)}
                  title={t("打开关联资产：{0}", related.name)}
                >
                  {details}
                </button>
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1 text-muted hover:text-ink"
                  onClick={() =>
                    useAppStore.getState().setView("relations", {
                      relationFocus: { kind: related.kind, id: related.asset.id, impact: true },
                    })
                  }
                  title={t("查看影响范围")}
                  aria-label={t("查看影响范围")}
                >
                  <Network aria-hidden="true" className="size-4" />
                </button>
                <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
              </div>
            );
          }
          const { asset, name, kind, status, date, Icon } = row;
          return (
            <button key={kind + asset.id} onClick={(e) => openFromEvent(e, kind, asset.id)}>
              <Icon className="size-4 shrink-0 text-muted" />
              <strong>
                {name}
                <small>
                  {t(KIND_LABEL[kind])}
                  {asset.probedAt
                    ? " · " + new Date(asset.probedAt).toLocaleString(intlLocale())
                    : ""}
                  {asset.probeError && status !== "paused" ? " · " + t("采集失败") : ""}
                </small>
              </strong>
              {date && (
                <small title={date}>
                  {countdown(daysUntil(date, new Date(today + "T12:00:00")))}
                </small>
              )}
              <StatusBadge
                status={status === "paused" || status === "pending" ? "online" : status}
                pending={status === "pending" || status === "paused"}
                pendingLabel={status === "paused" ? t("已暂停") : undefined}
              />
            </button>
          );
        })}
        {!count && (
          <p className="insight-caption">
            {filter === "history"
              ? t("暂无匹配的异常或恢复记录。")
              : totalAssets
                ? t("没有匹配的资产")
                : t("添加服务器、域名或证书后，可在这里查看状态。")}
          </p>
        )}
        {count > INITIAL_ROWS && (
          <button onClick={() => show(limit < count ? limit + MORE_ROWS : INITIAL_ROWS)}>
            {limit < count ? t("加载更多") : t("收起")}
            <ChevronDown className="size-4" />
          </button>
        )}
      </div>
    </section>
  );
}
