export const ACTIVITY_RETENTION_DAYS = 90;
export const ACTIVITY_LIMIT = 3000;
export const ACTIVITY_PAGE_SIZE = 20;
export const ACTIVITY_WINDOW_DAYS = 14;

/** @typedef {{id: string, at: string, text: string, kind: string}} ActivityRecord */

/** 按本机日历日期分组，避免 UTC 午夜切错日期。 @param {Date | string} value */
export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** @param {Date} now @param {number} offset */
function dayOffset(now, offset) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date;
}

/** @param {Date} now */
export function activityRetentionStart(now) {
  return dayOffset(now, 1 - ACTIVITY_RETENTION_DAYS).getTime();
}

/**
 * 保留今天及此前 89 个本地日期的真实记录，不改写旧日志内容。
 * @template {ActivityRecord} T
 * @param {T[]} records
 * @param {Date} [now]
 * @returns {T[]}
 */
export function retainActivity(records, now = new Date()) {
  return activityRetentionWindow(records, activityRetentionStart(now), now.getTime()).retained;
}

/** @param {ActivityRecord} entry */
function isActivityRecord(entry) {
  return (
    entry &&
    typeof entry.id === "string" &&
    typeof entry.text === "string" &&
    typeof entry.kind === "string" &&
    typeof entry.at === "string"
  );
}

/**
 * Fast path for an already retained window when the new entry sorts first.
 * @template {ActivityRecord} T
 * @param {T[]} records
 * @param {T} entry
 * @param {number} oldest
 * @param {number} latest
 * @param {"before" | "after"} ties
 * @returns {T[] | undefined}
 */
export function prependRetainedActivity(records, entry, oldest, latest, ties) {
  if (!isActivityRecord(entry) || !entry.at.endsWith("Z")) return;
  const at = Date.parse(entry.at);
  if (!(at >= oldest && at <= latest)) return;

  const firstAt = records.length ? Date.parse(records[0].at) : -Infinity;
  if (at < firstAt || (at === firstAt && ties === "after")) return;

  const retained = [entry];
  for (const previous of records) {
    if (previous.id === entry.id) return;
    if (retained.length < ACTIVITY_LIMIT) retained.push(previous);
  }
  return retained;
}

/**
 * @template {ActivityRecord} T
 * @param {T[]} records
 * @param {number} oldest
 * @param {number} latest
 * @returns {{retained: T[], nextFuture: number, usesLocalTime: boolean}}
 */
export function activityRetentionWindow(records, oldest, latest) {
  let nextFuture = Infinity;
  let usesLocalTime = false;
  let descending = true;
  let previousAt = Infinity;
  let hasDuplicate = false;
  if (!Array.isArray(records)) return { retained: [], nextFuture, usesLocalTime };
  /** @type {{entry: T, at: number}[]} */
  const dated = [];
  const ids = new Set();
  for (const entry of records) {
    if (!isActivityRecord(entry)) continue;
    const at = Date.parse(entry.at);
    if (!entry.at.endsWith("Z")) usesLocalTime = true;
    if (!Number.isFinite(at) || !(at >= oldest)) continue;
    if (at > latest) nextFuture = Math.min(at, nextFuture);
    if (at <= latest) {
      if (at > previousAt) descending = false;
      previousAt = at;
      if (ids.has(entry.id)) hasDuplicate = true;
      ids.add(entry.id);
      dated.push({ entry, at });
    }
  }
  /** @type {T[]} */
  const retained = [];
  if (descending && !hasDuplicate) {
    for (const { entry } of dated) {
      retained.push(entry);
      if (retained.length === ACTIVITY_LIMIT) break;
    }
  } else {
    dated.sort((first, second) => second.at - first.at);
    const seen = new Set();
    for (const { entry } of dated) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      retained.push(entry);
      if (retained.length === ACTIVITY_LIMIT) break;
    }
  }
  // 保留引用，避免纯界面切换触发整份资产快照重新写盘。
  const unchanged =
    retained.length === records.length &&
    retained.every((entry, index) => entry === records[index]);
  return { retained: unchanged ? records : retained, nextFuture, usesLocalTime };
}

/** @template {ActivityRecord} T @param {T[]} records @param {string} [date] @param {string} [kind] @returns {T[]} */
export function matchingActivity(records, date = "", kind = "all") {
  if (!date && kind === "all") return records;
  return records.filter(
    (entry) =>
      (!date || localDateKey(entry.at) === date) && (kind === "all" || entry.kind === kind),
  );
}

/** @param {Date} now @param {number} windowIndex */
function activityDayKeys(now, windowIndex) {
  const last = -windowIndex * ACTIVITY_WINDOW_DAYS;
  const first = Math.max(1 - ACTIVITY_RETENTION_DAYS, last - ACTIVITY_WINDOW_DAYS + 1);
  return Array.from({ length: last - first + 1 }, (_, index) =>
    localDateKey(dayOffset(now, first + index)),
  );
}

/** @param {Date} now */
export function activityWindows(now) {
  return Array.from(
    { length: Math.ceil(ACTIVITY_RETENTION_DAYS / ACTIVITY_WINDOW_DAYS) },
    (_, index) => activityDayKeys(now, index),
  );
}

/** @param {ActivityRecord[]} records @param {Date} [now] @param {string} [kind] */
export function activityDays(records, now = new Date(), kind = "all") {
  const days = activityDayKeys(now, 0).map((date) => ({ date, count: 0 }));
  const counts = new Map(days.map((day) => [day.date, day]));
  for (const entry of records) {
    if (kind !== "all" && entry.kind !== kind) continue;
    const bucket = counts.get(localDateKey(entry.at));
    if (bucket) bucket.count += 1;
  }
  return days;
}

/**
 * @template {ActivityRecord} T
 * @param {T[]} records
 * @param {{date?: string, kind?: string, page?: number}} [filters]
 */
export function activityPage(records, { date = "", kind = "all", page = 1 } = {}) {
  const matches = matchingActivity(records, date, kind);
  const totalPages = Math.max(1, Math.ceil(matches.length / ACTIVITY_PAGE_SIZE));
  const currentPage = Math.max(
    1,
    Math.min(totalPages, Number.isFinite(page) ? Math.trunc(page) : 1),
  );
  return {
    items: matches.slice((currentPage - 1) * ACTIVITY_PAGE_SIZE, currentPage * ACTIVITY_PAGE_SIZE),
    page: currentPage,
    totalPages,
    total: matches.length,
  };
}
