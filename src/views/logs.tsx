import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Clipboard, Copy, Download, Eraser, Pause, Play } from "lucide-react";
import { GlassCard } from "../components/glass";
import { VirtualList } from "../components/virtual-list";
import type { LogEntry } from "../types";
import { clearOperationLogs, fetchLogs, getOperationLogs } from "../lib/mock";
import { usePausableInterval } from "../lib/hooks";

const ROW_H = 26;
const BUFFER_LIMIT = 512;
const levels: Array<LogEntry["level"] | "all"> = ["all", "info", "warning", "error", "debug"];
const sources: Array<LogEntry["source"] | "all"> = ["all", "core", "operation"];
type Format = "json" | "text";

const levelTone: Record<LogEntry["level"], string> = {
  info: "text-sky-600 dark:text-sky-300",
  warning: "text-amber-600 dark:text-amber-300",
  error: "text-rose-600 dark:text-rose-300",
  debug: "text-emerald-600 dark:text-emerald-300",
};

function mergeLogs(...batches: LogEntry[][]): LogEntry[] {
  const byId = new Map<string, LogEntry>();
  for (const batch of batches) for (const entry of batch) byId.set(entry.id, entry);
  const sequence = (id: string) => {
    const n = Number(id.match(/(\d+)$/)?.[1]);
    return Number.isFinite(n) ? n : 0;
  };
  return [...byId.values()]
    .sort((a, b) => sequence(b.id) - sequence(a.id) || a.time.localeCompare(b.time))
    .slice(0, BUFFER_LIMIT);
}

/** Strip subscription/proxy URLs, embedded passwords/tokens and sensitive query values. */
export function sanitizeLog(payload: string): string {
  return payload
    .replace(/\b(?:https?|socks[45]?|ss|ssr|vmess|vless|trojan|hysteria2?|tuic):\/\/[^\s<>"'`]+/gi, "[已隐藏链接]")
    .replace(/\b(?:www\.)[^\s<>"'`]+/gi, "[已隐藏链接]")
    .replace(/\b([^\s:@/]+):([^\s@/]+)@(\[[0-9a-f:.]+\]|[a-z0-9.-]+)/gi, "[已隐藏凭据]@$3")
    .replace(/([?&](?:token|key|api_key|apikey|password|passwd|secret|auth|signature|credential|access_token)=)[^&\s]*/gi, "$1[已隐藏]");
}

const sourceLabel: Record<LogEntry["source"], string> = { core: "核心", operation: "操作" };

const LogRow = memo(function LogRow({ l }: { l: LogEntry }) {
  const payload = sanitizeLog(l.payload);
  return (
    <div className="h-full flex items-center gap-3 px-2 font-mono text-xs whitespace-nowrap" title={payload}>
      <span className="opacity-40 shrink-0">{l.time}</span>
      <span className={`shrink-0 uppercase w-12 ${levelTone[l.level]}`}>{l.level}</span>
      <span className={`shrink-0 w-8 text-[10px] ${l.source === "operation" ? "text-violet-500" : "opacity-35"}`}>{sourceLabel[l.source]}</span>
      <span className="opacity-80 truncate">{payload}</span>
    </div>
  );
});

export function LogsView({ running = true }: { running?: boolean }) {
  const [logs, setLogs] = useState<LogEntry[]>(() => mergeLogs(getOperationLogs()));
  const [level, setLevel] = useState<(typeof levels)[number]>("all");
  const [source, setSource] = useState<(typeof sources)[number]>("all");
  const [keyword, setKeyword] = useState("");
  const [paused, setPaused] = useState(false);
  const [format, setFormat] = useState<Format>("json");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const pausedRef = useRef(false);
  const epoch = useRef(0);

  usePausableInterval(async () => {
    const current = epoch.current;
    try {
      const fresh = await fetchLogs();
      if (current !== epoch.current || pausedRef.current) return;
      setLogs((prev) => mergeLogs(getOperationLogs(), fresh, prev));
      setError("");
    } catch (err) {
      if (current === epoch.current && !pausedRef.current) {
        setError(err instanceof Error ? `日志获取失败：${err.message}` : "日志获取失败，请重试");
      }
    }
  }, 2000, paused || !running);

  useEffect(() => {
    if (running) return;
    epoch.current += 1;
    setError("");
  }, [running]);

  const shown = useMemo(() => {
    const needle = keyword.trim().toLowerCase();
    return logs.filter((l) =>
      (level === "all" || l.level === level) &&
      (source === "all" || l.source === source) &&
      (!needle || l.payload.toLowerCase().includes(needle)),
    );
  }, [logs, level, source, keyword]);

  const clear = () => {
    epoch.current += 1;
    clearOperationLogs();
    setLogs([]);
    setError("");
    setNotice("日志已清空");
  };

  const togglePause = () => {
    pausedRef.current = !paused;
    setPaused(pausedRef.current);
    setError("");
    setNotice(pausedRef.current ? "已暂停更新，当前日志已冻结" : "已恢复日志更新");
  };

  const snapshot = () => shown.map((l) => ({
    time: l.time, level: l.level, source: l.source, payload: sanitizeLog(l.payload),
  }));
  const text = (entries: ReturnType<typeof snapshot>) => entries
    .map((l) => `${l.time} [${l.level}] [${sourceLabel[l.source]}] ${l.payload}`).join("\n");

  const copy = async () => {
    setError("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("当前环境不支持剪贴板，请使用导出");
      await navigator.clipboard.writeText(format === "json" ? JSON.stringify(snapshot(), null, 2) : text(snapshot()));
      setNotice(`已复制 ${shown.length} 条日志（已脱敏）`);
    } catch (err) {
      setError(`复制失败：${err instanceof Error ? err.message : "剪贴板不可用"}，请使用导出`);
    }
  };

  const exportLogs = () => {
    setError("");
    try {
      const entries = snapshot();
      const content = format === "json" ? JSON.stringify(entries, null, 2) : text(entries);
      const blob = new Blob([content], { type: format === "json" ? "application/json;charset=utf-8" : "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `clash-neo-logs-${new Date().toISOString().replace(/[:.]/g, "-")}.${format === "json" ? "json" : "txt"}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setNotice(`已导出 ${entries.length} 条日志（已脱敏）`);
    } catch (err) {
      setError(`导出失败：${err instanceof Error ? err.message : "无法写入文件"}`);
    }
  };

  return (
    <GlassCard className="p-5 fade-rise flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-[13px] font-semibold tracking-wide opacity-60 uppercase">实时日志 · {logs.length}/512</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            aria-label="日志关键词"
            placeholder="搜索关键词…"
            className="glass-soft rounded-xl px-3 py-1.5 text-xs w-full sm:w-40 bg-transparent outline-none placeholder:opacity-40"
          />
          <select aria-label="日志来源" value={source} onChange={(e) => setSource(e.target.value as typeof source)} className="glass-soft rounded-xl px-2 py-1.5 text-xs bg-transparent outline-none">
            {sources.map((s) => <option key={s} value={s}>{s === "all" ? "全部来源" : sourceLabel[s]}</option>)}
          </select>
          <button onClick={togglePause} className="glass-soft glass-interactive flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs" aria-pressed={paused}>
            {paused ? <Play size={13} /> : <Pause size={13} />}{paused ? "继续" : "暂停"}
          </button>
          <select aria-label="导出格式" value={format} onChange={(e) => setFormat(e.target.value as Format)} className="glass-soft rounded-xl px-2 py-1.5 text-xs bg-transparent outline-none">
            <option value="json">JSON</option>
            <option value="text">文本</option>
          </select>
          <button onClick={() => void copy()} className="glass-soft glass-interactive flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs"><Copy size={13} />复制</button>
          <button onClick={exportLogs} className="glass-soft glass-interactive flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs"><Download size={13} />导出</button>
          <button onClick={clear} className="glass-soft glass-interactive rounded-xl p-2" title="清空"><Eraser size={14} /></button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className="flex flex-wrap gap-1.5">
          {levels.map((lv) => (
            <button key={lv} onClick={() => setLevel(lv)} aria-pressed={level === lv} className={`px-3 py-1.5 rounded-xl text-xs transition-all ${level === lv ? "glass-active font-medium" : "glass-soft opacity-70"}`}>
              {lv === "all" ? "全部" : lv}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[11px] opacity-40">显示 {shown.length} 条 · 复制/导出当前筛选 · 自动隐藏链接与凭据</span>
      </div>
      {error && <p role="alert" className="mb-2 text-xs text-rose-500">{error}</p>}
      {notice && <p role="status" className="mb-2 text-xs opacity-60">{notice}</p>}
      {paused && <p className="mb-2 text-xs text-amber-500">已暂停（清空后保持为空，继续更新前不会自动回填）</p>}

      <div className="flex-1 min-h-0">
        <VirtualList items={shown} rowHeight={ROW_H} tail={!paused} className="h-full font-mono" keyOf={(l) => l.id} renderRow={(l) => <LogRow l={l} />} />
        {shown.length === 0 && <div className="flex flex-col items-center gap-2 py-12 opacity-35"><Clipboard size={24} /><span className="text-xs">{logs.length ? "没有符合筛选条件的日志" : "暂无日志"}</span></div>}
      </div>
    </GlassCard>
  );
}
