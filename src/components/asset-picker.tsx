import { useId, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { refKey, type AssetEntry } from "@/lib/operations";
import { KIND_LABEL } from "@/lib/status";
import { intlLocale, subscribeLocale, t } from "@/lib/i18n";

const PICKER_PAGE_SIZE = 30;

export function AssetPicker({
  entries,
  selected,
  onChange,
  label,
  selectionMode = "multiple",
  excludedKeys,
}: {
  entries: AssetEntry[];
  selected: string[];
  onChange: (keys: string[]) => void;
  label: string;
  selectionMode?: "multiple" | "single";
  excludedKeys?: ReadonlySet<string>;
}) {
  const [query, setQuery] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [pageState, setPageState] = useState<{
    entries: AssetEntry[];
    excludedKeys: ReadonlySet<string> | undefined;
    page: number;
  } | null>(null);
  const [previousMatches, setPreviousMatches] = useState({ entries, excludedKeys });
  const radioName = useId();
  const single = selectionMode === "single";
  const reviewing = selectedOnly && !single;
  const locale = useSyncExternalStore(subscribeLocale, intlLocale, intlLocale);
  const selectedKeys = useMemo(() => new Set(selected), [selected]);
  const { options, byKey } = useMemo(() => {
    const options = entries.map((entry, position) => {
      const kind = t(KIND_LABEL[entry.kind]);
      return {
        key: refKey(entry),
        name: entry.label,
        kind: entry.kind,
        kindLabel: kind,
        position,
        searchText: `${entry.label} ${kind}`.toLocaleLowerCase(locale),
      };
    });
    return { options, byKey: new Map(options.map((option) => [option.key, option])) };
  }, [entries, locale]);
  const search = query.trim().toLocaleLowerCase(locale);
  const targetKey = selected[0];
  const currentTarget =
    single && targetKey && !excludedKeys?.has(targetKey) ? byKey.get(targetKey) : undefined;
  const { pickedCount, selectedMatches, picked, pickedKeys } = useMemo(() => {
    const picked: typeof options = [];
    const pickedKeys = new Set<string>();
    let pickedCount = 0;
    let selectedMatches = 0;
    for (const key of selectedKeys) {
      if (excludedKeys?.has(key)) continue;
      const option = byKey.get(key);
      if (!option) continue;
      pickedCount += 1;
      pickedKeys.add(key);
      if (!option.searchText.includes(search)) continue;
      selectedMatches += 1;
      if (reviewing) picked.push(option);
    }
    return {
      pickedCount,
      selectedMatches,
      pickedKeys,
      picked: picked.sort((a, b) => a.position - b.position),
    };
  }, [byKey, excludedKeys, reviewing, search, selectedKeys]);
  const searchMatches = useMemo(() => {
    if (reviewing || (!search && !excludedKeys?.size)) return options;
    return options.filter(
      (option) => !excludedKeys?.has(option.key) && option.searchText.includes(search),
    );
  }, [excludedKeys, options, reviewing, search]);
  const matches = reviewing ? picked : searchMatches;
  const matchingSelectionCount = reviewing ? pickedCount : selectedMatches;
  if (previousMatches.entries !== entries || previousMatches.excludedKeys !== excludedKeys) {
    setPreviousMatches({ entries, excludedKeys });
    setPageState(null);
  }
  const pageCount = Math.max(1, Math.ceil(matches.length / PICKER_PAGE_SIZE));
  const requestedPage =
    pageState?.entries === entries && pageState.excludedKeys === excludedKeys ? pageState.page : 1;
  const page = Math.min(requestedPage, pageCount);

  function setPage(nextPage: number) {
    setPageState({ entries, excludedKeys, page: nextPage });
  }

  const pageStart = (page - 1) * PICKER_PAGE_SIZE;
  const shown = matches.slice(pageStart, pageStart + PICKER_PAGE_SIZE);
  const all = matches.length > 0 && matchingSelectionCount === matches.length;
  const mixed = matchingSelectionCount > 0 && !all;

  function toggleMatches() {
    const matchKeys = new Set(matches.map(({ key }) => key));
    onChange(
      all
        ? selected.filter((key) => !matchKeys.has(key))
        : [...new Set([...selected.filter((key) => byKey.has(key)), ...matchKeys])],
    );
  }

  function clearSelection() {
    onChange([]);
  }

  function toggleSelectedOnly() {
    setSelectedOnly((current) => !current);
    setPage(1);
  }

  return (
    <div className="min-w-0 space-y-2" role="group" aria-label={label}>
      <Input
        aria-label={t("搜索资产名称或类型")}
        placeholder={t("搜索资产名称或类型")}
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setPage(1);
        }}
      />
      {single ? (
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-meta" role="status">
            <p className="text-muted">{t("目标资产")}</p>
            {currentTarget ? (
              <p className="break-words font-medium">
                {currentTarget.name}{" "}
                <span className="font-normal text-muted">{t(KIND_LABEL[currentTarget.kind])}</span>
              </p>
            ) : (
              <p className="text-muted">{t("尚未选择资产")}</p>
            )}
          </div>
          <Button
            variant="ghost"
            className="px-2 text-meta"
            disabled={!currentTarget}
            onClick={clearSelection}
          >
            {t("清除已选")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          {!reviewing && (
            <label className="flex min-h-11 items-center gap-2 text-meta">
              <input
                type="checkbox"
                checked={all}
                ref={(checkbox) => {
                  if (checkbox) checkbox.indeterminate = mixed;
                }}
                disabled={!matches.length}
                onChange={toggleMatches}
              />
              {t("选择搜索结果")}
            </label>
          )}
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="text-meta text-muted" role="status">
              {t("已选 {0} 项", pickedCount)}
            </span>
            <Button
              variant={reviewing ? "secondary" : "ghost"}
              className="px-2 text-meta"
              aria-pressed={reviewing}
              onClick={toggleSelectedOnly}
            >
              {t("仅看已选")}
            </Button>
            <Button
              variant="ghost"
              className="px-2 text-meta"
              disabled={!pickedCount}
              onClick={clearSelection}
            >
              {t("清除已选")}
            </Button>
          </div>
        </div>
      )}
      <div
        className="max-h-56 overflow-y-auto border-y border-line"
        role={single ? "radiogroup" : undefined}
        aria-label={single ? label : undefined}
      >
        {!shown.length && (
          <p className="py-4 text-meta text-muted">
            {t(reviewing && !pickedCount ? "尚未选择资产" : "没有匹配的资产")}
          </p>
        )}
        {shown.map(({ key, name, kindLabel }) => (
          <label
            key={key}
            className="flex min-h-11 items-center gap-3 border-b border-line py-2 text-meta"
          >
            <input
              type={single ? "radio" : "checkbox"}
              name={single ? radioName : undefined}
              value={key}
              checked={single ? currentTarget?.key === key : pickedKeys.has(key)}
              onChange={(e) =>
                onChange(
                  single
                    ? [key]
                    : e.currentTarget.checked
                      ? [...new Set([...selected, key])]
                      : selected.filter((selectedKey) => selectedKey !== key),
                )
              }
            />
            <span className="min-w-0 flex-1 break-words">{name}</span>
            <span className="shrink-0 text-subtle">{kindLabel}</span>
          </label>
        ))}
      </div>
      {pageCount > 1 && (
        <div className="flex items-center justify-end gap-1">
          <span className="text-meta text-muted" role="status">
            {t("第 {0} / {1} 页", page, pageCount)}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("上一页")}
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("下一页")}
            disabled={page >= pageCount}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}
