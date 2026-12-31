import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ExternalLink, KeyRound, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { desktop } from "@/lib/desktop";
import { type AppState, useAppStore } from "@/lib/store";
import { useProfile } from "@/lib/profile";
import { useVault } from "@/lib/vault-state";
import { getLocale, subscribeLocale, t } from "@/lib/i18n";
import { Button } from "./ui/button";

type CaptureItem = {
  id: string;
  title: string;
  url: string;
  hasCredential?: boolean;
  username?: string;
  source?: string;
};

function canShowCapture(state: AppState) {
  return state.hydrated && !state.composerOpen && !state.settingsOpen && !state.expanded;
}

export const CaptureInbox = memo(function CaptureInbox() {
  const [items, setItems] = useState<CaptureItem[]>([]);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const generation = useRef(0);
  const sourceRevision = useRef({ capture: 0, extension: 0 });
  const refreshCapture = useRef<(() => void) | null>(null);
  const refreshExtension = useRef<(() => void) | null>(null);
  const ready = useProfile((s) => s.profile?.ready);
  const canShow = useAppStore(canShowCapture);
  useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  useEffect(() => {
    const api = desktop();
    if (!api) return;
    let active = true;
    const revisions = sourceRevision.current;
    const invalidate = () => {
      generation.current++;
    };
    const refreshCaptures = () => {
      const current = ++revisions.capture;
      void api.capture
        .list()
        .then((sites) => {
          if (active && current === revisions.capture)
            setItems((list) => [...list.filter((entry) => entry.hasCredential), ...sites]);
        })
        .catch((error) => {
          if (active && current === revisions.capture) toast.error(String(error));
        });
    };
    const refreshAccounts = () => {
      const current = ++revisions.extension;
      void api.extension
        .list()
        .then((accounts) => {
          if (active && current === revisions.extension)
            setItems((list) => [...accounts, ...list.filter((entry) => !entry.hasCredential)]);
        })
        .catch((error) => {
          if (active && current === revisions.extension) toast.error(String(error));
        });
    };
    const off = api.capture.onChanged(refreshCaptures);
    const offExtension = api.extension.onChanged(refreshAccounts);
    refreshCapture.current = refreshCaptures;
    refreshExtension.current = refreshAccounts;
    const offVault = api.onVaultChanged(() => {
      invalidate();
      setItems((list) => list.filter((entry) => !entry.hasCredential));
      refreshAccounts();
    });
    refreshCaptures();
    refreshAccounts();
    return () => {
      active = false;
      invalidate();
      revisions.capture++;
      revisions.extension++;
      refreshCapture.current = null;
      refreshExtension.current = null;
      off();
      offExtension();
      offVault();
    };
  }, []);
  const item = items[0];
  if (!item || !ready || !canShow) return null;
  async function dismiss() {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    try {
      await (item.hasCredential ? desktop()?.extension : desktop()?.capture)?.discard(item.id);
      setItems((list) =>
        list.filter((entry) => entry.hasCredential !== item.hasCredential || entry.id !== item.id),
      );
      if (item.hasCredential) refreshExtension.current?.();
      else refreshCapture.current?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  async function accept() {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    const current = generation.current;
    const { openComposer } = useAppStore.getState();
    try {
      if (item.hasCredential) {
        const api = desktop()!;
        const captured = await api.extension.take(item.id);
        // 领取过程中锁库、卸载或打开其他表单时，不把凭据放回界面。
        if (
          current !== generation.current ||
          !useVault.getState().unlocked ||
          useAppStore.getState().composerOpen
        )
          return;
        openComposer("secret", null, {
          kind: "password",
          name: captured.title,
          _url: captured.url,
          _username: captured.username,
          _password: captured.password,
          _captureId: captured.id,
        });
        setItems((list) =>
          list.filter(
            (entry) => entry.hasCredential !== item.hasCredential || entry.id !== item.id,
          ),
        );
        refreshExtension.current?.();
      } else if (useProfile.getState().profile?.ready && canShowCapture(useAppStore.getState())) {
        const saved = useAppStore.getState().secrets.find((entry) => entry.id === item.id);
        openComposer("secret", null, {
          kind: saved?.kind === "account" ? "account" : "password",
          name: saved?.name ?? item.title,
          _url: item.url,
          _siteCaptureId: item.id,
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("账号接收失败"));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  return (
    <aside
      className="fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-lg rounded-lg border border-line bg-card p-4 shadow-float"
      aria-label={t("浏览器待保存网站")}
    >
      <div className="flex items-center gap-3">
        {item.hasCredential ? (
          <KeyRound className="size-5 shrink-0 text-muted" />
        ) : (
          <ExternalLink className="size-5 shrink-0 text-muted" />
        )}
        <div className="min-w-0 flex-1">
          <strong className="flex items-center gap-2">
            <span className="truncate">{item.title}</span>
            {item.source === "auto" && (
              <span className="shrink-0 rounded-full bg-line px-2 py-0.5 text-2xs text-muted">
                {t("自动采集")}
              </span>
            )}
          </strong>
          <p className="break-all text-meta text-muted">{item.url}</p>
          {item.username && <p className="truncate text-meta text-muted">{item.username}</p>}
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          title={t("忽略网站")}
          aria-label={t("忽略网站")}
          disabled={busy}
          onClick={() => void dismiss()}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-meta text-muted">{t("{0} 个网站待确认", items.length)}</span>
        <Button onClick={() => void accept()} disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {item.hasCredential ? t("核对账号并保存") : t("填写账号并保存")}
        </Button>
      </div>
    </aside>
  );
});
