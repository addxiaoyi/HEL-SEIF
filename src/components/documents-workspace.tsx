import { lazy, useEffect, useMemo, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { FileText, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useDocuments, type DocumentAsset, type DocumentSummary } from "@/lib/documents";
import { t } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { MARKDOWN_IMPORTED } from "@/lib/document-import-events";
import { Button } from "./ui/button";
import { DocumentMarkdownImport } from "./document-markdown-import";
import { LazyView } from "./lazy-view";
import "./document-actions.css";

const DocumentEditor = lazy(() => import("./document-editor"));
const editorFallback = (
  <div className="document-detail p-6 text-sm text-muted" role="status">
    {t("正在加载…")}
  </div>
);
const fail = (error: unknown) =>
  toast.error(error instanceof Error ? error.message : String(error));

type DeleteTarget = Pick<DocumentAsset, "id" | "title"> & { returnFocus: HTMLElement | null };
export function DocumentsWorkspace() {
  const list = useDocuments((s) => s.list);
  const selected = useDocuments((s) => s.selected);
  const openRevision = useDocuments((s) => s.openRevision);
  const load = useDocuments((s) => s.load);
  const open = useDocuments((s) => s.open);
  const create = useDocuments((s) => s.create);
  const listCollapsed = useSettings((s) => s.documentListCollapsed);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [newDocumentId, setNewDocumentId] = useState<string | null>(null);
  const [wideLayout, setWideLayout] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  useEffect(() => {
    const imported = () => {
      setQuery("");
      setFilter("all");
      setBrowsing(false);
      setNewDocumentId(null);
    };
    window.addEventListener(MARKDOWN_IMPORTED, imported);
    return () => window.removeEventListener(MARKDOWN_IMPORTED, imported);
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1101px)");
    const update = () => setWideLayout(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const listRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setBrowsing(false);
    setNewDocumentId((id) => (id === selected ? id : null));
    listRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [openRevision, selected]);
  useEffect(() => {
    if (!window.matchMedia("(max-width: 1100px)").matches) return;
    // 窄屏切换面板时让焦点跟随可见内容，阅读时不自动唤起输入键盘。
    const frame = requestAnimationFrame(() => {
      const target = browsing
        ? listRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
        : workspaceRef.current?.querySelector<HTMLElement>(".document-reader-scroll");
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, browsing]);
  const newDocument = async () => {
    try {
      await create();
      setNewDocumentId(useDocuments.getState().selected);
      setQuery("");
      setFilter("all");
      setBrowsing(false);
    } catch (cause) {
      fail(cause);
    }
  };
  useEffect(() => {
    void load().catch((e) => setError(String(e.message)));
    return () => {
      const s = useDocuments.getState();
      if (s.selected) void s.flush(s.selected).catch(fail);
    };
  }, [load]);
  const filtered = useMemo(() => {
    const needle = query.toLocaleLowerCase();
    return list.filter(
      (doc) =>
        (filter !== "unbound" || doc.bindings.length === 0) &&
        (doc.title + doc.excerpt).toLocaleLowerCase().includes(needle),
    );
  }, [list, filter, query]);
  return (
    <div
      ref={workspaceRef}
      className="documents-workspace"
      data-pane={!selected || browsing ? "list" : "editor"}
      data-library-collapsed={Boolean(selected && listCollapsed)}
    >
      <h1 className="sr-only">{t("文档资产")}</h1>
      <aside
        id="document-library"
        className="documents-list"
        aria-label={t("我的文档")}
        inert={Boolean(wideLayout && selected && listCollapsed)}
      >
        <div className="documents-library-titlebar">
          <h2 className="documents-library-title">
            <FileText className="size-4" aria-hidden="true" />
            {t("文档资产")} <span className="documents-count">{list.length}</span>
          </h2>
          <DocumentMarkdownImport onCreate={() => void newDocument()} />
        </div>
        <div className="documents-list-heading">
          <label className="documents-search">
            <Search className="size-4" />
            <input
              aria-label={t("搜索文档")}
              placeholder={t("搜索文档")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="documents-filters" data-filter={filter}>
            {[
              ["all", "全部文档"],
              ["unbound", "未关联"],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={filter === value}
                className={filter === value ? "doc-filter active" : "doc-filter"}
                onClick={() => setFilter(value)}
              >
                {t(label)}
              </button>
            ))}
          </div>
          {error && (
            <p role="alert" className="text-sm text-crit">
              {error}
            </p>
          )}
        </div>
        <div
          ref={listRef}
          className="documents-list-scroll"
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>(".document-list-item"),
            );
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            event.preventDefault();
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? buttons.length - 1
                  : Math.max(
                      0,
                      Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)),
                    );
            buttons[next]?.focus();
          }}
        >
          {filtered.map((doc) => (
            <DocumentListRow
              key={doc.id}
              doc={doc}
              selected={selected === doc.id}
              onOpen={() =>
                void open(doc.id)
                  .then(() => setBrowsing(false))
                  .catch(fail)
              }
              onDelete={(returnFocus) =>
                setDeleteTarget({ id: doc.id, title: doc.title, returnFocus })
              }
            />
          ))}
          {!filtered.length && (
            <p className="py-6 text-center text-sm text-muted">{t("暂无匹配文档")}</p>
          )}
        </div>
        <div className="documents-list-footer">{t("{0} 篇文档", filtered.length)}</div>
      </aside>
      {selected ? (
        <SelectedDocument
          key={selected}
          id={selected}
          initiallyEditing={newDocumentId === selected}
          onBrowse={() => setBrowsing(true)}
          onDelete={setDeleteTarget}
        />
      ) : (
        <div className="document-welcome">
          <FileText className="size-10 text-muted" />
          <h2 className="text-2xl font-semibold">{t("把资料留在资产旁边")}</h2>
          <p className="max-w-sm text-sm leading-relaxed text-muted">
            {t("部署笔记、项目方案、照片和参考链接，都可以保存成文档。关联资产是可选的。")}
          </p>
          <Button onClick={() => void newDocument()}>
            <Plus />
            {t("创建第一篇文档")}
          </Button>
        </div>
      )}
      {deleteTarget && (
        <DocumentDeleteDialog
          target={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          fallbackFocus={() =>
            workspaceRef.current?.querySelector<HTMLElement>(
              '.document-list-item[aria-current="page"]',
            ) ??
            workspaceRef.current?.querySelector<HTMLElement>(".document-list-item") ??
            workspaceRef.current?.querySelector<HTMLElement>(".documents-create-button") ??
            null
          }
        />
      )}
    </div>
  );
}

function SelectedDocument({
  id,
  initiallyEditing,
  onBrowse,
  onDelete,
}: {
  id: string;
  initiallyEditing: boolean;
  onBrowse: () => void;
  onDelete: (target: DeleteTarget) => void;
}) {
  const doc = useDocuments((s) => s.drafts[id]);
  if (!doc) return null;
  return (
    <LazyView fallback={editorFallback}>
      <DocumentEditor
        doc={doc}
        initiallyEditing={initiallyEditing}
        onBrowse={onBrowse}
        onDelete={(returnFocus) => onDelete({ id, title: doc.title, returnFocus })}
      />
    </LazyView>
  );
}

function DocumentListRow({
  doc,
  selected,
  onOpen,
  onDelete,
}: {
  doc: DocumentSummary;
  selected: boolean;
  onOpen: () => void;
  onDelete: (returnFocus: HTMLElement | null) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const openingDialog = useRef(false);
  const restoreMenuFocus = useRef(true);
  const title = doc.title || t("未命名文档");
  const openMenu = (trigger: HTMLElement) => {
    returnFocus.current = trigger;
    openingDialog.current = false;
    restoreMenuFocus.current = true;
    setMenuOpen(true);
  };
  return (
    <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
      <div
        className="document-list-row"
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu(rowRef.current!);
        }}
        onKeyDown={(event) => {
          if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
            event.preventDefault();
            event.stopPropagation();
            openMenu(event.target as HTMLElement);
          }
        }}
      >
        <button
          ref={rowRef}
          type="button"
          aria-current={selected ? "page" : undefined}
          className={selected ? "document-list-item active" : "document-list-item"}
          onClick={onOpen}
        >
          <span className="document-list-row-heading flex items-start gap-2">
            <span className="document-list-icon">
              <FileText className="size-4" aria-hidden="true" />
            </span>
            <strong className="min-w-0 flex-1 line-clamp-2 text-sm">{title}</strong>
          </span>
          <span className="mt-2 line-clamp-2 text-xs text-muted">
            {doc.excerpt || t("开始记录你的想法")}
          </span>
          <span className="mt-3 flex justify-between text-xs text-muted">
            <span>
              {doc.bindings.length ? t("关联 {0} 项资产", doc.bindings.length) : t("独立文档")}
            </span>
            <span>
              {doc.imageCount > 0
                ? t("{0} 张图片", doc.imageCount)
                : new Date(doc.updatedAt).toLocaleDateString()}
            </span>
          </span>
        </button>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="document-more-button"
            aria-label={t("文档操作：{0}", title)}
            title={t("文档操作：{0}", title)}
            onPointerDown={(event) => {
              returnFocus.current = event.currentTarget;
              openingDialog.current = false;
              restoreMenuFocus.current = true;
            }}
            onKeyDown={(event) => {
              returnFocus.current = event.currentTarget;
              openingDialog.current = false;
              restoreMenuFocus.current = true;
            }}
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="document-actions-menu"
            align="end"
            sideOffset={4}
            collisionPadding={8}
            aria-label={t("文档操作：{0}", title)}
            onKeyDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.stopPropagation()}
            onInteractOutside={() => {
              restoreMenuFocus.current = false;
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (
                !openingDialog.current &&
                restoreMenuFocus.current &&
                returnFocus.current?.isConnected &&
                returnFocus.current.getClientRects().length
              )
                returnFocus.current.focus({ preventScroll: true });
            }}
          >
            <DropdownMenu.Label className="document-actions-label">{title}</DropdownMenu.Label>
            <DropdownMenu.Item className="document-actions-item" onSelect={onOpen}>
              <FileText className="size-4" aria-hidden="true" />
              {t("打开文档")}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="document-actions-separator" />
            <DropdownMenu.Item
              className="document-actions-item document-actions-danger"
              onSelect={() => {
                openingDialog.current = true;
                onDelete(returnFocus.current ?? rowRef.current);
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {t("删除文档")}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </div>
    </DropdownMenu.Root>
  );
}

function DocumentDeleteDialog({
  target,
  onClose,
  fallbackFocus,
}: {
  target: DeleteTarget;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const deletingRef = useRef(false);
  const remove = async () => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setError("");
    try {
      // 固定确认时的目标；只有目标保存及删除都成功后才关闭确认框。
      await useDocuments.getState().remove(target.id);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("删除失败，请重试。"));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && !deletingRef.current && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="editor-backdrop document-delete-backdrop" />
        <AlertDialog.Content
          className="document-delete-dialog"
          aria-busy={deleting}
          onEscapeKeyDown={(event) => {
            if (deletingRef.current) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() => {
              const trigger = target.returnFocus;
              const next =
                trigger?.isConnected && trigger.getClientRects().length ? trigger : fallbackFocus();
              next?.focus({ preventScroll: true });
            });
          }}
        >
          <AlertDialog.Title className="text-lg font-semibold">
            {t("删除「{0}」？", target.title || t("未命名文档"))}
          </AlertDialog.Title>
          <AlertDialog.Description className="text-sm leading-relaxed text-muted">
            {t("删除后无法恢复，关联的资产不会受影响。")}
          </AlertDialog.Description>
          {error && (
            <p role="alert" className="text-sm text-crit">
              {error}
            </p>
          )}
          <div className="document-delete-buttons">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={deleting}>
                {t("取消")}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button
                variant="danger"
                disabled={deleting}
                onClick={(event) => {
                  event.preventDefault();
                  void remove();
                }}
              >
                {t(deleting ? "正在删除…" : "删除文档")}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
