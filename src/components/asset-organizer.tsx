import { useMemo, useState, type FormEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { ListChecks, X, Tags, Link2 } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import { useAppStore } from "@/lib/store";
import { assetCollections, assetRows, filterAssetRows } from "@/lib/asset-view";
import { assetEntries, refKey, type AssetEntry } from "@/lib/operations";
import { parseTags } from "@/lib/tags";
import { t } from "@/lib/i18n";
import { AssetPicker } from "./asset-picker";
import { Button } from "./ui/button";
import { Field, Input, Select } from "./ui/input";

const NO_SELECTION: string[] = [];

export function AssetOrganizer({
  initial = NO_SELECTION,
  entries,
  onApplied,
}: {
  initial?: string[];
  entries?: AssetEntry[];
  onApplied?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const label = initial.length ? t("整理所选 {0} 项", initial.length) : t("批量整理");
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button
          variant={initial.length ? "solid" : "ghost"}
          size={initial.length ? "md" : "icon-sm"}
          title={label}
          aria-label={label}
        >
          <ListChecks className="size-4" />
          {initial.length > 0 && <span>{label}</span>}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/30" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[90dvh] max-w-lg -translate-y-1/2 overflow-y-auto rounded-lg bg-card p-5 text-ink shadow-float"
        >
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">{t("批量整理")}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("关闭")}>
                <X className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          <OrganizerBody
            initial={initial}
            entries={entries}
            onApplied={() => {
              setOpen(false);
              onApplied?.();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function OrganizerBody({
  initial,
  entries: providedEntries,
  onApplied,
}: {
  initial: string[];
  entries?: AssetEntry[];
  onApplied: () => void;
}) {
  const [selected, setSelected] = useState(() => [...new Set(initial)]);
  const [mode, setMode] = useState<"tags" | "links">("tags");
  const [tagMode, setTagMode] = useState<"add" | "remove">("add");
  const [tags, setTags] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const linking = mode === "links";
  const usesCurrentView = providedEntries === undefined;
  const assets = useAppStore(
    useShallow((state) => (usesCurrentView || linking ? assetCollections(state) : null)),
  );
  const filters = useAppStore(
    useShallow((state) =>
      usesCurrentView
        ? { view: state.view, query: state.query, filter: state.filter, tags: state.tagFilter }
        : null,
    ),
  );
  const rows = useMemo(
    () => (usesCurrentView && assets ? assetRows(assets) : []),
    [assets, usesCurrentView],
  );
  const entries = useMemo(() => {
    if (!filters) return providedEntries ?? [];
    const { view, query, filter, tags } = filters;
    return filterAssetRows(rows, view, query, filter === "attention", tags).map(
      ({ id, kind, name }) => ({ id, kind, label: name }),
    );
  }, [filters, providedEntries, rows]);
  const entryByKey = useMemo(
    () => new Map(entries.map((entry) => [refKey(entry), entry])),
    [entries],
  );
  const refs = useMemo(() => {
    if (!selected.length) return [];
    return [...new Set(selected)]
      .map((key) => entryByKey.get(key))
      .filter((entry) => entry !== undefined);
  }, [entryByKey, selected]);
  const linkEntries = useMemo(
    () => (assets && linking ? assetEntries(assets) : []),
    [assets, linking],
  );
  const sourceKeys = useMemo(() => new Set(refs.map(refKey)), [refs]);
  const destinationByKey = useMemo(
    () => new Map(linkEntries.map((entry) => [refKey(entry), entry])),
    [linkEntries],
  );
  const destination = sourceKeys.has(target) ? undefined : destinationByKey.get(target);
  const targetSelection = useMemo(() => (target ? [target] : NO_SELECTION), [target]);
  const hasTags = useMemo(() => parseTags(tags).length > 0, [tags]);
  const operation = linking
    ? destination && ({ kind: "links", target: destination } as const)
    : hasTags && ({ kind: "tags", tags, mode: tagMode } as const);
  const canApply = refs.length > 0 && Boolean(operation) && !busy;

  function chooseSources(keys: string[]) {
    const unique = [...new Set(keys)];
    setSelected(unique);
    setTarget((current) => (unique.includes(current) ? "" : current));
  }

  function chooseDestination(keys: string[]) {
    setTarget(keys[0] ?? "");
  }

  async function submitOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canApply || !operation) return;
    setBusy(true);
    try {
      const changed = await useAppStore.getState().organizeAssets(refs, operation);
      if (!changed) {
        toast.info(t(linking ? "所选资产已关联到此目标" : "所选资产的标签无需更改"));
        return;
      }
      toast.success(t("已整理 {0} 项资产", changed));
      onApplied();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submitOrganization}>
      <AssetPicker
        label={t("待整理资产")}
        entries={entries}
        selected={selected}
        onChange={chooseSources}
      />
      <div className="flex gap-2" role="group" aria-label={t("整理方式")}>
        <Button
          type="button"
          variant={mode === "tags" ? "solid" : "outline"}
          aria-pressed={mode === "tags"}
          onClick={() => setMode("tags")}
        >
          <Tags className="mr-2 size-4" />
          {t("标签")}
        </Button>
        <Button
          type="button"
          variant={mode === "links" ? "solid" : "outline"}
          aria-pressed={mode === "links"}
          onClick={() => setMode("links")}
        >
          <Link2 className="mr-2 size-4" />
          {t("关联资产")}
        </Button>
      </div>
      {mode === "tags" ? (
        <>
          <Select
            aria-label={t("标签操作")}
            value={tagMode}
            onValueChange={(value) => setTagMode(value as "add" | "remove")}
            options={[
              { value: "add", label: t("添加标签") },
              { value: "remove", label: t("移除标签") },
            ]}
          />
          <Field label={t("标签（逗号分隔）")}>
            <Input
              aria-label={t("批量标签")}
              value={tags}
              maxLength={500}
              onChange={(e) => setTags(e.target.value)}
            />
          </Field>
        </>
      ) : (
        <AssetPicker
          label={t("关联到")}
          entries={linkEntries}
          selected={targetSelection}
          selectionMode="single"
          excludedKeys={sourceKeys}
          onChange={chooseDestination}
        />
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={!canApply}>
          {t(busy ? "保存中…" : "应用到所选资产")}
        </Button>
      </div>
    </form>
  );
}
