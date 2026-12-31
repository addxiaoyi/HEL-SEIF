import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FolderInput } from "lucide-react";
import type { AssetFolder } from "@/lib/asset-folders";
import { t } from "@/lib/i18n";
import { FOLDER_PAGE_SIZE } from "@/lib/use-folder-selection";
import { Button } from "./ui/button";
import { Select } from "./ui/input";

interface FolderListToolbarProps {
  destinations: AssetFolder[];
  moveLabel: string;
  busy: boolean;
  matchCount: number;
  pickedCount: number;
  hiddenCount: number;
  all: boolean;
  mixed: boolean;
  allShown: boolean;
  someShown: boolean;
  reviewing: boolean;
  selectMatches: (checked: boolean) => void;
  selectPage: (checked: boolean) => void;
  toggleReview: () => void;
  clear: () => void;
  move: (destination: string) => Promise<boolean>;
  children: ReactNode;
}

export function FolderListToolbar({
  destinations,
  moveLabel,
  busy,
  matchCount,
  pickedCount,
  hiddenCount,
  all,
  mixed,
  allShown,
  someShown,
  reviewing,
  selectMatches,
  selectPage,
  toggleReview,
  clear,
  move,
  children,
}: FolderListToolbarProps) {
  const [target, setTarget] = useState("");
  const options = useMemo(
    () => destinations.map(({ id, name }) => ({ value: "folder:" + id, label: t(name) })),
    [destinations],
  );
  const destination = options.some((option) => option.value === target) ? target : "";
  const moveCount = pickedCount.toLocaleString();

  async function movePicked() {
    if (!destination || busy) return;
    if (await move(destination.slice("folder:".length))) setTarget("");
  }

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4">
          <label className="flex min-h-11 items-center gap-2 text-meta">
            <input
              type="checkbox"
              checked={all}
              ref={(input) => {
                if (input) input.indeterminate = mixed;
              }}
              disabled={busy || !matchCount || reviewing}
              onChange={(event) => selectMatches(event.currentTarget.checked)}
            />
            {t("选择筛选结果")}
          </label>
          {matchCount > FOLDER_PAGE_SIZE && !reviewing && (
            <label className="flex min-h-11 items-center gap-2 text-meta">
              <input
                type="checkbox"
                checked={allShown}
                ref={(input) => {
                  if (input) input.indeterminate = someShown;
                }}
                disabled={busy}
                onChange={(event) => selectPage(event.currentTarget.checked)}
              />
              {t("选择本页资产")}
            </label>
          )}
        </div>
        {children}
      </div>
      {(pickedCount > 0 || busy) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-card p-3 text-ink">
          <p className="min-w-0 flex-1 text-meta" role="status">
            <span className="font-semibold">
              {busy ? t("正在保存分组…") : t("已选 {0} 项", pickedCount)}
            </span>
            {!busy && hiddenCount > 0 && (
              <span className="block text-muted">{t("{0} 项不在当前筛选中", hiddenCount)}</span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              className="px-3 text-meta"
              aria-pressed={reviewing}
              disabled={busy}
              onClick={toggleReview}
            >
              {t("仅看已选")}
            </Button>
            <Button variant="ghost" className="px-3 text-meta" disabled={busy} onClick={clear}>
              {t("清除已选")}
            </Button>
          </div>
          {options.length > 0 && (
            <div className="flex w-full flex-wrap items-center gap-2 border-t border-line pt-3">
              <div className="min-w-0 flex-1 basis-40">
                <Select
                  aria-label={moveLabel}
                  value={destination}
                  placeholder={moveLabel}
                  disabled={busy}
                  onValueChange={setTarget}
                  options={options}
                />
              </div>
              <Button disabled={busy || !destination} onClick={() => void movePicked()}>
                <FolderInput />
                {t("移动 {0} 项", moveCount)}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function FolderListPages({
  page,
  pageCount,
  busy,
  setPage,
}: {
  page: number;
  pageCount: number;
  busy: boolean;
  setPage: (page: number) => void;
}) {
  if (pageCount < 2) return null;
  return (
    <nav aria-label={t("分页")} className="mt-4 flex flex-wrap items-center justify-end gap-2">
      <span className="mr-2 text-meta text-muted" aria-live="polite">
        {t("第 {0} / {1} 页", page, pageCount)}
      </span>
      <Button
        size="icon"
        variant="outline"
        aria-label={t("上一页")}
        disabled={busy || page === 1}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft />
      </Button>
      <Button
        size="icon"
        variant="outline"
        aria-label={t("下一页")}
        disabled={busy || page === pageCount}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight />
      </Button>
    </nav>
  );
}
