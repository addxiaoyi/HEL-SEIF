import { ArrowLeft, X } from "lucide-react";
import { lazy, useEffect, type ReactNode } from "react";
import { desktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { usePresence } from "@/lib/motion";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { isWeb } from "@/lib/web";
import { LazyView } from "./lazy-view";
import { ProfileForm } from "./onboarding";
import { Button } from "./ui/button";
import { PrimaryIdentityPanel } from "./primary-identity-panel";

const AgentSettings = lazy(() =>
  import("./agent-settings").then((module) => ({ default: module.AgentSettings })),
);
const StorageSettings = lazy(() =>
  import("./storage-settings").then((module) => ({ default: module.StorageSettings })),
);
const BackupSettings = lazy(() =>
  import("./backup-settings").then((module) => ({ default: module.BackupSettings })),
);
const MailPushSettings = lazy(() =>
  import("./mail-push-settings").then((module) => ({ default: module.MailPushSettings })),
);
const WebPushSettings = lazy(() =>
  import("./web-push-settings").then((module) => ({ default: module.WebPushSettings })),
);
const ExtensionSettings = lazy(() =>
  import("./extension-settings").then((module) => ({ default: module.ExtensionSettings })),
);
const WebAccountSettings = lazy(() =>
  import("./web-account-settings").then((module) => ({ default: module.WebAccountSettings })),
);
const WebSecuritySettings = lazy(() =>
  import("./web-security-settings").then((module) => ({ default: module.WebSecuritySettings })),
);
const SyncSettings = lazy(() =>
  import("./sync-settings").then((module) => ({ default: module.SyncSettings })),
);
const Appearance = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.Appearance })),
);
const TerminalSettings = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.TerminalSettings })),
);
const Monitoring = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.Monitoring })),
);
const VaultSection = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.VaultSection })),
);
const DataSection = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.DataSection })),
);
const About = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.About })),
);
const Changelog = lazy(() =>
  import("./settings-sections").then((module) => ({ default: module.Changelog })),
);
const IntegrationsSettings = lazy(() =>
  import("./integrations/integrations-settings").then((module) => ({
    default: module.IntegrationsSettings,
  })),
);

type Tab =
  | "profile"
  | "appearance"
  | "terminal"
  | "monitoring"
  | "integrations"
  | "vault"
  | "data"
  | "sync"
  | "agent"
  | "mail-push"
  | "extension"
  | "storage"
  | "about"
  | "changelog";

// 十余个设置项按用途分组，避免平铺列表难以定位。
const TAB_GROUPS: Array<{ title: string; tabs: Array<{ id: Tab; label: string }> }> = [
  {
    title: "个人",
    tabs: [
      { id: "profile", label: "个人资料" },
      { id: "appearance", label: "外观" },
    ],
  },
  {
    title: "连接与服务",
    tabs: [
      { id: "agent", label: "模型与知识库" },
      { id: "integrations", label: "云服务与探针" },
      { id: "monitoring", label: "监控采集" },
      { id: "terminal", label: "终端" },
      { id: "mail-push", label: "邮件推送" },
      { id: "extension", label: "浏览器插件" },
    ],
  },
  {
    title: "数据与安全",
    tabs: [
      { id: "vault", label: "密钥库" },
      { id: "data", label: "数据" },
      { id: "sync", label: "同步" },
      { id: "storage", label: "存储" },
    ],
  },
  {
    title: "关于",
    tabs: [
      { id: "about", label: "关于Helself" },
      { id: "changelog", label: "更新日志" },
    ],
  },
];

/** 右上角的设置弹窗：所有分页同一尺寸（与「云服务与探针」一致），切换分页时窗口不跳动。 */
export function Settings() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const { mounted, shown } = usePresence(open, 180);

  useEffect(() => {
    const show = (tab: Tab) => () => {
      const state = useAppStore.getState();
      state.setSettingsTab(tab);
      // 已经在设置页里时就地切换分页，不再叠一层弹窗。
      if (!state.settingsPage) setOpen(true);
    };
    const showProfile = show("profile");
    const showIntegrations = show("integrations");
    window.addEventListener("settings:profile", showProfile);
    window.addEventListener("settings:integrations", showIntegrations);
    return () => {
      window.removeEventListener("settings:profile", showProfile);
      window.removeEventListener("settings:integrations", showIntegrations);
    };
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".editor-dialog"))
        setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <button
        type="button"
        aria-label={t("关闭设置")}
        className="anim-scrim absolute inset-0 bg-ink/40"
        data-shown={shown}
        onClick={() => setOpen(false)}
      />
      <div
        data-shown={shown}
        role="dialog"
        aria-modal="true"
        aria-label={t("设置")}
        className="settings-dialog anim-panel relative z-10 flex w-full overflow-hidden rounded-2xl bg-card shadow-float"
      >
        <SettingsBody
          header={
            <div className="sticky top-0 z-10 flex items-center justify-end bg-card/90 px-3 py-2 backdrop-blur">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("关闭")}
                onClick={() => setOpen(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
          }
        />
      </div>
    </div>
  );
}

/**
 * 头像菜单进入的系统设置：主内容区里的一页，左侧分组导航、右侧内容，
 * 顶部返回原页面；后退、Esc 都先回到原页面。
 */
export function SettingsPage() {
  const open = useAppStore((s) => s.settingsPage);
  const close = useAppStore((s) => s.closeSettingsPage);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], .editor-dialog')) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
  if (!open) return null;
  return (
    <section className="settings-page" aria-label={t("设置")}>
      <div className="detail-bar">
        <button type="button" className="detail-back" onClick={close}>
          <ArrowLeft aria-hidden="true" />
          <span>{t("返回")}</span>
        </button>
      </div>
      <header className="settings-page-head">
        <h1>{t("系统设置")}</h1>
        <p>{t("外观、连接、数据与安全，都在这里调整。")}</p>
      </header>
      <div className="settings-page-panel">
        <SettingsBody />
      </div>
    </section>
  );
}

function SettingsBody({ header }: { header?: ReactNode }) {
  const tab = useAppStore((s) => s.settingsTab) as Tab;
  const setTab = useAppStore((s) => s.setSettingsTab);
  return (
    <>
      <nav className="settings-nav flex min-h-0 w-40 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line p-2">
        <h2 className="px-3 pb-2 pt-3 text-meta font-semibold tracking-tight">{t("设置")}</h2>
        {TAB_GROUPS.map((group) => (
          <div key={group.title} role="group" aria-label={t(group.title)} className="mb-2">
            <div className="settings-tab-group">{t(group.title)}</div>
            {group.tabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-current={tab === entry.id ? "page" : undefined}
                className={cn("settings-tab", tab === entry.id && "settings-tab-on")}
                onClick={() => setTab(entry.id)}
              >
                {t(isWeb() && entry.id === "mail-push" ? "提醒推送" : entry.label)}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="settings-content min-w-0 flex-1 overflow-y-auto">
        {header}
        <div key={tab} className="settings-content-body px-6 pb-8">
          <LazyView>
            {tab === "profile" &&
              (desktop() ? (
                <div className="space-y-6">
                  <PrimaryIdentityPanel />
                  <ProfileForm />
                </div>
              ) : (
                <div className="space-y-6">
                  <ProfileForm />
                  {isWeb() && <WebAccountSettings />}
                  {isWeb() && <WebSecuritySettings />}
                </div>
              ))}
            {tab === "appearance" && <Appearance />}
            {tab === "terminal" && <TerminalSettings />}
            {tab === "monitoring" && <Monitoring />}
            {tab === "integrations" && <IntegrationsSettings />}
            {tab === "vault" && <VaultSection />}
            {tab === "data" && (
              <>
                <DataSection />
                <BackupSettings />
              </>
            )}
            {tab === "sync" && <SyncSettings />}
            {tab === "agent" && <AgentSettings />}
            {tab === "mail-push" && (isWeb() ? <WebPushSettings /> : <MailPushSettings />)}
            {tab === "extension" && <ExtensionSettings />}
            {tab === "storage" && <StorageSettings />}
            {tab === "about" && <About />}
            {tab === "changelog" && <Changelog />}
          </LazyView>
        </div>
      </div>
    </>
  );
}
