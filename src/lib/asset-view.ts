import { hasServerMetrics, hasServerObservation } from "./server-observation.mjs";
import type {
  AssetKind,
  AssetType,
  Billing,
  ServiceAsset,
  Snapshot,
  Status,
  ViewId,
} from "./types.ts";
import type { IntegrationRef } from "./integrations.ts";
import { refKey, type AssetRef } from "./operations.ts";

export interface AssetRow extends AssetRef {
  name: string;
  detail: string;
  tags: string[];
  status: Status;
  pending?: boolean;
  expires?: string;
  cpu?: number;
  memory?: number;
  monthlyUsd?: number;
  /** 以下字段只在对应类型的表格里使用，每类资产各取所需。 */
  disk?: number;
  os?: string;
  region?: string;
  billing?: Billing;
  registrar?: string;
  dns?: string;
  autoRenew?: boolean;
  integration?: IntegrationRef;
  provider?: string;
  plan?: string;
  usageText?: string;
  issuer?: string;
  mailKind?: "mailbox" | "alias" | "forward";
  mailUsedPct?: number;
  secretKind?: string;
  lastRotated?: string;
  serviceCategory?: string;
  serviceTypeId?: string;
  serviceTypeName?: string;
  url?: string;
  search: string;
}

export const VIEW_ASSET_KIND: Partial<Record<ViewId, AssetKind>> = {
  servers: "server",
  domains: "domain",
  certs: "cert",
  mail: "mail",
  ai: "ai",
  vault: "secret",
  services: "service",
};
export const GRAPH_KINDS: AssetKind[] = [
  "domain",
  "cert",
  "server",
  "service",
  "mail",
  "ai",
  "secret",
];

export function assetCollections(s: Snapshot) {
  return {
    servers: s.servers,
    domains: s.domains,
    certs: s.certs,
    mailboxes: s.mailboxes,
    aiAssets: s.aiAssets,
    secrets: s.secrets,
    services: s.services,
    assetTypes: s.assetTypes,
  };
}

function serviceDetail(service: ServiceAsset): string {
  return `${service.provider} · ${service.url || service.category}`;
}

export function serviceSearchText(service: ServiceAsset, typeName?: string): string {
  return [
    service.name,
    serviceDetail(service),
    (service.tags ?? []).join(" "),
    service.category,
    typeName,
    Object.values(service.fields ?? {}).join(" "),
  ]
    .join(" ")
    .toLocaleLowerCase();
}

export function activeServiceType(
  types: AssetType[] | undefined,
  savedId: string,
): string | undefined {
  return savedId !== "all" && types?.some((type) => type.id === savedId) ? savedId : undefined;
}

export function assetRows(s: Snapshot): AssetRow[] {
  const assetTypeNames = new Map((s.assetTypes ?? []).map((type) => [type.id, type.name]));
  const row = (
    kind: AssetKind,
    item: { id: string; tags: string[]; status: Status },
    name: string,
    detail: string,
    extra: Partial<AssetRow> = {},
  ): AssetRow => ({
    kind,
    id: item.id,
    name,
    detail,
    tags: item.tags ?? [],
    status: item.status,
    ...extra,
    search: extra.search ?? `${name} ${detail} ${(item.tags ?? []).join(" ")}`.toLocaleLowerCase(),
  });
  return [
    ...s.servers.map((x) =>
      row("server", x, x.name, `${x.username}@${x.host}:${x.port}`, {
        pending: !hasServerObservation(x),
        cpu: hasServerMetrics(x) ? x.cpu : undefined,
        memory: hasServerMetrics(x) ? x.memory : undefined,
        disk: hasServerMetrics(x) ? x.disk : undefined,
        os: x.os,
        region: x.region,
        expires: x.expiresAt,
        billing: x.billing,
        integration: x.integration,
        search:
          `${x.name} ${x.host} ${x.username} ${x.label} ${x.os} ${x.region} ${x.tags.join(" ")}`.toLocaleLowerCase(),
      }),
    ),
    ...s.domains.map((x) =>
      row("domain", x, x.name, `${x.registrar} · ${x.dns}`, {
        expires: x.expiresAt || undefined,
        registrar: x.registrar,
        dns: x.dns,
        autoRenew: x.autoRenew,
        billing: x.billing,
        integration: x.integration,
      }),
    ),
    ...s.certs.map((x) =>
      row("cert", x, x.cn, x.issuer, {
        expires: x.expiresAt,
        issuer: x.issuer,
        search: `${x.cn} ${x.issuer} ${x.sans.join(" ")} ${x.tags.join(" ")}`.toLocaleLowerCase(),
      }),
    ),
    ...s.mailboxes.map((x) =>
      row("mail", x, x.address, x.forwardTo || x.domain, {
        mailKind: x.kind,
        mailUsedPct: x.quotaMb > 0 ? Math.min(100, (x.usedMb / x.quotaMb) * 100) : undefined,
      }),
    ),
    ...s.aiAssets.map((x) =>
      row("ai", x, x.name, `${x.provider} · ${x.plan}`, {
        expires: x.oauthAccountId ? (x.subscriptionExpiresAt ?? undefined) : x.renewsAt,
        monthlyUsd: x.monthlyUsdKnown === false ? undefined : x.monthlyUsd,
        provider: x.provider,
        plan: x.plan,
        usageText: x.usageSummary || (x.usagePct > 0 ? `${Math.round(x.usagePct)}%` : undefined),
      }),
    ),
    ...s.secrets.map((x) =>
      row("secret", x, x.name, x.kind, { secretKind: x.kind, lastRotated: x.lastRotated }),
    ),
    ...(s.services ?? []).map((service) => {
      const typeName = service.typeId ? assetTypeNames.get(service.typeId) : undefined;
      return row("service", service, service.name, serviceDetail(service), {
        expires: service.expiresAt,
        billing: service.billing,
        provider: service.provider,
        serviceCategory: service.category,
        serviceTypeId: service.typeId,
        serviceTypeName: typeName,
        url: service.url,
        integration: service.integration,
        search: serviceSearchText(service, typeName),
      });
    }),
  ];
}

export function filterAssetRows(
  rows: AssetRow[],
  view: ViewId,
  query: string,
  attention: boolean,
  tags: string[],
  serviceTypeId?: string,
): AssetRow[] {
  const kind = VIEW_ASSET_KIND[view];
  const activeType = view === "services" ? serviceTypeId : undefined;
  const text = query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (!kind || kind === row.kind) &&
      (!activeType || row.serviceTypeId === activeType) &&
      (!attention || (!row.pending && row.status !== "online")) &&
      tags.every((tag) => row.tags.includes(tag)) &&
      (!text || row.search.includes(text)),
  );
}

// 仅把已保存的关联绘制为边；不依据名称猜测关系，也不暴露凭据。
export function assetGraph(rows: AssetRow[], links: Snapshot["links"], vertical = false) {
  // 图引擎会把节点 ID 放入选择器，编码后可容纳资产 ID 中的引号等字符。
  const nodeId = (ref: AssetRef) => encodeURIComponent(refKey(ref));
  const ids = new Set(rows.map(refKey));
  const columns = GRAPH_KINDS.filter((kind) => rows.some((row) => row.kind === kind));
  const slots = new Map<AssetKind, number>();
  return {
    nodes: rows.map((row) => {
      const slot = slots.get(row.kind) ?? 0;
      slots.set(row.kind, slot + 1);
      return {
        id: nodeId(row),
        type: "asset" as const,
        position: vertical
          ? { x: slot * 260, y: columns.indexOf(row.kind) * 144 }
          : { x: columns.indexOf(row.kind) * 280, y: slot * 132 },
        data: { asset: row, vertical },
      };
    }),
    edges: (links ?? [])
      .filter((link) => ids.has(refKey(link.from)) && ids.has(refKey(link.to)))
      .map((link) => ({
        id: JSON.stringify([refKey(link.from), refKey(link.to)].sort()),
        source: nodeId(link.from),
        target: nodeId(link.to),
        type: "smoothstep",
      })),
  };
}
