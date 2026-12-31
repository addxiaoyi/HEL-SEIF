import { useAppStore } from "./store";
import { readDocument, useDocuments } from "./documents";
import { assetEntries, refKey, type AssetLink, type AssetRef } from "./operations";
import type { Relation, ResourceRef } from "./resource-relations.mjs";

interface BindingUpdate {
  added: number;
  changed: boolean;
  missing: Set<string>;
}

const documentUpdates = new Map<string, Promise<BindingUpdate>>();
const MISSING_ASSET = "关联资源已不存在，请刷新后重试。";
const DOCUMENT_PAIR = "请选择至少一项账号或其他资产，文档通过共同资产组成关联组。";

export async function confirmResourceRelations(relations: Relation[]) {
  const assetPairs: { id: string; link: AssetLink }[] = [];
  const byDocument = new Map<string, { id: string; asset: AssetRef }[]>();
  const failures: { id: string; message: string }[] = [];

  for (const { id, from, to } of relations) {
    if (from.kind !== "document" && to.kind !== "document") {
      assetPairs.push({
        id,
        link: { from: { kind: from.kind, id: from.id }, to: { kind: to.kind, id: to.id } },
      });
    } else if (from.kind === "document" && to.kind === "document") {
      failures.push({ id, message: DOCUMENT_PAIR });
    } else {
      const doc = from.kind === "document" ? from : to;
      const asset = (from.kind === "document" ? to : from) as AssetRef;
      const bindings = byDocument.get(doc.id) ?? [];
      bindings.push({ id, asset });
      byDocument.set(doc.id, bindings);
    }
  }

  let documentCount = 0;
  for (const [docId, bindings] of byDocument) {
    try {
      const { added, missing } = await queueDocumentBindings(
        docId,
        bindings.map(({ asset }) => asset),
        true,
      );
      documentCount += added;
      for (const { id, asset } of bindings)
        if (missing.has(refKey(asset))) failures.push({ id, message: MISSING_ASSET });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      for (const { id } of bindings) failures.push({ id, message });
    }
  }

  const state = useAppStore.getState();
  const known = new Set(assetEntries(state).map(refKey));
  const assetLinks: AssetLink[] = [];
  for (const { id, link } of assetPairs) {
    if (known.has(refKey(link.from)) && known.has(refKey(link.to))) assetLinks.push(link);
    else failures.push({ id, message: MISSING_ASSET });
  }
  return { saved: state.linkAssetRelations(assetLinks, documentCount), failures };
}

/** 图中的连线与文档详情共用同一份绑定数据。 */
export async function updateResourceRelation(from: ResourceRef, to: ResourceRef, remove = false) {
  if (from.kind === "document" && to.kind === "document") throw new Error(DOCUMENT_PAIR);
  const document = from.kind === "document" ? from : to.kind === "document" ? to : null;
  if (!document) return applyResourceRelation(from, to, remove);
  const asset = from.kind === "document" ? to : from;
  const changed = await updateDocumentBinding(document.id, asset as AssetRef, !remove);
  if (changed) useAppStore.getState().log(remove ? "已解除一条资源关联" : "已确认一条资源关联");
}

export async function updateDocumentBinding(
  documentId: string,
  asset: AssetRef,
  linked: boolean,
): Promise<number> {
  const { changed, missing } = await queueDocumentBindings(documentId, [asset], linked);
  if (missing.size) throw new Error(MISSING_ASSET);
  return changed ? 1 : 0;
}

async function queueDocumentBindings(documentId: string, assets: AssetRef[], linked: boolean) {
  const previous = documentUpdates.get(documentId);
  const apply = () => applyDocumentBindings(documentId, assets, linked);
  const task = previous ? previous.then(apply, apply) : apply();
  documentUpdates.set(documentId, task);
  try {
    return await task;
  } finally {
    if (documentUpdates.get(documentId) === task) documentUpdates.delete(documentId);
  }
}

async function applyDocumentBindings(
  documentId: string,
  assets: AssetRef[],
  linked: boolean,
): Promise<BindingUpdate> {
  const documents = useDocuments.getState();
  const status = documents.status[documentId];
  const pending = status && status !== "saved";
  // 重试先保存失败的草稿，活动计数以重试前的已保存版本为准。
  const savedBeforeFlush = pending ? documents.savedSummaries[documentId] : undefined;
  if (pending) await documents.flush(documentId);
  const beforeRead = useDocuments.getState().drafts[documentId];
  const current = await readDocument(documentId);
  // Reads can overlap editor input, so apply the binding to the newest draft.
  const latestDraft = useDocuments.getState().drafts[documentId];
  const base = latestDraft && latestDraft !== beforeRead ? latestDraft : current;
  const known = new Set(assetEntries(useAppStore.getState()).map(refKey));
  const requested = new Map<string, AssetRef>();
  const missing = new Set<string>();
  for (const asset of assets) {
    const key = refKey(asset);
    if (known.has(key)) requested.set(key, asset);
    else missing.add(key);
  }
  if (!requested.size) return { added: 0, changed: false, missing };

  const bindings = new Map<string, AssetRef>();
  for (const binding of base.bindings) {
    const key = refKey(binding);
    if (!bindings.has(key)) bindings.set(key, binding);
  }
  const previous = new Set((savedBeforeFlush ?? current).bindings.map(refKey));
  let affected = 0;
  let needsSave = bindings.size !== base.bindings.length;
  for (const [key, asset] of requested) {
    if (previous.has(key) !== linked) affected++;
    if (!linked) {
      if (bindings.delete(key)) needsSave = true;
    } else if (!bindings.has(key)) {
      bindings.set(key, { kind: asset.kind, id: asset.id });
      needsSave = true;
    }
  }
  if (needsSave) {
    documents.change({ ...base, bindings: [...bindings.values()] });
    await documents.flush(documentId);
  }
  return { added: linked ? affected : 0, changed: affected > 0, missing };
}

async function applyResourceRelation(from: ResourceRef, to: ResourceRef, remove: boolean) {
  if (from.kind === "document" || to.kind === "document") throw new Error("文档关联需要文档标识。");
  const state = useAppStore.getState();
  const assets = new Set(assetEntries(state).map(refKey));
  for (const ref of [from, to])
    if (ref.kind !== "document" && !assets.has(refKey(ref as AssetRef)))
      throw new Error(MISSING_ASSET);
  const left: AssetRef = { kind: from.kind, id: from.id };
  const right: AssetRef = { kind: to.kind, id: to.id };
  state.updateAssetRelation(left, right, remove);
}
