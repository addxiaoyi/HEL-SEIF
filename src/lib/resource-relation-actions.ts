import { useAppStore } from "./store";
import { readDocument, useDocuments } from "./documents";
import { assetEntries, refKey, type AssetRef } from "./operations";
import type { ResourceRef } from "./resource-relations.mjs";

const documentUpdates = new Map<string, Promise<void>>();

/** 图中的连线与文档详情共用同一份绑定数据。 */
export async function updateResourceRelation(from: ResourceRef, to: ResourceRef, remove = false) {
  if (from.kind === "document" && to.kind === "document")
    throw new Error("请选择至少一项账号或其他资产，文档通过共同资产组成关联组。");
  const document = from.kind === "document" ? from : to.kind === "document" ? to : null;
  if (!document) return applyResourceRelation(from, to, remove);
  const asset = from.kind === "document" ? to : from;
  await updateDocumentBinding(document.id, asset as AssetRef, !remove);
  useAppStore.getState().log(remove ? "已解除一条资源关联" : "已确认一条资源关联");
}

export async function updateDocumentBinding(documentId: string, asset: AssetRef, linked: boolean) {
  const previous = documentUpdates.get(documentId) ?? Promise.resolve();
  const task = previous.catch(() => {}).then(() => applyDocumentBinding(documentId, asset, linked));
  documentUpdates.set(documentId, task);
  try {
    await task;
  } finally {
    if (documentUpdates.get(documentId) === task) documentUpdates.delete(documentId);
  }
}

async function applyDocumentBinding(documentId: string, asset: AssetRef, linked: boolean) {
  const state = useAppStore.getState();
  if (!assetEntries(state).some((item) => refKey(item) === refKey(asset)))
    throw new Error("关联资源已不存在，请刷新后重试。");
  const documents = useDocuments.getState();
  if (documents.status[documentId] && documents.status[documentId] !== "saved")
    await documents.flush(documentId);
  const beforeRead = useDocuments.getState().drafts[documentId];
  const current = await readDocument(documentId);
  // Reads can overlap editor input, so apply the binding to the newest draft.
  const latestDraft = useDocuments.getState().drafts[documentId];
  const base = latestDraft && latestDraft !== beforeRead ? latestDraft : current;
  const bindings = base.bindings.filter((ref) => refKey(ref) !== refKey(asset));
  if (linked) bindings.push({ kind: asset.kind, id: asset.id });
  documents.change({ ...base, bindings });
  await useDocuments.getState().flush(documentId);
}

async function applyResourceRelation(from: ResourceRef, to: ResourceRef, remove: boolean) {
  if (from.kind === "document" || to.kind === "document") throw new Error("文档关联需要文档标识。");
  const state = useAppStore.getState();
  const assets = new Set(assetEntries(state).map(refKey));
  for (const ref of [from, to])
    if (ref.kind !== "document" && !assets.has(refKey(ref as AssetRef)))
      throw new Error("关联资源已不存在，请刷新后重试。");
  const left: AssetRef = { kind: from.kind, id: from.id };
  const right: AssetRef = { kind: to.kind, id: to.id };
  if (remove) state.unlinkAssets(left, right);
  else state.linkAssets(left, right);
  state.log(remove ? "已解除一条资源关联" : "已确认一条资源关联");
}
