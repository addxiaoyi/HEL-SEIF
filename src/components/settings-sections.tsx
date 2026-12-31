import { vaultApi } from "@/lib/vault-api";
import {
  Check,
  ExternalLink,
  FolderOpen,
  Loader2,
  Lock,
  Monitor,
  Moon,
  ScrollText,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { CalendarExport, DesktopSettings } from "./operations-panel";
import { AppUpdatePanel } from "./app-update-panel";
import { hostBridge, openExternal } from "@/lib/web-bridge";
import { Field, Input, Select } from "./ui/input";
import { RELEASES } from "@/lib/changelog";
import { desktop, type AppInfo } from "@/lib/desktop";
import { useSettings, ZOOM_PERCENTS, type ZoomPercent, type ThemeChoice } from "@/lib/settings";
import { snapshotOf, useAppStore } from "@/lib/store";
import { cn, downloadJson } from "@/lib/utils";
import { useVault } from "@/lib/vault-state";
import { t, type LocaleChoice } from "@/lib/i18n";
import { TERMINAL_CURSORS, TERMINAL_FONTS, TERMINAL_THEMES } from "@/lib/terminal-appearance.mjs";

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {hint && <p className="mt-1 text-meta leading-relaxed text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-meta font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-2xs leading-relaxed text-subtle">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const THEMES: Array<{ id: ThemeChoice; label: string; icon: LucideIcon }> = [
  { id: "system", label: "跟随系统", icon: Monitor },
  { id: "light", label: "浅色", icon: Sun },
  { id: "dark", label: "深色", icon: Moon },
];

export function Appearance() {
  const zoomPercent = useSettings((s) => s.zoomPercent);
  const zoomReady = useSettings((s) => s.zoomReady);
  const setZoomPercent = useSettings((s) => s.setZoomPercent);
  const [zoomBusy, setZoomBusy] = useState(false);
  const [zoomError, setZoomError] = useState<string | null>(null);
  const changeZoom = async (value: ZoomPercent) => {
    setZoomBusy(true);
    setZoomError(null);
    try {
      await setZoomPercent(value);
    } catch (error) {
      setZoomError(error instanceof Error ? error.message : String(error));
    } finally {
      setZoomBusy(false);
    }
  };
  const language = useSettings((s) => s.language);
  const setLanguage = useSettings((s) => s.setLanguage);
  const quickStartHidden = useSettings((s) => s.quickStartHidden);
  const setQuickStartHidden = useSettings((s) => s.setQuickStartHidden);
  const quickStartLabelId = useId();
  const quickStartHintId = `${quickStartLabelId}-hint`;
  const theme = useSettings((s) => s.theme);
  const resolved = useSettings((s) => s.resolved);
  const setTheme = useSettings((s) => s.setTheme);

  return (
    <Section title={t("外观")}>
      <Row label={t("语言")}>
        <Select
          className="w-36 text-meta"
          aria-label={t("语言")}
          value={language}
          onValueChange={(value) => setLanguage(value as LocaleChoice)}
          options={[
            { value: "system", label: t("跟随系统") },
            { value: "zh", label: "简体中文" },
            { value: "en", label: "English" },
          ]}
        />
      </Row>
      <label className="flex items-center gap-4 border-b border-line py-3">
        <span className="min-w-0 flex-1">
          <span id={quickStartLabelId} className="block text-meta font-medium">
            {t("在首页显示未完成的快速开始清单")}
          </span>
          <span id={quickStartHintId} className="mt-0.5 block text-2xs leading-relaxed text-subtle">
            {t("全部完成后，清单会自动隐藏。")}
          </span>
        </span>
        <input
          type="checkbox"
          className="shrink-0"
          aria-labelledby={quickStartLabelId}
          aria-describedby={quickStartHintId}
          checked={!quickStartHidden}
          onChange={(event) => setQuickStartHidden(!event.currentTarget.checked)}
        />
      </label>
      <div className="border-b border-line py-3">
        <div className="text-meta font-medium">{t("界面大小")}</div>
        <p className="mt-1 text-2xs leading-relaxed text-muted">
          {t("调整文字与控件大小，不改变系统显示设置。")}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t("界面大小")} className="flex flex-wrap gap-2">
            {ZOOM_PERCENTS.map((value) => (
              <Button
                key={value}
                variant={zoomPercent === value ? "solid" : "outline"}
                size="sm"
                aria-pressed={zoomPercent === value}
                disabled={!zoomReady || zoomBusy}
                onClick={() => void changeZoom(value)}
              >
                {value}%
              </Button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!zoomReady || zoomBusy || zoomPercent === 100}
            onClick={() => void changeZoom(100)}
          >
            {t("恢复默认大小")}
          </Button>
        </div>
        <p className="mt-2 text-2xs text-muted">
          {t("快捷键：Ctrl / ⌘ + 加减号调整，Ctrl / ⌘ + 0 恢复 100%。")}
        </p>
        {zoomError && (
          <p role="alert" className="mt-2 text-meta text-crit">
            {t("界面大小设置失败：{0}", zoomError)}
          </p>
        )}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {THEMES.map((option) => {
          const on = theme === option.id;
          const Icon = option.icon;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              className={cn("theme-option", on && "theme-option-on")}
              onClick={() => setTheme(option.id)}
            >
              <Icon className="size-5" strokeWidth={1.9} />
              <span className="text-meta font-medium">{t(option.label)}</span>
              {on && <Check className="absolute right-2.5 top-2.5 size-3.5" strokeWidth={2.6} />}
            </button>
          );
        })}
      </div>
      {theme === "system" && (
        <p className="mt-3 text-2xs text-subtle">
          {t(
            "当前系统为{0}，主题会跟着系统一起切换。",
            resolved === "dark" ? t("深色") : t("浅色"),
          )}
        </p>
      )}
      <DesktopSettings />
    </Section>
  );
}

export function TerminalSettings() {
  const appearance = useSettings((s) => s.terminalAppearance);
  const setAppearance = useSettings((s) => s.setTerminalAppearance);
  const hasSession = useAppStore((s) => Boolean(s.sshServerId));
  return (
    <Section title={t("终端")} hint={t("统一调整所有终端会话的阅读外观，修改后即时生效。")}>
      <Row label={t("终端配色")} hint={t("默认与软件主题保持一致，也可单独选择柔和配色。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("终端配色")}
          value={appearance.theme}
          onValueChange={(value) => setAppearance({ theme: value as typeof appearance.theme })}
          options={Object.entries(TERMINAL_THEMES).map(([value, label]) => ({
            value,
            label: t(label),
          }))}
        />
      </Row>
      <Row label={t("终端字体")} hint={t("未安装所选字体时，自动使用系统等宽字体。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("终端字体")}
          value={appearance.font}
          onValueChange={(value) => setAppearance({ font: value as typeof appearance.font })}
          options={Object.entries(TERMINAL_FONTS).map(([value, font]) => ({
            value,
            label: font.label,
          }))}
        />
      </Row>
      <Row label={t("终端字号")} hint={t("只调整命令和输出文字，不影响其他界面。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("终端字号")}
          value={String(appearance.fontSize)}
          onValueChange={(value) => setAppearance({ fontSize: Number(value) })}
          options={Array.from({ length: 12 }, (_, index) => ({
            value: String(index + 11),
            label: `${index + 11} px`,
          }))}
        />
      </Row>
      <Row label={t("光标样式")} hint={t("终端失去焦点时光标会变暗，便于确认输入位置。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("光标样式")}
          value={appearance.cursorStyle}
          onValueChange={(value) =>
            setAppearance({ cursorStyle: value as typeof appearance.cursorStyle })
          }
          options={Object.entries(TERMINAL_CURSORS).map(([value, label]) => ({
            value,
            label: t(label),
          }))}
        />
      </Row>
      <Row label={t("光标闪烁")} hint={t("关闭后光标保持常亮，减少闪烁干扰。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("光标闪烁")}
          value={appearance.cursorBlink ? "on" : "off"}
          onValueChange={(value) => setAppearance({ cursorBlink: value === "on" })}
          options={[
            { value: "off", label: t("常亮") },
            { value: "on", label: t("闪烁") },
          ]}
        />
      </Row>
      <Row label={t("输出跟随")} hint={t("上翻历史或选择文字时暂停跟随，随时可回到最新输出。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("输出跟随")}
          value={appearance.autoFollow ? "on" : "off"}
          onValueChange={(value) => setAppearance({ autoFollow: value === "on" })}
          options={[
            { value: "on", label: t("自动跟随") },
            { value: "off", label: t("锁定滚动") },
          ]}
        />
      </Row>
      <Row
        label={t("历史输出行数")}
        hint={t("达到上限后仅移除最旧的输出，避免长时间运行占用过多内存。")}
      >
        <Select
          className="w-40 text-meta"
          aria-label={t("历史输出行数")}
          value={String(appearance.scrollback)}
          onValueChange={(value) => setAppearance({ scrollback: Number(value) })}
          options={[1000, 5000, 10000, 20000].map((value) => ({
            value: String(value),
            label: t("{0} 行", value),
          }))}
        />
      </Row>
      <p className="mt-4 text-2xs leading-relaxed text-muted">
        {t(
          "离开终端或关闭窗口到托盘会保留会话，并通过 SSH 心跳保活。显式断开、锁定密钥库或完全退出程序时结束连接。",
        )}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const store = useAppStore.getState();
            store.setSettingsOpen(false);
            store.openSsh(store.sshServerId || "__terminal_preview__");
          }}
        >
          {t(hasSession ? "返回终端" : "查看终端效果")}
        </Button>
        <span className="text-2xs text-muted">
          {t("仅在本机保存，不影响服务器或远程编辑器的配置。")}
        </span>
      </div>
    </Section>
  );
}

export function Monitoring() {
  const minutes = useSettings((s) => s.serverMonitorMinutes);
  const ready = useSettings((s) => s.monitorReady);
  const setMinutes = useSettings((s) => s.setServerMonitorMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (value: string) => {
    setBusy(true);
    setError("");
    try {
      await setMinutes(Number(value));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={t("监控采集")} hint={t("按需要选择采集频率，最近的结果会在所选周期内复用。")}>
      <Field label={t("服务器自动采集")}>
        <Select
          aria-label={t("服务器自动采集")}
          value={String(minutes)}
          disabled={!ready || busy}
          onValueChange={(value) => void save(value)}
          options={[
            { value: "0", label: t("仅手动刷新") },
            ...[1, 5, 15, 30, 60].map((n) => ({ value: String(n), label: t("每 {0} 分钟", n) })),
          ]}
        />
      </Field>
      <p className="mt-3 text-meta leading-relaxed text-muted">
        {t(
          "自动采集仅在窗口可见且密钥库已解锁时进行。手动刷新按钮始终可用；本机 AI 用量监控独立运行，不受此设置影响。",
        )}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-meta text-crit">
          {error}
        </p>
      )}
    </Section>
  );
}

export function VaultSection() {
  const vault = vaultApi();
  const exists = useVault((s) => s.exists);
  const unlocked = useVault((s) => s.unlocked);
  const lock = useVault((s) => s.lock);
  const refresh = useVault((s) => s.refresh);
  const requireVault = useVault((s) => s.require);

  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!vault) {
    return (
      <Section title={t("密钥库")} hint={t("浏览器预览没有密钥库；桌面版才会加密保存凭据。")}>
        <p className="text-meta text-muted">—</p>
      </Section>
    );
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPw !== confirmPw) {
      setError(t("两次输入的新主密码不一致"));
      return;
    }
    setBusy(true);
    try {
      const res = await vault!.changePassword(oldPw, newPw);
      await refresh();
      setOldPw("");
      setNewPw("");
      setConfirmPw("");
      toast(t("主密码已更新，{0} 条凭据已重新加密", res.count));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Section title={t("密钥库")} hint={t("SSH 凭据、各服务账号密码与密钥完整值都存在这里。")}>
        <Row label={t("状态")} hint={exists ? undefined : t("第一次保存凭据时会让你设置主密码。")}>
          <span className={cn("chip", unlocked ? "chip-ok" : "chip-mute")}>
            {exists ? (unlocked ? t("已解锁") : t("已锁定")) : t("尚未创建")}
          </span>
        </Row>
        <Row label={t("锁定")} hint={t("锁定后内存中的密钥立即丢弃，再次读取需要重新输入主密码。")}>
          {unlocked ? (
            <Button variant="outline" size="sm" onClick={() => void lock()}>
              <Lock className="size-3.5" />

              {t("立即锁定")}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={!exists}
              onClick={() => void requireVault(t("解锁后可以修改主密码或读取已保存的凭据。"))}
            >
              {t("解锁")}
            </Button>
          )}
        </Row>
      </Section>

      {exists && (
        <Section
          title={t("修改主密码")}
          hint={t("换密码会用新密钥把每一条凭据重新加密一遍，全部成功后才落盘。")}
        >
          <form onSubmit={changePassword} className="space-y-3">
            <Field label={t("当前主密码")}>
              <Input
                type="password"
                value={oldPw}
                autoComplete="current-password"
                onChange={(e) => setOldPw(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("新主密码")}>
                <Input
                  type="password"
                  value={newPw}
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={256}
                  onChange={(e) => setNewPw(e.target.value)}
                />
              </Field>
              <Field label={t("再输一次")}>
                <Input
                  type="password"
                  value={confirmPw}
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={256}
                  onChange={(e) => setConfirmPw(e.target.value)}
                />
              </Field>
            </div>
            {error && <p className="text-meta text-crit">{error}</p>}
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={busy || oldPw.length < 6 || newPw.length < 10}>
                {busy && <Loader2 className="size-3.5 animate-spin" />}

                {t("更新主密码")}
              </Button>
              <span className="text-2xs text-subtle">
                {t("忘记主密码无法找回，凭据需要重新录入。")}
              </span>
            </div>
          </form>
        </Section>
      )}
    </>
  );
}

export function DataSection() {
  const bridge = desktop();
  const resetDemo = useAppStore((s) => s.resetDemo);
  const importSnapshot = useAppStore((s) => s.importSnapshot);
  const log = useAppStore((s) => s.log);
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void hostBridge()
      ?.info()
      .then(setInfo)
      .catch(() => {});
  }, []);

  return (
    <Section title={t("数据")} hint={t("资产记录是明文 JSON，凭据在同目录下单独加密保存。")}>
      <Row label={t("导出提醒日历")}>
        <CalendarExport />
      </Row>
      {info && (
        <Row
          label={t(info.web ? "服务器资料目录" : "数据目录")}
          hint={
            info.web
              ? t("{0}（Docker 部署时是挂载的 ./helself-data）", info.userData)
              : info.userData
          }
        >
          {bridge && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                bridge
                  ?.openDataDir()
                  .catch((err) => toast(err instanceof Error ? err.message : t("无法打开目录")))
              }
            >
              <FolderOpen className="size-3.5" />

              {t("打开")}
            </Button>
          )}
        </Row>
      )}
      <Row
        label={t("导出 JSON")}
        hint={t("只导出资产记录；账号密码与 SSH 凭据不会跟着出去。完整迁移请使用下方的加密备份。")}
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const s = useAppStore.getState();
            downloadJson("helself-assets.json", snapshotOf(s));
            log(t("已导出资产快照"));
          }}
        >
          {t("导出")}
        </Button>
      </Row>
      <Row label={t("导入 JSON")} hint={t("会覆盖当前的全部资产记录。")}>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const input = document.createElement("input");
            input.type = "file";
            input.accept = "application/json";
            input.onchange = async () => {
              const file = input.files?.[0];
              if (!file) return;
              try {
                importSnapshot(JSON.parse(await file.text()));
                log(t("已导入资产快照"));
                toast(t("已导入"));
              } catch {
                toast(t("文件不是有效的资产快照"));
              }
            };
            input.click();
          }}
        >
          {t("导入")}
        </Button>
      </Row>
      <Row label={t("清空全部数据")} hint={t("只清资产记录，密钥库中的凭据不受影响。")}>
        <Button variant="danger" size="sm" onClick={() => resetDemo()}>
          {t("清空")}
        </Button>
      </Row>
    </Section>
  );
}

export function About() {
  const bridge = desktop();
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void hostBridge()
      ?.info()
      .then(setInfo)
      .catch(() => {});
  }, []);

  return (
    <Section title={t("关于")} hint={t("Helself —— 个人数字资产指挥台。")}>
      <Row label={t("当前版本")}>
        <span className="font-mono text-meta tabular-nums">{info?.version ?? "—"}</span>
      </Row>
      <Row label={t("运行模式")}>
        <span className="text-meta">
          {!info
            ? "—"
            : info.web
              ? t("自托管网页版")
              : info.portable
                ? t("便携版")
                : info.packaged
                  ? t("安装版")
                  : t("开发版")}
        </span>
      </Row>
      <AppUpdatePanel />
      <Row
        label={t("资料目录")}
        hint={info?.portable ? t("便携版资料随程序目录一起移动。") : undefined}
      >
        <div className="flex max-w-72 min-w-0 items-center gap-2">
          <span className="truncate font-mono text-2xs text-muted" title={info?.userData}>
            {info?.userData ?? "—"}
          </span>
          {bridge && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("打开资料目录")}
              onClick={() => void bridge.openDataDir()}
            >
              <FolderOpen className="size-3.5" />
            </Button>
          )}
        </div>
      </Row>
      <Row label={t("运行环境")}>
        <span className="font-mono text-2xs text-muted">
          {!info
            ? "—"
            : info.web
              ? `Node ${info.node} · ${info.platform} ${info.arch}`
              : `Electron ${info.electron} · Node ${info.node} · ${info.arch}`}
        </span>
      </Row>
      <Row label={t("项目主页")}>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void openExternal("https://github.com/addxiaoyi/HEL-SEIF")}
        >
          <ExternalLink className="size-3.5" />
          GitHub
        </Button>
      </Row>
    </Section>
  );
}

export function Changelog() {
  return (
    <Section title={t("更新日志")}>
      <ol className="space-y-6">
        {RELEASES.map((release) => (
          <li key={release.version}>
            <div className="flex items-baseline gap-2">
              <h4 className="font-mono text-body font-semibold tabular-nums">{release.version}</h4>
              <span className="text-2xs tabular-nums text-subtle">{release.date}</span>
              <span className="text-meta text-muted">{release.title}</span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {release.changes.map((change) => (
                <li key={change} className="flex gap-2 text-meta leading-relaxed text-muted">
                  <ScrollText className="mt-0.5 size-3.5 shrink-0 text-subtle" strokeWidth={1.9} />
                  <span>{change}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </Section>
  );
}
