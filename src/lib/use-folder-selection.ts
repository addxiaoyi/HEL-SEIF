import { useEffect, useMemo, useState } from "react";
import type { FolderItem } from "./asset-folders";

export const FOLDER_PAGE_SIZE = 24;
const EMPTY_SELECTION: ReadonlySet<string> = new Set();

export function useFolderSelection<T extends FolderItem>(
  folderId: string | null,
  members: readonly T[],
  matches: readonly T[],
  filterKey: string,
  moving: boolean,
) {
  const [selection, setPicked] = useState(EMPTY_SELECTION);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [scope, setScope] = useState(folderId);
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const memberIds = useMemo(() => new Set(members.map(({ id }) => id)), [members]);
  const sameFolder = scope === folderId;
  const picked = sameFolder ? selection : EMPTY_SELECTION;
  const matchIds = useMemo(() => new Set(matches.map(({ id }) => id)), [matches]);
  const ids = useMemo(() => [...picked].filter((id) => memberIds.has(id)), [picked, memberIds]);
  useEffect(() => {
    if (!sameFolder) {
      setScope(folderId);
      setPicked(EMPTY_SELECTION);
      setSelectedOnly(false);
      return;
    }
    // Keep selection during a pending move so a failed save can restore it.
    if (!moving && ids.length !== picked.size) setPicked(new Set(ids));
  }, [folderId, ids, moving, picked, sameFolder]);

  const matchedCount = useMemo(
    () => ids.reduce((count, id) => count + Number(matchIds.has(id)), 0),
    [ids, matchIds],
  );
  const hiddenCount = ids.length - matchedCount;
  const all = matchIds.size > 0 && matchedCount === matchIds.size;
  const reviewing = selectedOnly && ids.length > 0;
  const rows = useMemo(
    () => (reviewing ? members.filter(({ id }) => picked.has(id)) : matches),
    [matches, members, picked, reviewing],
  );
  const visibleCount = rows.length;
  const pageCount = Math.max(1, Math.ceil(rows.length / FOLDER_PAGE_SIZE));
  const sameFilter = sameFolder && position.filterKey === filterKey;
  const page = sameFilter ? Math.min(position.page, pageCount) : 1;
  useEffect(() => {
    if (!sameFilter || position.page !== page) setPosition({ filterKey, page });
  }, [filterKey, page, position.page, sameFilter]);
  const pageStart = (page - 1) * FOLDER_PAGE_SIZE;
  const shown = useMemo(
    () => rows.slice(pageStart, pageStart + FOLDER_PAGE_SIZE),
    [rows, pageStart],
  );
  const shownPicked = shown.reduce((count, { id }) => count + Number(picked.has(id)), 0);
  const allShown = shown.length > 0 && shownPicked === shown.length;

  function setPage(page: number) {
    setPosition({ filterKey, page });
  }

  function selectRow(id: string, checked: boolean) {
    if (!checked && reviewing && ids.length === 1) {
      clear();
      return;
    }
    if (!memberIds.has(id)) return;
    setSelection([id], checked);
  }

  function setSelection(rowIds: Iterable<string>, checked: boolean) {
    setPicked((previous) => {
      let next: Set<string> | undefined;
      for (const id of rowIds) {
        if (previous.has(id) === checked) continue;
        next ??= new Set(previous);
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next ?? previous;
    });
  }

  function selectMatches(checked: boolean) {
    setSelection(matchIds, checked);
  }

  function selectPage(checked: boolean) {
    setSelection(
      shown.map(({ id }) => id),
      checked,
    );
  }

  function toggleReview() {
    setSelectedOnly(!reviewing);
    setPage(1);
  }

  function clear() {
    setPicked(EMPTY_SELECTION);
    if (reviewing) setPage(1);
    setSelectedOnly(false);
  }

  return {
    ids,
    picked,
    reviewing,
    hiddenCount,
    all,
    mixed: !all && matchedCount > 0,
    allShown,
    someShown: !allShown && shownPicked > 0,
    shown,
    visibleCount,
    page,
    pageCount,
    setPage,
    selectRow,
    selectMatches,
    selectPage,
    toggleReview,
    clear,
  };
}
