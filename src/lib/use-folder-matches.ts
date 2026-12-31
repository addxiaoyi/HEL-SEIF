import { useMemo, useSyncExternalStore } from "react";
import type { AssetFolder, FolderItem } from "./asset-folders";
import { getLocale, subscribeLocale, t } from "./i18n";
import { tagsOf } from "./tags";
import type { Status, Taggable } from "./types";

type FolderRecord = FolderItem & Taggable & { status: Status };
const UNGROUPED: AssetFolder = { id: "", name: "未分组", color: "amber" };

export const EMPTY_FOLDER: readonly never[] = [];

export function useFolderMatches<T extends FolderRecord>(
  items: T[],
  folders: AssetFolder[],
  query: string,
  tags: string[],
  filter: "all" | "attention",
  searchFields: (item: T) => string,
) {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => "zh" as const);
  const allFolders = useMemo(() => [...folders, UNGROUPED], [folders]);
  const { indexed, names, members } = useMemo(() => {
    const names = new Map(
      allFolders.map(({ id, name }) => [id, t(name).toLocaleLowerCase(locale)]),
    );
    const members = new Map<string, T[]>();
    const ungrouped = names.get("") ?? "";
    const indexed = items.map((item) => {
      const assigned = item.folderId ?? "";
      const folderName = names.get(assigned);
      const id = folderName === undefined ? "" : assigned;
      const group = members.get(id);
      if (group) group.push(item);
      else members.set(id, [item]);
      const tags = tagsOf(item);
      const fields = `${searchFields(item)} ${tags.join(" ")}`;
      return {
        item,
        id,
        tags: new Set(tags),
        text: `${fields} ${folderName ?? ungrouped}`.toLocaleLowerCase(locale),
      };
    });
    return { indexed, names, members };
  }, [items, allFolders, locale, searchFields]);

  const matches = useMemo(() => {
    const search = query.trim().toLocaleLowerCase(locale);
    if (!search && !tags.length && filter === "all") {
      return { visibleFolders: allFolders, groups: members, count: indexed.length };
    }
    const groups = new Map<string, T[]>();
    let count = 0;
    for (const { item, id, text, tags: ownTags } of indexed) {
      if (filter === "attention" && item.status === "online") continue;
      if (!tags.every((tag) => ownTags.has(tag))) continue;
      if (search && !text.includes(search)) continue;
      const group = groups.get(id);
      if (group) group.push(item);
      else groups.set(id, [item]);
      count++;
    }

    const visibleFolders = allFolders.filter(
      ({ id }) => !search || names.get(id)?.includes(search) || groups.has(id),
    );
    return { visibleFolders, groups, count };
  }, [indexed, names, members, allFolders, query, tags, filter, locale]);

  return { ...matches, allFolders, members };
}
