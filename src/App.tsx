import { useCallback, useEffect, useState, type ComponentType } from "react";
import {
  FlaskConical,
  Gauge,
  Home,
  Network,
  Power,
  RefreshCw,
  Rss,
  ScrollText,
  Settings,
  Terminal,
  Waypoints,
} from "lucide-react";
import { HomeView } from "./views/home";
import { ProfilesView } from "./views/profiles";
import { ProfileSwitcher } from "./components/profile-switcher";
import {
  fetchStatus,
  loadProfile,
  PROFILE_ACTIVATED,
  PROFILE_LIST_CHANGED,
  setCoreRunning,
  setMode,
  setSystemProxy,
} from "./lib/mock";
import { toast } from "./lib/toast";
import { ProxiesView } from "./views/proxies";
import { ConnectionsView } from "./views/connections";
import { RulesView } from "./views/rules";
import { LogsView } from "./views/logs";
import { TestView } from "./views/test";
import { SettingsView } from "./views/settings";
import type { AppSettings, ClashStatus } from "./types";

const nav = [
  { id: "home", label: "首页", icon: Home, view: HomeView },
  { id: "profiles", label: "订阅", icon: Rss, view: ProfilesView },
  { id: "proxies", label: "代理", icon: Gauge, view: ProxiesView },
  { id: "connections", label: "连接", icon: Network, view: ConnectionsView },
  { id: "rules", label: "规则", icon: Waypoints, view: RulesView },
  { id: "logs", label: "日志", icon: Terminal, view: LogsView },
  { id: "test", label: "测试", icon: FlaskConical, view: TestView },
  { id: "settings", label: "设置", icon: Settings, view: null },
] as const;

const MODE_LABELS: Record<ClashStatus["mode"], string> = {
  rule: "规则",
  global: "全局",
  direct: "直连",
};

type NavId = (typeof nav)[number]["id"];
type RuntimeAction = "mode" | "core" | "proxy" | null;

export function App() {
  const [page, setPage] = useState<NavId>("home");
  const [settings, setSettings] = useState<AppSettings>({
    theme: "dark",
    glassStrength: 22,
    specOpacity: 45,
    liquidSpeed: 26,
    refraction: true,
    stress: false,
    language: "zh",
  });
  const [status, setStatus] = useState<ClashStatus | null>(null);
  const [pendingAction, setPendingAction] = useState<RuntimeAction>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const applySettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const root = document.documentElement;
      root.classList.toggle("dark", settings.theme !== "light");
      root.dataset.theme = settings.theme;
      root.style.setProperty("--blur-radius", `${settings.glassStrength}px`);
      root.style.setProperty("--spec-opacity", String(settings.specOpacity / 100));
      root.style.setProperty("--liquid-speed", `${settings.liquidSpeed}s`);
    });
    return () => cancelAnimationFrame(frame);
  }, [
    settings.theme,
    settings.glassStrength,
    settings.specOpacity,
    settings.liquidSpeed,
  ]);

  useEffect(() => {
    loadProfile.targetConnections = settings.stress ? 2000 : 9;
  }, [settings.stress]);

  useEffect(() => {
    const syncVisibility = () => {
      document.documentElement.classList.toggle("app-hidden", document.hidden);
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  const refreshStatus = useCallback(async (remountView = false) => {
    setRefreshing(true);
    try {
      setStatus(await fetchStatus());
      if (remountView) setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "读取运行状态失败", "warn");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    const sync = () => void refreshStatus();
    window.addEventListener(PROFILE_ACTIVATED, sync);
    window.addEventListener(PROFILE_LIST_CHANGED, sync);
    return () => {
      window.removeEventListener(PROFILE_ACTIVATED, sync);
      window.removeEventListener(PROFILE_LIST_CHANGED, sync);
    };
  }, [refreshStatus]);

  const busy = pendingAction !== null;

  const changeMode = async (mode: ClashStatus["mode"]) => {
    if (!status?.running || busy || mode === status.mode) return;
    setPendingAction("mode");
    try {
      setStatus(await setMode(mode));
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "切换模式失败", "warn");
    } finally {
      setPendingAction(null);
    }
  };

  const toggleCore = async () => {
    if (!status || busy) return;
    setPendingAction("core");
    try {
      setStatus(await setCoreRunning(!status.running));
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "内核操作失败", "warn");
    } finally {
      setPendingAction(null);
    }
  };

  const changeSystemProxy = async (enabled: boolean) => {
    if (!status?.running || busy) return;
    setPendingAction("proxy");
    try {
      setStatus(await setSystemProxy(enabled));
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "系统代理操作失败", "warn");
    } finally {
      setPendingAction(null);
    }
  };

  const ActiveView = nav.find((item) => item.id === page)!.view! as ComponentType<{
    running?: boolean;
  }>;
  const paneClass = `glass glass-app-pane ${settings.refraction ? "glass-refract" : ""}`;
  const mode = status?.mode ?? "rule";

  return (
    <div className="h-full flex p-3 gap-3">
      <svg className="absolute w-0 h-0" aria-hidden="true">
        <filter id="liquid-refraction" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.006 0.011"
            numOctaves="2"
            seed="11"
            result="noise"
          />
          <feGaussianBlur in="noise" stdDeviation="5" result="soft" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="soft"
            scale="42"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </svg>

      <aside className={`app-sidebar z-40 ${paneClass} w-56 shrink-0 flex flex-col p-4`}>
        <div className="flex items-center gap-3 px-2 py-3">
          <div className="h-10 w-10 shrink-0 rounded-2xl glass glass-active flex items-center justify-center">
            <ScrollText size={18} />
          </div>
          <div className="app-brand-text">
            <div className="font-semibold leading-tight">Clash-Neo</div>
            <div className="text-[11px] opacity-50 tracking-widest">LIQUID GLASS</div>
          </div>
        </div>

        <ProfileSwitcher />

        <nav className="mt-4 space-y-1.5">
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setPage(id)}
              aria-label={label}
              aria-current={page === id ? "page" : undefined}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all duration-300 ${
                page === id
                  ? "glass-active font-semibold shadow-[0_4px_16px_rgba(59,130,246,0.2)]"
                  : "opacity-70 hover:opacity-100 hover:bg-white/25 dark:hover:bg-white/5"
              }`}
            >
              <Icon size={17} className="shrink-0" />
              <span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>

        <div className="app-sidebar-footer mt-auto">
          <div className="glass glass-soft rounded-2xl p-3 text-[11px] opacity-60 leading-relaxed">
            界面灵感来自 clash-verge-rev (GPL-3.0)，材质参考 Apple Liquid Glass。
            <br />
            演示项目 · 本地模拟数据
          </div>
        </div>
      </aside>

      <main className={`app-main ${paneClass} flex-1 min-w-0 flex flex-col overflow-hidden p-5`}>
        <div className="mb-4 shrink-0 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="text-lg font-semibold">
              {nav.find((item) => item.id === page)!.label}
            </h1>
            <div className="flex min-w-0 items-center gap-1.5 text-xs opacity-60">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  status?.running ? "bg-emerald-500 pulse-dot" : "bg-slate-400"
                }`}
              />
              <span className="truncate">
                {status
                  ? `mihomo · ${MODE_LABELS[mode]} · ${
                      status.systemProxy ? "系统代理已接管" : "系统代理未接管"
                    }`
                  : "正在读取运行状态"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="glass-soft inline-flex rounded-xl p-1"
              role="group"
              aria-label="出站模式"
            >
              {(Object.keys(MODE_LABELS) as ClashStatus["mode"][]).map((item) => (
                <button
                  key={item}
                  onClick={() => void changeMode(item)}
                  disabled={!status?.running || busy}
                  aria-pressed={mode === item}
                  className={`rounded-lg px-2.5 py-1.5 text-xs transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
                    mode === item ? "glass-active font-semibold" : "opacity-60 hover:opacity-100"
                  }`}
                >
                  {MODE_LABELS[item]}
                </button>
              ))}
            </div>

            <button
              onClick={() => void toggleCore()}
              disabled={!status || busy}
              className="glass-soft glass-interactive flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Power size={14} />
              {status?.running ? "停止内核" : "启动内核"}
            </button>

            <button
              onClick={() => void refreshStatus(true)}
              disabled={refreshing || busy}
              aria-label="刷新当前页面与运行状态"
              title="刷新当前页面与运行状态"
              className="glass-soft glass-interactive flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
              <span className="hidden sm:inline">刷新</span>
            </button>
          </div>
        </div>

        <div
          className={`min-h-0 flex-1 ${
            page === "logs" || page === "connections"
              ? "flex flex-col"
              : "overflow-y-auto"
          }`}
        >
          {page === "settings" ? (
            <SettingsView
              key={refreshKey}
              settings={settings}
              onChange={applySettings}
              status={status}
              onSystemProxyChange={changeSystemProxy}
              systemProxyPending={pendingAction === "proxy"}
            />
          ) : page === "home" ? (
            <HomeView key={refreshKey} status={status} />
          ) : (
            <ActiveView key={refreshKey} running={status?.running ?? false} />
          )}
        </div>
      </main>
    </div>
  );
}
