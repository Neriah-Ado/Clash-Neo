import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ClipboardPaste,
  CloudDownload,
  RefreshCw,
  Rss,
  Trash2,
  Sparkles,
} from "lucide-react";
import { GlassCard, GlassToggle, SectionTitle } from "../components/glass";
import { ConfirmDialog } from "../components/confirm-dialog";
import type { Profile } from "../types";
import {
  activateProfile,
  fmtBytes,
  getActiveProfile,
  getProfiles,
  importProfile,
  LIMITS,
  refreshProfile,
  refreshTraffic,
  removeProfile,
  validateSubscriptionUrl,
  PROFILE_ACTIVATED,
  PROFILE_LIST_CHANGED,
} from "../lib/mock";
import { toast } from "../lib/toast";

function fmtDate(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function profileLabel(profile: Profile): string {
  if (profile.source === "url") {
    try {
      return new URL(profile.url ?? "").hostname || "订阅";
    } catch {
      return "订阅";
    }
  }
  return profile.name;
}

function trafficTone(remainingPct: number, expired: boolean) {
  if (expired || remainingPct <= 20) return "from-rose-400 to-rose-500";
  if (remainingPct <= 50) return "from-amber-400 to-orange-400";
  return "from-emerald-400 to-sky-400";
}

export function ProfilesView() {
  const [profiles, setProfiles] = useState<Profile[]>(() => [...getProfiles()]);
  const [url, setUrl] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Profile | null>(null);
  const busyRef = useRef(new Set<string>());
  const importTokenRef = useRef(0);

  useEffect(() => {
    const sync = () => setProfiles([...getProfiles()]);
    window.addEventListener(PROFILE_LIST_CHANGED, sync);
    window.addEventListener(PROFILE_ACTIVATED, sync);
    return () => {
      window.removeEventListener(PROFILE_LIST_CHANGED, sync);
      window.removeEventListener(PROFILE_ACTIVATED, sync);
    };
  }, []);

  const setKeyBusy = (key: string, value: boolean) => {
    if (value) busyRef.current.add(key);
    else busyRef.current.delete(key);
    setBusy(new Set(busyRef.current));
  };

  const run = async (key: string, fn: () => Promise<void> | void) => {
    if (busyRef.current.has(key)) return;
    setKeyBusy(key, true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setKeyBusy(key, false);
    }
  };

  const runImport = async (fn: () => Promise<void>) => {
    if (busyRef.current.has("import")) return;
    const token = ++importTokenRef.current;
    await run("import", async () => {
      await fn();
      if (token === importTokenRef.current) setProfiles([...getProfiles()]);
    });
  };

  const doImportUrl = () => {
    if (!url.trim() || busyRef.current.has("import")) return;
    void runImport(async () => {
      // Validate before starting the asynchronous import so no request is made
      // for malformed or disallowed subscription addresses.
      validateSubscriptionUrl(url, allowPrivate);
      const p = await importProfile(
        { kind: "url", url: url.trim() },
        { allowPrivate },
      );
      setUrl("");
      toast.push(`订阅「${profileLabel(p)}」导入成功，${p.nodeCount} 个节点`, "success");
    });
  };

  const doImportLinks = () =>
    void runImport(async () => {
      let text: string;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        throw new Error("无法读取剪贴板，请检查浏览器剪贴板权限后重试");
      }
      if (!text.trim()) throw new Error("剪贴板为空，请先复制分享链接");
      if (new TextEncoder().encode(text).byteLength > LIMITS.maxClipboardBytes) {
        throw new Error(`剪贴板内容超过 ${fmtBytes(LIMITS.maxClipboardBytes)} 限制`);
      }
      const p = await importProfile({ kind: "links", text });
      toast.push(`已解析 ${p.nodeCount} 条分享链接并导入`, "success");
    });

  const doImportDemo = () =>
    void runImport(async () => {
      if (getProfiles().length >= LIMITS.maxProfiles) {
        throw new Error(`最多保存 ${LIMITS.maxProfiles} 个订阅，请先删除不需要的配置`);
      }
      const p = await importProfile({ kind: "demo" });
      toast.push(`已导入「${p.name}」`, "success");
    });

  const confirmDelete = () => {
    const target = pendingDelete;
    if (!target) return;
    setPendingDelete(null);
    void run(`remove-${target.id}`, () => {
      if (!removeProfile(target.id)) throw new Error("订阅已被删除，请刷新列表");
      toast.push(`已删除「${profileLabel(target)}」`);
      setProfiles([...getProfiles()]);
    });
  };

  const importing = busy.has("import");

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 fade-rise">
      <GlassCard className="p-5 xl:col-span-1 h-fit">
        <SectionTitle title="导入订阅" />
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  doImportUrl();
                }
              }}
              disabled={importing}
              maxLength={LIMITS.maxUrlBytes}
              placeholder="粘贴订阅 URL"
              aria-label="订阅 URL"
              className="glass-soft w-full min-w-0 rounded-xl px-3 py-2 text-sm flex-1 bg-transparent outline-none placeholder:opacity-40 font-mono disabled:opacity-50"
            />
            <button
              onClick={doImportUrl}
              disabled={importing || !url.trim()}
              className="glass glass-interactive shrink-0 rounded-xl px-4 text-sm font-medium
                flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <CloudDownload size={15} />
              {importing ? "拉取中" : "导入"}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium">允许内网订阅</div>
              <div className="text-[11px] opacity-40">默认阻止本机、私网及链路本地地址</div>
            </div>
            <GlassToggle label="允许内网订阅" checked={allowPrivate} onChange={setAllowPrivate} />
          </div>

          {importing && (
            <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-sky-400 to-indigo-400 import-progress" />
            </div>
          )}

          <div className="flex items-center gap-2 text-xs opacity-40">
            <div className="h-px flex-1 bg-current" /> 或 <div className="h-px flex-1 bg-current" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={doImportLinks}
              disabled={importing}
              className="glass-soft glass-interactive rounded-xl px-3 py-2.5 text-xs
                flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <ClipboardPaste size={14} />
              剪贴板分享链接
            </button>
            <button
              onClick={doImportDemo}
              disabled={importing}
              className="glass-soft glass-interactive rounded-xl px-3 py-2.5 text-xs
                flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Sparkles size={14} />
              导入演示订阅
            </button>
          </div>

          <p className="text-[11px] opacity-40 leading-relaxed">
            支持机场订阅 URL（模拟拉取与解析），或直接粘贴 ss:// vmess://
            vless:// trojan:// hysteria2:// tuic:// 分享链接。
            最多保存 {LIMITS.maxProfiles} 个订阅，剪贴板上限 {fmtBytes(LIMITS.maxClipboardBytes)}。
          </p>

          {error && (
            <div role="alert" className="rounded-xl bg-rose-400/15 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>
      </GlassCard>

      <div className="xl:col-span-2 space-y-3 stagger">
        {profiles.length === 0 && (
          <GlassCard className="p-10 text-center">
            <Rss size={30} className="mx-auto opacity-40" />
            <p className="mt-3 text-sm opacity-60">暂无订阅，请导入 URL、分享链接或演示订阅。</p>
          </GlassCard>
        )}
        {profiles.map((p) => {
          const active = p.id === getActiveProfile()?.id;
          const used = p.upload + p.download;
          const remaining = p.total > 0 ? Math.max(0, p.total - used) : null;
          const remainingPct = remaining === null ? 100 : p.total > 0 ? (remaining / p.total) * 100 : 0;
          const expired = p.expire !== null && p.expire * 1000 <= Date.now();
          const refreshKey = `refresh-${p.id}`;
          const trafficKey = `traffic-${p.id}`;
          return (
            <GlassCard key={p.id} interactive className={`overflow-hidden p-4 ${active ? "ring-2 ring-sky-400/50" : ""}`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="glass-soft h-10 w-10 rounded-2xl flex items-center justify-center shrink-0">
                  <Rss size={17} className="opacity-70" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold truncate">{profileLabel(p)}</span>
                    {active && (
                      <span className="glass-active rounded-full px-2 py-0.5 text-[10px] font-medium shrink-0">
                        使用中
                      </span>
                    )}
                    <span className="glass-soft rounded-full px-2 py-0.5 text-[10px] opacity-60 shrink-0">
                      {p.source === "url" ? "URL" : p.source === "links" ? "分享链接" : "演示"}
                    </span>
                  </div>
                  <div className="text-[11px] opacity-50 mt-0.5 truncate">
                    {p.nodeCount} 节点 · 更新于 {fmtDate(p.updatedAt)}
                  </div>
                </div>
                <div className="flex w-full flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:shrink-0">
                  {!active && (
                    <button
                      onClick={() => {
                        if (!activateProfile(p.id)) {
                          setError("订阅已被删除，请刷新列表");
                          return;
                        }
                        toast.push(`已切换到「${profileLabel(p)}」，代理页节点已更新`, "success");
                      }}
                      disabled={busy.has(`remove-${p.id}`)}
                      className="glass glass-interactive rounded-xl px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                    >
                      启用
                    </button>
                  )}
                  <button
                    onClick={() => void run(refreshKey, async () => {
                      await refreshProfile(p.id);
                      setProfiles([...getProfiles()]);
                      toast.push(`「${profileLabel(p)}」已更新`, "success");
                    })}
                    disabled={busy.has(refreshKey) || busy.has(`remove-${p.id}`)}
                    className="glass-soft glass-interactive rounded-xl p-2 disabled:opacity-40"
                    title="更新订阅"
                    aria-label={`更新订阅 ${profileLabel(p)}`}
                  >
                    <RefreshCw size={14} className={busy.has(refreshKey) ? "animate-spin" : ""} />
                  </button>
                  <button
                    onClick={() => void run(trafficKey, async () => {
                      await refreshTraffic(p.id);
                      setProfiles([...getProfiles()]);
                      toast.push(`「${profileLabel(p)}」流量已更新`, "success");
                    })}
                    disabled={busy.has(trafficKey) || busy.has(`remove-${p.id}`)}
                    className="glass-soft glass-interactive rounded-xl p-2 disabled:opacity-40"
                    title="更新流量"
                    aria-label={`更新流量 ${profileLabel(p)}`}
                  >
                    <Activity size={14} className={busy.has(trafficKey) ? "animate-spin" : ""} />
                  </button>
                  <button
                    onClick={() => {
                      setError(null);
                      setPendingDelete(p);
                    }}
                    disabled={busy.has(`remove-${p.id}`) || busy.has(refreshKey) || busy.has(trafficKey)}
                    className="glass-soft glass-interactive rounded-xl p-2 text-rose-500 disabled:opacity-40"
                    title="删除"
                    aria-label={`删除订阅 ${profileLabel(p)}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-3" title={`剩余 ${remaining === null ? "不限" : `${remainingPct.toFixed(1)}%`}`}>
                <div className="flex-1 h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${trafficTone(remainingPct, expired)} transition-all duration-500`}
                    style={{ width: `${Math.max(0, Math.min(100, remainingPct))}%` }}
                  />
                </div>
                <span className="text-[11px] opacity-50 font-mono shrink-0">
                  剩余 {remaining === null ? "不限" : fmtBytes(remaining)}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-[11px]">
                <div className="flex justify-between gap-2"><span className="opacity-40">已用</span><span className="font-mono">{fmtBytes(used)}</span></div>
                <div className="flex justify-between gap-2"><span className="opacity-40">上传</span><span className="font-mono">{fmtBytes(p.upload)}</span></div>
                <div className="flex justify-between gap-2"><span className="opacity-40">下载</span><span className="font-mono">{fmtBytes(p.download)}</span></div>
                <div className="flex justify-between gap-2"><span className="opacity-40">总量</span><span className="font-mono">{p.total > 0 ? fmtBytes(p.total) : "不限"}</span></div>
                <div className="flex justify-between gap-2"><span className="opacity-40">到期时间</span><span className={`font-mono ${expired ? "text-rose-500" : ""}`}>{p.expire === null ? "长期有效" : fmtDate(p.expire * 1000)}</span></div>
                <div className="flex justify-between gap-2"><span className="opacity-40">流量更新</span><span className="font-mono">{fmtDate(p.trafficUpdatedAt)}</span></div>
              </div>
            </GlassCard>
          );
        })}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title="删除订阅"
          message={`确定删除「${profileLabel(pendingDelete)}」吗？此操作无法撤销。${pendingDelete.id === getActiveProfile()?.id ? "该订阅正在使用，删除后将自动切换到其他订阅；若没有其他订阅则停止使用订阅。" : ""}`}
          confirmLabel="确认删除"
          onCancel={() => setPendingDelete(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
}
