import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { ChevronLeft, ChevronRight, Download, History, Search } from "lucide-react";
import { useAppStore } from "@/lib/store";
import {
  ACTIVITY_WINDOW_DAYS,
  activityPage,
  activityWindows,
  localDateKey,
  retainActivity,
} from "@/lib/activity-history.mjs";
import { intlLocale, t } from "@/lib/i18n";
import { useLocalDay } from "@/lib/use-local-day";
import { downloadText } from "@/lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import "./activity-journal.css";

const categories = new Map([
  ["server", "服务器"],
  ["service", "服务"],
  ["domain", "域名"],
  ["mail", "邮箱"],
  ["ai", "AI 订阅"],
  ["secret", "密钥库"],
  ["cert", "安全证书"],
  ["system", "其他活动"],
]);

const placeholderDays = Array.from({ length: ACTIVITY_WINDOW_DAYS }, (_, index) => index);
const subscribeNothing = () => () => {};
const CHART_END_TOLERANCE = 1;

function csvRow(fields: string[]) {
  return fields
    .map((field) => {
      // Imported log text should open as text in a spreadsheet.
      const text = /^\s*[=+\-@＝＋－＠]/u.test(field) ? `'${field}` : field;
      return `"${text.replaceAll('"', '""')}"`;
    })
    .join(",");
}

/**
 * SSR 与 hydration 首帧为 false，此后（以及纯客户端渲染）为 true。
 *
 * 日期桶、条数和时间文字都取决于“现在”、本机时区和示例数据生成的时刻，
 * 服务端与浏览器不可能一致；跨午夜时数字不同，React 就会整页报 hydration 失败。
 */
function useMounted() {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

function useChartScroll(windowIndex: number, date: string, mounted: boolean) {
  const chartRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !mounted) return;

    let followsEnd = true;
    const rememberPosition = () => {
      const end = chart.scrollWidth - chart.clientWidth;
      followsEnd = end - chart.scrollLeft <= CHART_END_TOLERANCE;
    };
    const alignEnd = () => {
      if (followsEnd) chart.scrollLeft = chart.scrollWidth - chart.clientWidth;
    };

    alignEnd();
    chart.addEventListener("scroll", rememberPosition, { passive: true });
    const observer = new ResizeObserver(alignEnd);
    observer.observe(chart);
    return () => {
      chart.removeEventListener("scroll", rememberPosition);
      observer.disconnect();
    };
  }, [windowIndex, mounted]);
  useEffect(() => {
    const chart = chartRef.current;
    const selected = chart?.querySelector('[aria-pressed="true"]');
    if (!chart || !selected || !date) return;

    // Keep the outer page still when revealing the date chosen in the dropdown.
    const viewport = chart.getBoundingClientRect();
    const day = selected.getBoundingClientRect();
    if (day.left < viewport.left) chart.scrollLeft += day.left - viewport.left;
    if (day.right > viewport.right) chart.scrollLeft += day.right - viewport.right;
  }, [date, windowIndex]);
  return chartRef;
}

export function ActivityJournal() {
  const activity = useAppStore((state) => state.activity);
  const mounted = useMounted();
  const today = useLocalDay();
  const locale = intlLocale();
  const allDates = t("全部日期");
  const allKinds = t("全部类别");
  const [date, setDate] = useState("");
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [windowIndex, setWindowIndex] = useState(0);
  const chartRef = useChartScroll(windowIndex, date, mounted);
  const queryKey = query.trim().toLowerCase();
  const search = useDeferredValue(queryKey);
  const searching = search !== queryKey;
  const labels = useMemo(
    () =>
      new Map(
        [...categories].map(([value, label]) => [value, locale === "zh-CN" ? label : t(label)]),
      ),
    [locale],
  );
  const journal = useMemo(() => {
    // 首帧只渲染与时间无关的占位，挂载后再按浏览器时钟计算。
    if (!mounted) return null;
    const indexed = retainActivity(activity).map((entry) => ({
      entry,
      category: categories.has(entry.kind) ? entry.kind : "system",
      date: localDateKey(entry.at),
      text: entry.text.toLowerCase(),
    }));
    return {
      indexed,
      dates: [...new Set([today, ...indexed.map((row) => row.date)])].sort().reverse(),
    };
  }, [mounted, activity, today]);
  const windows = useMemo(
    () => (mounted ? activityWindows(new Date(`${today}T12:00:00`)) : []),
    [mounted, today],
  );
  const matches = useMemo(() => {
    if (!journal) return null;
    const categoryMatches = new Set(
      [...labels].filter(([, label]) => label.toLowerCase().includes(search)).map(([key]) => key),
    );
    const entries: typeof activity = [];
    const byDate = new Map<string, typeof activity>();
    for (const row of journal.indexed) {
      if (kind !== "all" && row.category !== kind) continue;
      if (search && !categoryMatches.has(row.category) && !row.text.includes(search)) continue;
      entries.push(row.entry);
      const bucket = byDate.get(row.date);
      if (bucket) bucket.push(row.entry);
      else byDate.set(row.date, [row.entry]);
    }
    return { entries, byDate };
  }, [journal, kind, search, labels]);
  const windowDates = windows[windowIndex];
  const { days, largest, total, activeDays } = useMemo(() => {
    const days = (windowDates ?? []).map((date) => ({
      date,
      count: matches?.byDate.get(date)?.length ?? 0,
    }));
    return {
      days,
      largest: Math.max(1, ...days.map((day) => day.count)),
      total: days.reduce((sum, day) => sum + day.count, 0),
      activeDays: days.filter((day) => day.count > 0).length,
    };
  }, [windowDates, matches]);
  const filteredEntries = useMemo(() => {
    if (!matches) return null;
    return date ? (matches.byDate.get(date) ?? []) : matches.entries;
  }, [matches, date]);
  const view = useMemo(
    () => (filteredEntries ? activityPage(filteredEntries, { page }) : null),
    [filteredEntries, page],
  );
  const dateOptions = useMemo(() => {
    const dates = journal?.dates ?? [];
    const options = date && !dates.includes(date) ? [...dates, date].sort().reverse() : dates;
    return [{ value: "", label: allDates }, ...options.map((value) => ({ value, label: value }))];
  }, [date, journal, allDates]);
  const categoryOptions = useMemo(
    () => [
      { value: "all", label: allKinds },
      ...[...labels].map(([value, label]) => ({ value, label })),
    ],
    [labels, allKinds],
  );
  const entryTime = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [locale],
  );
  const selectDate = (value: string) => {
    setDate(value);
    setPage(1);
  };
  const locateDate = (value: string) => {
    const target = windows.findIndex((dates) => dates.includes(value));
    if (target >= 0) setWindowIndex(target);
    selectDate(value);
  };
  const selectKind = (value: string) => {
    setKind(value);
    setPage(1);
  };
  const searchEntries = (event: ChangeEvent<HTMLInputElement>) => {
    setQuery(event.currentTarget.value);
    setPage(1);
  };
  const resetFilters = () => {
    setQuery("");
    setKind("all");
    setWindowIndex(0);
    selectDate("");
  };
  const exportEntries = () => {
    if (!filteredEntries?.length || searching) return;
    const clock = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", hourCycle: "h23" });
    const other = t("其他活动");
    const rows = [csvRow([t("本地时间"), t("活动类别"), t("活动内容")])];
    for (const entry of filteredEntries) {
      const at = new Date(entry.at);
      rows.push(
        csvRow([
          `${localDateKey(at)} ${clock.format(at)}`,
          labels.get(entry.kind) ?? other,
          entry.text,
        ]),
      );
    }
    downloadText(
      `helself-activity-${date || today}.csv`,
      `\uFEFF${rows.join("\r\n")}\r\n`,
      "text/csv;charset=utf-8",
    );
  };
  const showEarlier = () => setWindowIndex(windowIndex + 1);
  const showLater = () => setWindowIndex(windowIndex - 1);
  const previousPage = () => view && setPage(view.page - 1);
  const nextPage = () => view && setPage(view.page + 1);
  const jumpToPage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const target = Number(new FormData(form).get("page"));
    if (!view || searching || !Number.isInteger(target) || target < 1 || target > view.totalPages)
      return;
    setPage(target);
    form.reset();
  };
  const hasFilters = date || kind !== "all" || query || windowIndex > 0;
  const chartTitle = windowDates
    ? windowIndex === 0
      ? t("近 14 天 · {0} 条活动", total)
      : t("{0} 至 {1} · {2} 条活动", windowDates[0], windowDates[windowDates.length - 1], total)
    : "";

  return (
    <section
      className="workspace-panel activity-journal"
      aria-label={t("每日活动")}
      aria-busy={!view}
    >
      <div className="panel-heading">
        <h2 className="flex items-center gap-2">
          <History className="size-4 text-muted" />
          {t("每日活动")}
        </h2>
        <span className="text-xs text-muted">{t("保留近 90 天，最多 3000 条")}</span>
      </div>
      <div className="activity-chart-heading">
        <div className="activity-chart-caption">
          <p>{chartTitle || <>&nbsp;</>}</p>
          <span>{windowDates ? t("{0} 天有活动", activeDays) : <>&nbsp;</>}</span>
        </div>
        <div className="activity-window-nav">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("更早日期")}
            title={t("更早日期")}
            disabled={windowIndex >= windows.length - 1}
            onClick={showEarlier}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("更晚日期")}
            title={t("更晚日期")}
            disabled={windowIndex === 0}
            onClick={showLater}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div
        ref={chartRef}
        className="activity-chart-scroll"
        role="group"
        aria-label={t("活动时间轴，点击日期筛选")}
      >
        <div className="activity-chart">
          {days.map((day) => (
            <button
              type="button"
              key={day.date}
              className="activity-day"
              aria-pressed={date === day.date}
              aria-label={t("{0}，{1} 条活动", day.date, day.count)}
              title={t("{0}，{1} 条活动", day.date, day.count)}
              onClick={() => selectDate(date === day.date ? "" : day.date)}
            >
              <span className="activity-day-count">{day.count || ""}</span>
              <span className="activity-day-track" aria-hidden="true">
                <span
                  className="activity-day-fill"
                  style={
                    {
                      "--activity-height": `${Math.max(4, (day.count / largest) * 100)}%`,
                    } as CSSProperties
                  }
                  data-empty={day.count === 0}
                />
              </span>
              <span className="activity-day-date" aria-hidden="true">
                {day.date.slice(5).replace("-", "/")}
              </span>
            </button>
          ))}
          {!view &&
            placeholderDays.map((index) => (
              <span key={index} className="activity-day" aria-hidden="true">
                <span className="activity-day-count" />
                <span className="activity-day-track">
                  <span
                    className="activity-day-fill"
                    style={{ "--activity-height": "4%" } as CSSProperties}
                    data-empty
                  />
                </span>
                <span className="activity-day-date">&nbsp;</span>
              </span>
            ))}
        </div>
      </div>
      <div className="activity-filters">
        <div className="activity-search-row">
          <div className="activity-search">
            <Search aria-hidden="true" />
            <Input
              type="search"
              aria-label={t("搜索活动")}
              placeholder={t("搜索活动文字或类别")}
              value={query}
              onChange={searchEntries}
            />
          </div>
          <Button variant="ghost" size="sm" disabled={!hasFilters} onClick={resetFilters}>
            {t("重置筛选")}
          </Button>
        </div>
        <div className="activity-selects">
          <Select
            aria-label={t("活动日期")}
            value={date}
            onValueChange={locateDate}
            options={dateOptions}
          />
          <Select
            aria-label={t("活动类别")}
            value={kind}
            onValueChange={selectKind}
            options={categoryOptions}
          />
          <Button
            className="activity-export"
            variant="outline"
            size="sm"
            type="button"
            disabled={!filteredEntries?.length || searching}
            onClick={exportEntries}
          >
            <Download aria-hidden="true" />
            {t("导出当前筛选")}
          </Button>
        </div>
      </div>
      {!view ? (
        <p className="activity-empty" aria-hidden="true">
          &nbsp;
        </p>
      ) : view.items.length ? (
        <ul
          key={`${date}:${kind}:${search}:${view.page}`}
          className="activity-entries"
          tabIndex={0}
          aria-label={t("活动明细")}
          aria-busy={searching}
        >
          {view.items.map((entry) => (
            <li key={entry.id}>
              <div className="activity-entry-meta">
                <span>{labels.get(entry.kind) ?? t("其他活动")}</span>
                <time dateTime={entry.at}>{entryTime.format(new Date(entry.at))}</time>
              </div>
              <p>{entry.text}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="activity-empty">
          {journal?.indexed.length
            ? t("没有符合当前筛选的活动。")
            : t("暂无活动。查看资产、保存修改或手动检查后会在这里记录。")}
        </p>
      )}
      <div className="activity-pagination">
        <span aria-live="polite">
          {view ? (
            t("共 {0} 条 · 第 {1} / {2} 页", view.total, view.page, view.totalPages)
          ) : (
            <>&nbsp;</>
          )}
        </span>
        <div className="activity-page-controls">
          {view && view.totalPages > 1 && (
            <form className="activity-page-jump" onSubmit={jumpToPage}>
              <Input
                type="number"
                inputMode="numeric"
                name="page"
                min={1}
                max={view.totalPages}
                required
                aria-label={t("活动页码")}
                placeholder={t("页码")}
                disabled={searching}
              />
              <Button variant="outline" size="sm" type="submit" disabled={searching}>
                {t("跳转")}
              </Button>
            </form>
          )}
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("上一页活动")}
              disabled={!view || searching || view.page <= 1}
              onClick={previousPage}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("下一页活动")}
              disabled={!view || searching || view.page >= view.totalPages}
              onClick={nextPage}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
