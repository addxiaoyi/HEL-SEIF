import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/lib/store";
import { groupByTag } from "@/lib/tags";
import type { Taggable } from "@/lib/types";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/lib/i18n";
import { Button } from "./ui/button";
import { GroupHeading } from "./tag-bar";

const GRID = "grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-3";
const ASSET_PAGE_SIZE = 24;

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl bg-card px-6 py-16 text-center shadow-card">
      <p className="text-meta text-muted">{text}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** Cards stay grouped by their complete tag set as the visible page grows. */
export function AssetList<T extends { id: string } & Partial<Taggable>>({
  items,
  empty,
  emptyAction,
  groupSource,
  render,
}: {
  items: T[];
  empty: string;
  emptyAction?: ReactNode;
  groupSource?: T[];
  render: (item: T) => ReactNode;
}) {
  const scope = useAppStore(
    useShallow((state) => [state.filter, state.query, state.tagFilter] as const),
  );
  const [batch, setBatch] = useState({ scope, size: ASSET_PAGE_SIZE });
  const shown = batch.scope === scope ? batch.size : ASSET_PAGE_SIZE;
  useEffect(() => {
    if (batch.scope !== scope) setBatch({ scope, size: ASSET_PAGE_SIZE });
  }, [batch.scope, scope]);
  const grouped = useAppStore((state) => state.groupByTag);
  const groupInfo = useMemo(() => {
    if (!grouped) return null;
    return new Map(
      groupByTag(groupSource ?? items).map((group, index) => [
        group.tag,
        { index, count: group.items.length },
      ]),
    );
  }, [grouped, groupSource, items]);
  const visible = items.length <= shown ? items : items.slice(0, shown);
  const moreCards = () => setBatch({ scope, size: Math.min(shown + ASSET_PAGE_SIZE, items.length) });

  if (items.length === 0) {
    return (
      <div className="mx-4 mt-4">
        <Empty text={empty} action={emptyAction} />
      </div>
    );
  }

  if (!grouped) {
    return (
      <>
        <div className={cn("stagger-in mx-4 mt-4", visible.length === items.length && "pb-24", GRID)}>
          {visible.map(render)}
        </div>
        <AssetListMore count={items.length} shown={visible.length} onShowMore={moreCards} />
      </>
    );
  }

  const groups = groupByTag(visible);
  if (groupInfo) {
    groups.sort((a, b) => (groupInfo.get(a.tag)?.index ?? 0) - (groupInfo.get(b.tag)?.index ?? 0));
  }
  return (
    <div className="mx-4 mt-4 space-y-6 pb-24">
      {groups.map((group) => (
        <section key={group.tag} className={cn("stagger-in", GRID)}>
          <GroupHeading
            label={group.label}
            count={groupInfo?.get(group.tag)?.count ?? group.items.length}
          />
          {group.items.map(render)}
        </section>
      ))}
      <AssetListMore count={items.length} shown={visible.length} onShowMore={moreCards} />
    </div>
  );
}

function AssetListMore({
  count,
  shown,
  onShowMore,
}: {
  count: number;
  shown: number;
  onShowMore: () => void;
}) {
  if (shown >= count) return null;
  return (
    <div className="mx-4 flex flex-col items-center gap-2 pb-24 pt-2">
      <span className="text-meta text-muted" aria-live="polite">
        {t(
          "已显示 {0} / {1} 项",
          shown.toLocaleString(intlLocale()),
          count.toLocaleString(intlLocale()),
        )}
      </span>
      <Button variant="outline" onClick={onShowMore}>
        {t("再显示 {0} 项", Math.min(ASSET_PAGE_SIZE, count - shown).toLocaleString(intlLocale()))}
      </Button>
    </div>
  );
}
