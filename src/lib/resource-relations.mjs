/** @typedef {import('./asset-view').AssetRow} AssetRow */
/** @typedef {import('./types').Snapshot} Snapshot */
/** @typedef {import('./documents').DocumentSummary} DocumentSummary */
/** @typedef {{kind: import('./types').AssetKind | 'document', id: string}} ResourceRef */
/** @typedef {Omit<AssetRow, 'kind'> & ResourceRef & {demo?: boolean, host?: string}} ResourceRow */
/** @typedef {{id: string, from: ResourceRef, to: ResourceRef, type: 'asset' | 'document' | 'impact'}} Relation */

/** @param {ResourceRef} ref */
export const resourceKey = (ref) => JSON.stringify([ref.kind, ref.id]);
/** @param {ResourceRef} from @param {ResourceRef} to */
export const relationKey = (from, to) =>
  JSON.stringify([resourceKey(from), resourceKey(to)].sort());

/** 图与建议只使用公开元数据，绝不取账号凭据、文档正文或摘要。
 * @param {AssetRow[]} rows @param {DocumentSummary[]} documents @param {Snapshot} snapshot
 * @returns {ResourceRow[]}
 */
export function resourceRows(rows, documents, snapshot) {
  const inventory = new Map(
    [
      ...snapshot.servers.map((x) => [
        resourceKey({ kind: "server", id: x.id }),
        { demo: x.demo, host: x.host },
      ]),
      ...snapshot.domains.map((x) => [
        resourceKey({ kind: "domain", id: x.id }),
        { demo: x.demo, host: x.name },
      ]),
      ...snapshot.certs.map((x) => [
        resourceKey({ kind: "cert", id: x.id }),
        { demo: x.demo, host: x.host || x.cn },
      ]),
      ...snapshot.mailboxes.map((x) => [
        resourceKey({ kind: "mail", id: x.id }),
        { demo: x.demo, host: x.domain },
      ]),
      ...snapshot.aiAssets.map((x) => [resourceKey({ kind: "ai", id: x.id }), { demo: x.demo }]),
      ...(snapshot.services ?? []).map((x) => [
        resourceKey({ kind: "service", id: x.id }),
        {
          demo: x.demo,
          host: (() => {
            try {
              return new URL(x.url).hostname;
            } catch {
              return "";
            }
          })(),
        },
      ]),
      ...snapshot.secrets.map((x) => [resourceKey({ kind: "secret", id: x.id }), { demo: x.demo }]),
    ].map(([key, value]) => /** @type {[string, {demo?:boolean,host?:string}]} */ ([key, value])),
  );
  return [
    ...rows.map((row) => ({ ...row, ...inventory.get(resourceKey(row)) })),
    ...documents.map((doc) => ({
      kind: /** @type {const} */ ("document"),
      id: doc.id,
      name: doc.title,
      detail: "",
      tags: [],
      status: /** @type {const} */ ("online"),
      search: doc.title.toLocaleLowerCase(),
    })),
  ];
}

/** @param {ResourceRow[]} rows @param {Snapshot['links']} links @param {DocumentSummary[]} documents @returns {Relation[]} */
export function confirmedRelations(rows, links, documents) {
  const known = new Set(rows.map(resourceKey));
  const result = new Map();
  /** @param {ResourceRef} from @param {ResourceRef} to @param {'asset'|'document'} type */
  const add = (from, to, type) => {
    if (
      resourceKey(from) === resourceKey(to) ||
      !known.has(resourceKey(from)) ||
      !known.has(resourceKey(to))
    )
      return;
    const id = relationKey(from, to);
    result.set(id, {
      id,
      from: { kind: from.kind, id: from.id },
      to: { kind: to.kind, id: to.id },
      type,
    });
  };
  for (const link of links ?? []) add(link.from, link.to, "asset");
  for (const doc of documents)
    for (const ref of doc.bindings) add({ kind: "document", id: doc.id }, ref, "document");
  return [...result.values()];
}

/** 当前类型只是入口，已保存关系的整组资源都应可见。
 * @param {ResourceRow[]} rows @param {Relation[]} relations @param {ResourceRef[]} anchors
 */
export function relatedResources(rows, relations, anchors) {
  const known = new Set(rows.map(resourceKey));
  const selected = new Set(anchors.map(resourceKey).filter((key) => known.has(key)));
  const adjacency = new Map();
  for (const { from, to } of relations) {
    const a = resourceKey(from),
      b = resourceKey(to);
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
  }
  const queue = [...selected];
  for (let index = 0; index < queue.length; index++)
    for (const next of adjacency.get(queue[index]) ?? []) {
      if (!selected.has(next)) {
        selected.add(next);
        queue.push(next);
      }
    }
  return rows.filter((row) => selected.has(resourceKey(row)));
}

/** @param {ResourceRow[]} rows @param {Relation[]} relations
 * @param {NonNullable<Snapshot['services']>} services @param {ResourceRef} focus
 */
export function resourceImpact(rows, relations, services, focus) {
  const byKey = new Map(rows.map((row) => [resourceKey(row), row]));
  const focusKey = resourceKey(focus);
  const focalRow = byKey.get(focusKey);
  /** @type {Relation[]} */
  const scopedRelations = [];
  /** @type {ResourceRow[]} */
  const scopedRows = [];
  if (!focalRow) return { rows: scopedRows, relations: scopedRelations, serviceCount: 0 };

  scopedRows.push(focalRow);
  const dependencies = new Set([focusKey]);
  const directedPairs = new Set();
  for (const service of services) {
    const endpoint = service.endpoint;
    if (!endpoint) continue;
    const dependsOnFocus =
      (focus.kind === "server" && endpoint.serverId === focus.id) ||
      (focus.kind === "domain" && endpoint.domainId === focus.id);
    if (!dependsOnFocus) continue;
    const row = byKey.get(resourceKey({ kind: "service", id: service.id }));
    if (!row) continue;
    const pair = relationKey(focus, row);
    directedPairs.add(pair);
    dependencies.add(resourceKey(row));
    scopedRows.push(row);
    scopedRelations.push({ id: pair, from: focus, to: row, type: "impact" });
  }
  const serviceCount = dependencies.size - 1;

  // 手工关联和文档只提供排查线索，服务影响来自已配置的运行位置。
  const included = new Set(dependencies);
  for (const link of relations) {
    if (directedPairs.has(link.id)) continue;
    const from = resourceKey(link.from);
    const to = resourceKey(link.to);
    if (!dependencies.has(from) && !dependencies.has(to)) continue;
    const neighborKey = dependencies.has(from) ? to : from;
    const neighbor = byKey.get(neighborKey);
    if (!neighbor) continue;
    scopedRelations.push(link);
    if (included.has(neighborKey)) continue;
    included.add(neighborKey);
    scopedRows.push(neighbor);
  }
  return { rows: scopedRows, relations: scopedRelations, serviceCount };
}

/** @param {string | undefined} host */
function normalizedHost(host) {
  if (!host) return "";
  const value = host.trim().toLowerCase().replace(/\.$/, "");
  return value.includes(".") && !value.startsWith("*.") && !/[\s/@]/.test(value) ? value : "";
}

const MAX_RELATION_SUGGESTIONS = 80;
const TITLE_SCAN_LIMIT = 500;
const WORD_CHAR = /[a-z0-9]/i;

/** @param {string} title @param {string} name */
function titleMentions(title, name) {
  let start = title.indexOf(name);
  if (start === -1) return false;

  const checkBefore = WORD_CHAR.test(name[0]);
  const checkAfter = WORD_CHAR.test(name.at(-1) ?? "");
  while (start !== -1) {
    const joinedBefore = checkBefore && WORD_CHAR.test(title[start - 1] ?? "");
    const joinedAfter = checkAfter && WORD_CHAR.test(title[start + name.length] ?? "");
    if (!joinedBefore && !joinedAfter) return true;
    start = title.indexOf(name, start + 1);
  }
  return false;
}

/** 自动发现只是可审阅建议；同名、同标签不直接成为已确认关系。
 * @param {ResourceRow[]} rows @param {Relation[]} relations
 * @returns {Array<Relation & {basis:'host'|'tag'|'title', evidence:string}>}
 */
export function suggestRelations(rows, relations) {
  const seen = new Set(relations.map((link) => link.id));
  /** @type {Array<Relation & {basis:'host'|'tag'|'title', evidence:string}>} */
  const suggestions = [];
  const candidates = rows.filter((row) => !row.demo);
  /** @param {ResourceRow} from @param {ResourceRow} to @param {'host'|'tag'|'title'} basis @param {string} evidence */
  const add = (from, to, basis, evidence) => {
    if (
      (from.kind === to.kind && from.id === to.id) ||
      (from.kind === "document" && to.kind === "document")
    )
      return false;
    const id = relationKey(from, to);
    if (seen.has(id)) return false;
    seen.add(id);
    suggestions.push({
      id,
      from: { kind: from.kind, id: from.id },
      to: { kind: to.kind, id: to.id },
      type: from.kind === "document" || to.kind === "document" ? "document" : "asset",
      basis,
      evidence,
    });
    return suggestions.length === MAX_RELATION_SUGGESTIONS;
  };
  const hosts = new Map();
  for (const row of candidates) {
    const host = normalizedHost(row.host);
    if (!host) continue;
    for (const match of hosts.get(host) ?? []) {
      if (add(match, row, "host", host)) return suggestions;
    }
    if (!hosts.has(host)) hosts.set(host, []);
    hosts.get(host).push(row);
  }
  const generic = new Set([
    "prod",
    "production",
    "test",
    "demo",
    "web",
    "work",
    "工作",
    "个人",
    "账号",
    "默认",
  ]);
  const tags = new Map();
  for (const row of candidates)
    for (const tag of row.tags) {
      if (tag.length < 2 || generic.has(tag.toLowerCase())) continue;
      for (const match of tags.get(tag) ?? []) {
        if (add(match, row, "tag", tag)) return suggestions;
      }
      if (!tags.has(tag)) tags.set(tag, []);
      tags.get(tag).push(row);
    }
  // 按标题中的完整资产名称给建议，不检索正文，限制循环规模。
  const assets = candidates
    .filter((row) => row.kind !== "document" && row.name.length >= 4)
    .slice(0, TITLE_SCAN_LIMIT);
  const docs = candidates.filter((row) => row.kind === "document").slice(0, TITLE_SCAN_LIMIT);
  if (!assets.length || !docs.length) return suggestions;

  const assetNames = assets.map((asset) => ({ asset, name: asset.name.toLocaleLowerCase() }));
  for (const doc of docs) {
    const title = doc.name.toLocaleLowerCase();
    for (const { asset, name } of assetNames) {
      if (!titleMentions(title, name)) continue;
      if (add(doc, asset, "title", asset.name)) return suggestions;
    }
  }
  return suggestions;
}

/** @param {ResourceRow[]} rows @param {Relation[]} relations @param {boolean} vertical */
export function resourceGraph(rows, relations, vertical) {
  const kinds = ["secret", "server", "service", "domain", "cert", "mail", "ai", "document"].filter(
    (kind) => rows.some((row) => row.kind === kind),
  );
  const slots = new Map();
  const known = new Set(rows.map(resourceKey));
  const nodeId = (/** @type {ResourceRef} */ ref) => encodeURIComponent(resourceKey(ref));
  return {
    nodes: rows.map((row) => {
      const slot = slots.get(row.kind) ?? 0;
      slots.set(row.kind, slot + 1);
      return {
        id: nodeId(row),
        type: /** @type {const} */ ("asset"),
        position: vertical
          ? { x: slot * 260, y: kinds.indexOf(row.kind) * 150 }
          : { x: kinds.indexOf(row.kind) * 280, y: slot * 140 },
        data: { asset: row, vertical },
      };
    }),
    edges: relations
      .filter(({ from, to }) => known.has(resourceKey(from)) && known.has(resourceKey(to)))
      .map((link, index) => {
        const fromColumn = kinds.indexOf(link.from.kind),
          toColumn = kinds.indexOf(link.to.kind);
        const directed = link.type === "impact";
        const forward = directed || fromColumn <= toColumn;
        const bypass = Math.abs(fromColumn - toColumn) !== 1 || (directed && fromColumn > toColumn);
        return {
          id: link.id,
          source: nodeId(forward ? link.from : link.to),
          target: nodeId(forward ? link.to : link.from),
          type: "resource",
          data: { relation: link, vertical, bypass, laneOffset: 40 + (index % 5) * 12 },
          style: link.type === "document" ? { strokeDasharray: "5 4" } : undefined,
        };
      }),
  };
}

/** 从两端侧边接入，长距离与同列关系统一沿节点区域外侧绕行。
 * @param {{sourceX:number,sourceY:number,targetX:number,targetY:number,vertical:boolean,bypass:boolean,lane:number}} input
 */
export function resourceRelationPath({
  sourceX,
  sourceY,
  targetX,
  targetY,
  vertical,
  bypass,
  lane,
}) {
  const source = vertical ? [sourceY, sourceX] : [sourceX, sourceY];
  const target = vertical ? [targetY, targetX] : [targetX, targetY];
  const gap = 20;
  const middle = (source[0] + target[0]) / 2;
  const route =
    bypass || source[0] >= target[0]
      ? [
          source,
          [source[0] + gap, source[1]],
          [source[0] + gap, lane],
          [target[0] - gap, lane],
          [target[0] - gap, target[1]],
          target,
        ]
      : [source, [middle, source[1]], [middle, target[1]], target];
  const points = route
    .map(([u, v]) => (vertical ? [v, u] : [u, v]))
    .filter(
      (point, index, all) =>
        !index || point[0] !== all[index - 1][0] || point[1] !== all[index - 1][1],
    );
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let index = 1; index < points.length - 1; index++) {
    const before = points[index - 1],
      corner = points[index],
      after = points[index + 1];
    const incoming = Math.hypot(corner[0] - before[0], corner[1] - before[1]);
    const outgoing = Math.hypot(after[0] - corner[0], after[1] - corner[1]);
    const radius = Math.min(8, incoming / 2, outgoing / 2);
    const enter = corner.map((value, axis) => value + ((before[axis] - value) * radius) / incoming);
    const leave = corner.map((value, axis) => value + ((after[axis] - value) * radius) / outgoing);
    path += ` L ${enter[0]} ${enter[1]} Q ${corner[0]} ${corner[1]} ${leave[0]} ${leave[1]}`;
  }
  const end = points[points.length - 1];
  return `${path} L ${end[0]} ${end[1]}`;
}
