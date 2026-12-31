import { desktop } from "./desktop";
import {
  readMonitorMinutes,
  validateMonitorMinutes,
} from "../../electron/services/server-monitor.mjs";
import {
  readZoomPercent,
  validateZoomPercent,
  zoomCommandForKey,
  stepZoomPercent,
  type ZoomPercent,
} from "../../electron/services/display.mjs";
export { ZOOM_PERCENTS, type ZoomPercent } from "../../electron/services/display.mjs";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { ViewId } from "./types";
import { resolveLocale, setLocale, type LocaleChoice } from "./i18n";
import { randomId } from "./random-id";
import {
  normalizeTerminalAppearance,
  legacyTerminalAppearance,
  migrateTerminalAppearance,
} from "./terminal-appearance.mjs";
type TerminalAppearance = ReturnType<typeof normalizeTerminalAppearance>;

export interface SavedAssetView {
  id: string;
  name: string;
  view: ViewId;
  filter: "all" | "attention";
  query: string;
  tags: string[];
  serviceTypeId: string;
  serviceSort: SavedServiceSort;
}

export type SavedServiceSort = "default" | "name" | "expiry";
export const ASSET_FILTER_NAME_MAX = 40;

const ASSET_VIEW_IDS = new Set<ViewId>([
  "servers",
  "services",
  "domains",
  "ai",
  "certs",
  "tags",
  "vault",
  "mail",
]);

function normalizeSavedAssetViews(value: unknown): SavedAssetView[] {
  if (!Array.isArray(value)) return [];
  const saved: SavedAssetView[] = [];
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const candidate = row as Partial<SavedAssetView>;
    if (typeof candidate.name !== "string") continue;
    const view = candidate.view as ViewId;
    const filter = candidate.filter;
    const serviceSort = candidate.serviceSort;
    if (
      (typeof candidate.id !== "string" && typeof candidate.id !== "undefined") ||
      !ASSET_VIEW_IDS.has(view) ||
      (filter !== "all" && filter !== "attention") ||
      typeof candidate.query !== "string" ||
      !Array.isArray(candidate.tags) ||
      !candidate.tags.every((tag: unknown) => typeof tag === "string")
    )
      continue;
    const name = candidate.name.trim().slice(0, ASSET_FILTER_NAME_MAX);
    const key = view + "\0" + name.toLocaleLowerCase();
    if (!name || names.has(key)) continue;
    const id = candidate.id || randomId();
    if (ids.has(id)) continue;
    names.add(key);
    ids.add(id);
    saved.push({
      id,
      name,
      view,
      filter,
      query: candidate.query,
      tags: [...new Set(candidate.tags)],
      serviceTypeId: typeof candidate.serviceTypeId === "string" ? candidate.serviceTypeId : "all",
      serviceSort: serviceSort === "name" || serviceSort === "expiry" ? serviceSort : "default",
    });
  }
  return saved;
}

export type ThemeChoice = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

interface SettingsState {
  serviceTypeFilter: string;
  serviceSort: SavedServiceSort;
  setServiceTypeFilter: (value: string) => void;
  setServiceSort: (value: SavedServiceSort) => void;
  savedAssetViews: SavedAssetView[];
  saveAssetView: (value: Omit<SavedAssetView, "id">) => void;
  renameSavedAssetView: (id: string, value: string) => boolean;
  removeSavedAssetView: (id: string) => void;
  terminalAppearance: TerminalAppearance;
  setTerminalAppearance: (value: Partial<TerminalAppearance>) => void;
  serverMonitorMinutes: number;
  monitorReady: boolean;
  setServerMonitorMinutes: (minutes: number) => Promise<void>;
  sidebarCollapsed: boolean;
  /** 首页「快速开始」是否已被用户收起。 */
  quickStartHidden: boolean;
  setQuickStartHidden: (hidden: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  documentListCollapsed: boolean;
  setDocumentListCollapsed: (collapsed: boolean) => void;
  toolsExpanded: boolean;
  setToolsExpanded: (expanded: boolean) => void;
  zoomPercent: ZoomPercent;
  zoomReady: boolean;
  setZoomPercent: (value: ZoomPercent) => Promise<void>;
  /** 1 美元兑多少人民币；为空时续费视图按币种分开合计，不做换算。 */
  annualBudgets: Record<"CNY" | "USD", number | null>;
  usdToCny: number | null;
  setUsdToCny: (rate: number | null) => void;
  assetLayout: "cards" | "table" | "graph";
  setAssetLayout: (layout: "cards" | "table" | "graph") => void;
  language: LocaleChoice;
  setLanguage: (language: LocaleChoice) => void;
  theme: ThemeChoice;
  /** What `theme` currently resolves to — "system" follows the OS. */
  resolved: ResolvedTheme;
  setTheme: (theme: ThemeChoice) => void;
  setResolved: (resolved: ResolvedTheme) => void;
}

function readBudget(n: unknown) {
  return typeof n === "number" && n >= 0.01 && n <= 1e10 ? n : null;
}

function readRate(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1000
    ? value
    : null;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function initialTerminalAppearance(): TerminalAppearance {
  try {
    return legacyTerminalAppearance(
      typeof window === "undefined" ? undefined : window.localStorage,
    );
  } catch {
    return normalizeTerminalAppearance(null);
  }
}

export function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  return choice === "system" ? systemTheme() : choice;
}

/**
 * Machine-local preferences.
 *
 * Deliberately not in `assets.json`: the asset file is the thing you export,
 * import on another machine and keep in sync, and a theme choice has no
 * business travelling with it.
 */
export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      serviceTypeFilter: "all",
      serviceSort: "default",
      setServiceTypeFilter: (serviceTypeFilter) => set({ serviceTypeFilter }),
      setServiceSort: (serviceSort) => set({ serviceSort }),
      savedAssetViews: [],
      saveAssetView: (value) =>
        set((state) => {
          const name = value.name.trim().slice(0, ASSET_FILTER_NAME_MAX);
          if (!name) return state;
          const key = name.toLocaleLowerCase();
          const existing = state.savedAssetViews.find(
            (saved) => saved.view === value.view && saved.name.toLocaleLowerCase() === key,
          );
          const saved = {
            ...value,
            id: existing?.id ?? randomId(),
            name,
            tags: [...new Set(value.tags)],
          };
          return {
            savedAssetViews: existing
              ? state.savedAssetViews.map((item) => (item.id === existing.id ? saved : item))
              : [...state.savedAssetViews, saved],
          };
        }),
      renameSavedAssetView: (id, value) => {
        const { savedAssetViews } = get();
        const preset = savedAssetViews.find((saved) => saved.id === id);
        const name = value.trim().slice(0, ASSET_FILTER_NAME_MAX);
        if (!preset || !name) return false;
        const key = name.toLocaleLowerCase();
        const taken = savedAssetViews.some(
          (saved) =>
            saved.id !== id && saved.view === preset.view && saved.name.toLocaleLowerCase() === key,
        );
        if (taken) return false;
        if (preset.name !== name) {
          set({
            savedAssetViews: savedAssetViews.map((saved) =>
              saved.id === id ? { ...saved, name } : saved,
            ),
          });
        }
        return true;
      },
      removeSavedAssetView: (id) =>
        set((state) => ({
          savedAssetViews: state.savedAssetViews.filter((saved) => saved.id !== id),
        })),
      terminalAppearance: initialTerminalAppearance(),
      setTerminalAppearance: (value) =>
        set((state) => ({
          terminalAppearance: normalizeTerminalAppearance({
            ...state.terminalAppearance,
            ...value,
          }),
        })),
      serverMonitorMinutes: 5,
      monitorReady: false,
      setServerMonitorMinutes: async (value) => {
        const minutes = validateMonitorMinutes(value);
        const bridge = desktop();
        if (bridge) await bridge.preferences.set({ serverMonitorMinutes: minutes });
        set({ serverMonitorMinutes: minutes });
      },
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      documentListCollapsed: false,
      setDocumentListCollapsed: (documentListCollapsed) => set({ documentListCollapsed }),
      toolsExpanded: false,
      setToolsExpanded: (toolsExpanded) => set({ toolsExpanded }),
      zoomPercent: 100,
      zoomReady: false,
      setZoomPercent: async (value) => {
        const zoomPercent = validateZoomPercent(value);
        const bridge = desktop();
        if (bridge) {
          const state = await bridge.display.set(zoomPercent);
          set({ zoomPercent: state.zoomPercent });
        } else {
          set({ zoomPercent });
        }
      },
      quickStartHidden: false,
      setQuickStartHidden: (quickStartHidden) => set({ quickStartHidden }),
      annualBudgets: { CNY: null, USD: null },
      usdToCny: null,
      setUsdToCny: (rate) => set({ usdToCny: readRate(rate) }),
      assetLayout: "cards",
      setAssetLayout: (assetLayout) => set({ assetLayout }),
      language: "system",
      setLanguage: (language) => {
        setLocale(resolveLocale(language));
        set({ language });
      },
      theme: "system",
      resolved: "light",
      setTheme: (theme) => set({ theme, resolved: resolveTheme(theme) }),
      setResolved: (resolved) => set({ resolved }),
    }),
    {
      name: "sinan-settings-v1",
      storage: createJSONStorage(() =>
        typeof window === "undefined"
          ? { getItem: () => null, setItem: () => {}, removeItem: () => {} }
          : window.localStorage,
      ),
      partialize: (s) =>
        ({
          serviceTypeFilter: s.serviceTypeFilter,
          serviceSort: s.serviceSort,
          theme: s.theme,
          savedAssetViews: s.savedAssetViews,
          terminalAppearance: s.terminalAppearance,
          serverMonitorMinutes: s.serverMonitorMinutes,
          language: s.language,
          assetLayout: s.assetLayout,
          annualBudgets: s.annualBudgets,
          usdToCny: s.usdToCny,
          zoomPercent: s.zoomPercent,
          toolsExpanded: s.toolsExpanded,
          sidebarCollapsed: s.sidebarCollapsed,
          quickStartHidden: s.quickStartHidden,
          documentListCollapsed: s.documentListCollapsed,
        }) as SettingsState,
      merge: (persisted, current) => {
        const saved = persisted as Partial<SettingsState> | undefined;
        return {
          ...current,
          ...saved,
          serviceTypeFilter:
            typeof saved?.serviceTypeFilter === "string" ? saved.serviceTypeFilter : "all",
          serviceSort:
            saved?.serviceSort === "name" || saved?.serviceSort === "expiry"
              ? saved.serviceSort
              : "default",
          savedAssetViews: normalizeSavedAssetViews(saved?.savedAssetViews),
          terminalAppearance: saved?.terminalAppearance
            ? migrateTerminalAppearance(saved.terminalAppearance)
            : initialTerminalAppearance(),
          zoomPercent: readZoomPercent(saved?.zoomPercent),
          zoomReady: false,
          monitorReady: false,
          serverMonitorMinutes: readMonitorMinutes(saved?.serverMonitorMinutes),
          toolsExpanded: saved?.toolsExpanded === true,
          sidebarCollapsed: saved?.sidebarCollapsed === true,
          quickStartHidden: saved?.quickStartHidden === true,
          documentListCollapsed: saved?.documentListCollapsed === true,
          annualBudgets: {
            CNY: readBudget(saved?.annualBudgets?.CNY),
            USD: readBudget(saved?.annualBudgets?.USD),
          },
          usdToCny: readRate(saved?.usdToCny),
        };
      },
      onRehydrateStorage: () => (state) => {
        state?.setResolved(resolveTheme(state.theme));
      },
    },
  ),
);

/** 读取桌面偏好之前不采集，避免手动模式在启动时漏发一轮请求。 */
export function startMonitorSync(onError: (message: string) => void): () => void {
  const bridge = desktop();
  let disposed = false;
  if (!bridge) {
    useSettings.setState({ monitorReady: true });
    return () => {};
  }
  void bridge.preferences
    .get()
    .then((preferences) => {
      if (!disposed)
        useSettings.setState({
          serverMonitorMinutes: readMonitorMinutes(preferences.serverMonitorMinutes),
          monitorReady: true,
        });
    })
    .catch((error: unknown) => {
      if (!disposed) onError(error instanceof Error ? error.message : String(error));
    });
  return () => {
    disposed = true;
  };
}

/**
 * Keep `<html data-theme>` in step with the choice and, for "system", with the
 * OS switching underneath us.
 *
 * The attribute is always a concrete "light"/"dark" so the stylesheet needs one
 * override block rather than one per source of truth.
 */
export function startThemeSync(): () => void {
  if (typeof window === "undefined") return () => {};

  const apply = () => {
    const resolved = resolveTheme(useSettings.getState().theme);
    document.documentElement.dataset.theme = resolved;
    // Native form controls, scrollbars and the window background follow this.
    document.documentElement.style.colorScheme = resolved;
    if (useSettings.getState().resolved !== resolved) {
      useSettings.getState().setResolved(resolved);
    }
  };

  apply();
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", apply);
  const unsubscribe = useSettings.subscribe(apply);

  return () => {
    media.removeEventListener("change", apply);
    unsubscribe();
  };
}

export function startLocaleSync(): () => void {
  const apply = () => {
    setLocale(resolveLocale(useSettings.getState().language));
    document.documentElement.lang =
      resolveLocale(useSettings.getState().language) === "zh" ? "zh-CN" : "en";
  };
  apply();
  const unsubscribe = useSettings.subscribe(apply);
  window.addEventListener("languagechange", apply);
  return () => {
    unsubscribe();
    window.removeEventListener("languagechange", apply);
  };
}

/** 桌面以主进程偏好为准；网页预览采用布局缩放，避免 transform 栅格拉伸。 */
export function startDisplaySync(onError: (message: string) => void): () => void {
  const bridge = desktop();
  if (bridge) {
    let disposed = false;
    let changed = false;
    const off = bridge.display.onChanged((state) => {
      changed = true;
      useSettings.setState({ zoomPercent: readZoomPercent(state.zoomPercent), zoomReady: true });
    });
    const offError = bridge.display.onError((event) => onError(event.message));
    void bridge.display
      .get()
      .then((state) => {
        if (!disposed && !changed)
          useSettings.setState({
            zoomPercent: readZoomPercent(state.zoomPercent),
            zoomReady: true,
          });
      })
      .catch((error: unknown) => {
        if (!disposed) {
          useSettings.setState({ zoomReady: true });
          onError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      disposed = true;
      off();
      offError();
    };
  }
  const apply = () => {
    const factor = useSettings.getState().zoomPercent / 100;
    document.documentElement.style.zoom = String(factor);
    document.documentElement.style.setProperty("--app-zoom", String(factor));
    document.documentElement.style.setProperty("--app-viewport-height", `calc(100dvh / ${factor})`);
  };
  apply();
  useSettings.setState({ zoomReady: true });
  const off = useSettings.subscribe(apply);
  const onKey = (event: KeyboardEvent) => {
    const command = zoomCommandForKey({
      key: event.key,
      control: event.ctrlKey,
      meta: event.metaKey,
      alt: event.altKey,
    });
    if (!command) return;
    event.preventDefault();
    void useSettings
      .getState()
      .setZoomPercent(stepZoomPercent(useSettings.getState().zoomPercent, command));
  };
  window.addEventListener("keydown", onKey);
  return () => {
    off();
    window.removeEventListener("keydown", onKey);
    document.documentElement.style.removeProperty("zoom");
    document.documentElement.style.removeProperty("--app-zoom");
    document.documentElement.style.removeProperty("--app-viewport-height");
  };
}
