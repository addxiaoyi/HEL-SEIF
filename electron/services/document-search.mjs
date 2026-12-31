/** @typedef {import("@tiptap/react").JSONContent} Content */
/** @typedef {{ id: string, title: string, updatedAt: string, searchTitle: string, body: string, searchBody: string }} SearchEntry */
/** @typedef {{ id: string, title: string, snippet: string, matchedIn: "title" | "body" }} SearchMatch */

export const DOCUMENT_SEARCH_QUERY_LIMIT = 256;
const RESULT_LIMIT = 20;
const SNIPPET_CONTEXT = 48;
const BLOCKS = new Set(["paragraph", "heading", "codeBlock", "horizontalRule", "hardBreak", "image"]);

/** @param {string} text */
const normalizeText = (text) => text.normalize("NFKC").replace(/\s+/g, " ").trim();

/** @param {Content | undefined} content */
function visibleText(content) {
  /** @type {string[]} */
  const fragments = [];
  /** @param {Content} node */
  const visit = (node) => {
    if (typeof node.text === "string") fragments.push(node.text);
    for (const child of node.content ?? []) visit(child);
    if (node.type && BLOCKS.has(node.type)) fragments.push(" ");
  };
  if (content) visit(content);
  return normalizeText(fragments.join(""));
}

/** @param {{ id: string, title: string, updatedAt: string, content?: Content }} doc @returns {SearchEntry} */
export function indexDocument(doc) {
  const body = visibleText(doc.content);
  return {
    id: doc.id,
    title: doc.title,
    updatedAt: doc.updatedAt,
    searchTitle: normalizeText(doc.title).toLowerCase(),
    body,
    searchBody: body.toLowerCase(),
  };
}

/** @param {unknown} query */
export function documentSearchQuery(query) {
  if (typeof query !== "string" || query.length > DOCUMENT_SEARCH_QUERY_LIMIT)
    throw new TypeError("请输入 256 字以内的文档搜索词。");
  return normalizeText(query).toLowerCase();
}

/** @param {string} text @param {number} offset @param {number} length */
function excerpt(text, offset, length) {
  let start = Math.max(0, offset - SNIPPET_CONTEXT);
  let end = Math.min(text.length, offset + length + SNIPPET_CONTEXT);
  if (start > 0 && (text.codePointAt(start - 1) ?? 0) > 0xffff) start--;
  if (end < text.length && (text.codePointAt(end - 1) ?? 0) > 0xffff) end++;
  return (start ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

/** @param {Iterable<SearchEntry>} entries @param {unknown} query @returns {{ matches: SearchMatch[], total: number }} */
export function searchDocuments(entries, query) {
  const needle = documentSearchQuery(query);
  if (!needle) return { matches: [], total: 0 };
  /** @type {Array<{ entry: SearchEntry, score: number, offset: number }>} */
  const best = [];
  let total = 0;
  /** @param {{ entry: SearchEntry, score: number, offset: number }} a @param {{ entry: SearchEntry, score: number, offset: number }} b */
  const compare = (a, b) =>
    b.score - a.score ||
    b.entry.updatedAt.localeCompare(a.entry.updatedAt) ||
    a.entry.id.localeCompare(b.entry.id);
  /** @param {{ entry: SearchEntry, score: number, offset: number }} candidate */
  const keep = (candidate) => {
    total++;
    let index = 0;
    while (index < best.length && compare(candidate, best[index]) >= 0) index++;
    if (index >= RESULT_LIMIT && best.length >= RESULT_LIMIT) return;
    best.splice(index, 0, candidate);
    if (best.length > RESULT_LIMIT) best.pop();
  };
  for (const entry of entries) {
    const titleOffset = entry.searchTitle.indexOf(needle);
    if (titleOffset >= 0) {
      const score = entry.searchTitle === needle ? 3 : titleOffset === 0 ? 2 : 1;
      keep({ entry, score, offset: titleOffset });
      continue;
    }
    const offset = entry.searchBody.indexOf(needle);
    if (offset >= 0) keep({ entry, score: 0, offset });
  }
  /** @type {SearchMatch[]} */
  const matches = best.map(({ entry, score, offset }) => ({
    id: entry.id,
    title: entry.title,
    snippet: score ? "" : excerpt(entry.body, offset, needle.length),
    matchedIn: /** @type {"title" | "body"} */ (score ? "title" : "body"),
  }));
  return { matches, total };
}
