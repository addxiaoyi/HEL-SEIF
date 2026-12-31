import { useRef, useState, type FormEvent } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Bookmark, Check, Pencil, Trash2, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { activeServiceType } from "@/lib/asset-view";
import { useAppStore } from "@/lib/store";
import { ASSET_FILTER_NAME_MAX, useSettings, type SavedAssetView } from "@/lib/settings";
import type { AssetType, ViewId } from "@/lib/types";
import { t } from "@/lib/i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import "./saved-asset-views.css";

const EMPTY_SERVICE_TYPES: AssetType[] = [];

export function SavedAssetViews({
  view,
  filter,
  query,
  filterTitle,
}: {
  view: ViewId;
  filter: "all" | "attention";
  query: string;
  filterTitle: (preset: Pick<SavedAssetView, "view" | "filter">) => string;
}) {
  const tags = useAppStore((state) => state.tagFilter);
  const saved = useSettings(
    useShallow((state) => state.savedAssetViews.filter((preset) => preset.view === view)),
  );
  const save = useSettings((state) => state.saveAssetView);
  const rename = useSettings((state) => state.renameSavedAssetView);
  const remove = useSettings((state) => state.removeSavedAssetView);
  const types = useAppStore((state) =>
    view === "services" ? state.assetTypes : EMPTY_SERVICE_TYPES,
  );
  const selectedType = useSettings((state) =>
    view === "services" ? state.serviceTypeFilter : "all",
  );
  const serviceTypeFilter = activeServiceType(types, selectedType) ?? "all";
  const serviceSort = useSettings((state) => (view === "services" ? state.serviceSort : "default"));
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [renameId, setRenameId] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const normalizedName = name.trim();
  const matching = saved.find(
    (preset) => preset.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase(),
  );
  const nameTaken = Boolean(renameId && matching && matching.id !== renameId);
  const isCurrent = (preset: SavedAssetView) =>
    preset.filter === filter &&
    preset.query === query &&
    preset.tags.length === tags.length &&
    preset.tags.every((tag) => tags.includes(tag)) &&
    (view !== "services" ||
      ((activeServiceType(types, preset.serviceTypeId) ?? "all") === serviceTypeFilter &&
        preset.serviceSort === serviceSort));

  function resetName() {
    setRenameId(null);
    setName("");
  }

  function togglePopover(next: boolean) {
    setOpen(next);
    if (!next && renameId) resetName();
  }

  function startRename(preset: SavedAssetView) {
    setRenameId(preset.id);
    setName(preset.name);
    nameInput.current?.focus();
  }

  function submitName(event: FormEvent) {
    event.preventDefault();
    if (!normalizedName || nameTaken) return;
    if (renameId) {
      if (rename(renameId, normalizedName)) resetName();
      return;
    }
    save({ name: normalizedName, view, filter, query, tags, serviceTypeId: serviceTypeFilter, serviceSort });
    resetName();
  }

  function apply(preset: SavedAssetView) {
    useAppStore.setState({ filter: preset.filter, query: preset.query, tagFilter: preset.tags });
    if (preset.view === "services") {
      useSettings.setState({
        serviceTypeFilter: activeServiceType(types, preset.serviceTypeId) ?? "all",
        serviceSort: preset.serviceSort,
      });
    }
    togglePopover(false);
  }

  return (
    <Popover.Root open={open} onOpenChange={togglePopover}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("已保存的筛选")}
          title={t("已保存的筛选")}
        >
          <Bookmark aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="saved-asset-views-popover"
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={t("已保存的筛选")}
        >
          <div className="saved-asset-views-heading">
            <div>
              <strong>{t("已保存的筛选")}</strong>
              <p>{t("{0} 个筛选", saved.length)}</p>
            </div>
            <Popover.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("关闭")}>
                <X />
              </Button>
            </Popover.Close>
          </div>
          {saved.length > 0 ? (
            <ul className="saved-asset-views-list">
              {saved.map((preset) => {
                const current = isCurrent(preset);
                return (
                  <li key={preset.id} data-active={current}>
                    <button
                      type="button"
                      className="saved-asset-view-apply"
                      aria-current={current || undefined}
                      onClick={() => apply(preset)}
                    >
                      <span>
                        <strong>{preset.name}</strong>
                        <small>
                          {savedAssetViewSummary(
                            preset,
                            types.find((type) => type.id === preset.serviceTypeId)?.name,
                            filterTitle,
                          )}
                        </small>
                      </span>
                      {current && <Check aria-hidden="true" />}
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("重命名筛选 {0}", preset.name)}
                      title={t("重命名筛选 {0}", preset.name)}
                      onClick={() => startRename(preset)}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("删除筛选 {0}", preset.name)}
                      title={t("删除")}
                      onClick={() => {
                        remove(preset.id);
                        if (renameId === preset.id) resetName();
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="saved-asset-views-empty">{t("保存当前条件，之后一键恢复。")}</p>
          )}
          <form className="saved-asset-view-form" onSubmit={submitName}>
            <Input
              ref={nameInput}
              aria-label={t("筛选名称")}
              aria-invalid={nameTaken || undefined}
              placeholder={t("命名当前筛选")}
              maxLength={ASSET_FILTER_NAME_MAX}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!normalizedName || nameTaken}>
              {renameId ? t("保存名称") : matching ? t("更新") : t("保存")}
            </Button>
            {renameId && (
              <Button type="button" variant="ghost" onClick={resetName}>
                {t("取消")}
              </Button>
            )}
            {nameTaken && (
              <p className="saved-asset-view-error" role="status">
                {t("该分类已有同名筛选。")}
              </p>
            )}
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function savedAssetViewSummary(
  preset: SavedAssetView,
  typeName: string | undefined,
  filterTitle: (preset: Pick<SavedAssetView, "view" | "filter">) => string,
) {
  const parts = [
    filterTitle(preset),
    preset.query ? "“" + preset.query + "”" : "",
    ...preset.tags,
    typeName,
    preset.view === "services" && preset.serviceSort === "name" ? t("按名称排序") : "",
    preset.view === "services" && preset.serviceSort === "expiry" ? t("到期日优先") : "",
  ].filter(Boolean);
  return parts.join(" · ");
}
