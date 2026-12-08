import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Pause, Play, RefreshCw, Search, Unplug, X } from "lucide-react";
import { GlassCard } from "../components/glass";
import { VirtualList } from "../components/virtual-list";
import type { Connection } from "../types";
import { closeConnections, fetchConnections, fmtBytes, fmtSpeed } from "../lib/mock";
import { usePausableInterval } from "../lib/hooks";

const ROW_H = 46;
const GRID = "grid-cols-[minmax(0,1fr)_80px_32px] max-[360px]:grid-cols-[minmax(0,1fr)_32px] md:grid-cols-[1fr_1.3fr_100px_60px_110px_110px_36px]";

type Rates = Map<string, { up: number; down: number }>;
type Snapshot = Map<string, { up: number; down: number; at: number }>;
type SortKey = "up" | "down";
type Network = "all" | Connection["network"];

const ConnRow = memo(function ConnRow({
  c,
  rates,
  closing,
  onClose,
}: {
  c: Connection;
  rates: { up: number; down: number };
  closing: boolean;
  onClose: (id: string) => void;
}) {
  return (
    <div className={`glass-soft h-full flex items-center gap-x-2 px-2 text-sm grid md:gap-x-3 md:px-3 ${GRID}`}>
      <span className="font-medium truncate" title={`${c.host}:${c.destinationPort}`}>
        {c.host}
      </span>
      <span className="hidden md:block truncate opacity-60 text-xs" title={`${c.rule} → ${c.chain}`}>
        {c.rule} <span className="opacity-50">→ {c.chain}</span>
      </span>
      <span className="hidden md:block truncate opacity-60 text-xs" title={c.process}>{c.process}</span>
      <span className="hidden md:block glass-soft rounded-full px-2 py-0.5 text-[10px] uppercase w-fit">
        {c.network}
      </span>
      <span
        className="hidden md:block font-mono text-xs text-sky-600 dark:text-sky-300 truncate"
        title={`累计 ${fmtBytes(c.up)} · 实时 ${fmtSpeed(rates.up)}`}
      >
        <ArrowUp size={11} className="inline mr-1" />
        {fmtSpeed(rates.up)}
      </span>
      <span
        className="hidden md:block font-mono text-xs text-indigo-600 dark:text-indigo-300 truncate"
        title={`累计 ${fmtBytes(c.down)} · 实时 ${fmtSpeed(rates.down)}`}
      >
        <ArrowDown size={11} className="inline mr-1" />
        {fmtSpeed(rates.down)}
      </span>
      <span className="font-mono text-[10px] leading-tight whitespace-nowrap md:hidden max-[360px]:hidden">
        <span className="block text-sky-600 dark:text-sky-300">↑ {fmtSpeed(rates.up)}</span>
        <span className="block text-indigo-600 dark:text-indigo-300">↓ {fmtSpeed(rates.down)}</span>
      </span>
      <button
        type="button"
        aria-label={`关闭 ${c.host}`}
        title="关闭连接"
        disabled={closing}
        onClick={() => onClose(c.id)}
        className="p-1.5 rounded-lg opacity-40 hover:opacity-100 hover:bg-rose-500/15
          hover:text-rose-500 disabled:cursor-wait disabled:opacity-20"
      >
        <X size={14} />
      </button>
    </div>
  );
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "操作失败，请重试";
}

export function ConnectionsView({ running = true }: { running?: boolean }) {
  const [conns, setConns] = useState<Connection[]>([]);
  const [rates, setRates] = useState<Rates>(() => new Map());
  const [query, setQuery] = useState("");
  const [network, setNetwork] = useState<Network>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [closingIds, setClosingIds] = useState<Set<string>>(() => new Set());
  const [closingAll, setClosingAll] = useState(false);

  const snapshot = useRef<Snapshot>(new Map());
  const requestSeq = useRef(0);
  const closeVersion = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestSeq.current += 1;
    };
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++requestSeq.current;
    const version = closeVersion.current;
    setLoadError("");
    try {
      const next = await fetchConnections();
      if (!mounted.current || seq !== requestSeq.current || version !== closeVersion.current) return;
      const at = performance.now();
      const previous = snapshot.current;
      const nextSnapshot: Snapshot = new Map();
      const nextRates: Rates = new Map();
      for (const c of next) {
        const old = previous.get(c.id);
        const elapsed = old ? (at - old.at) / 1000 : 0;
        nextRates.set(c.id, {
          up: old && c.up >= old.up && elapsed > 0 ? (c.up - old.up) / elapsed : 0,
          down: old && c.down >= old.down && elapsed > 0 ? (c.down - old.down) / elapsed : 0,
        });
        nextSnapshot.set(c.id, { up: c.up, down: c.down, at });
      }
      snapshot.current = nextSnapshot;
      setRates(nextRates);
      setConns(next);
    } catch (error) {
      if (mounted.current && seq === requestSeq.current && version === closeVersion.current) {
        setLoadError(errorMessage(error));
      }
    } finally {
      if (mounted.current && seq === requestSeq.current && version === closeVersion.current) {
        setLoading(false);
      }
    }
  }, []);

  usePausableInterval(() => refresh(), 1500, paused || !running);

  useEffect(() => {
    if (running) return;
    requestSeq.current += 1;
    snapshot.current.clear();
    setConns([]);
    setRates(new Map());
    setLoading(false);
    setLoadError("");
  }, [running]);

  const removeLocally = useCallback((ids: Set<string>) => {
    closeVersion.current += 1;
    snapshot.current.forEach((_value, id) => {
      if (ids.has(id)) snapshot.current.delete(id);
    });
    setConns((current) => current.filter((c) => !ids.has(c.id)));
    setRates((current) => {
      const next = new Map(current);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  const close = useCallback(async (ids: string[], closeAll = false) => {
    const target = new Set(ids);
    if (!target.size) return;
    const action = closeAll ? "全部连接" : `${target.size} 条连接`;
    if (!window.confirm(`确定关闭${action}吗？`)) return;
    setActionError("");
    if (closeAll) setClosingAll(true);
    else setClosingIds((current) => new Set([...current, ...target]));
    try {
      await closeConnections([...target]);
      removeLocally(target);
    } catch (error) {
      if (mounted.current) setActionError(`关闭失败：${errorMessage(error)}`);
    } finally {
      if (!mounted.current) return;
      if (closeAll) setClosingAll(false);
      else setClosingIds((current) => {
        const next = new Set(current);
        target.forEach((id) => next.delete(id));
        return next;
      });
    }
  }, [removeLocally]);

  const onClose = useCallback((id: string) => {
    void close([id]);
  }, [close]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const result = conns.filter((c) =>
      (network === "all" || c.network === network) &&
      (!q || [c.host, c.rule, c.chain, c.process].some((value) => value.toLowerCase().includes(q))),
    );
    if (sort) {
      const { key, desc } = sort;
      result.sort((a, b) => {
        const speed = rates.get(a.id)?.[key] ?? 0;
        const other = rates.get(b.id)?.[key] ?? 0;
        return (speed - other || a[key] - b[key]) * (desc ? -1 : 1);
      });
    }
    return result;
  }, [conns, network, query, rates, sort]);

  const toggleSort = (key: SortKey) => {
    setSort((current) => current?.key === key
      ? { key, desc: !current.desc }
      : { key, desc: true });
  };

  const sortIcon = (key: SortKey) => sort?.key === key
    ? <span aria-hidden="true">{sort.desc ? "↓" : "↑"}</span>
    : <span aria-hidden="true" className="opacity-40">↕</span>;

  return (
    <GlassCard className="p-5 fade-rise flex flex-col h-full min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0">
        <h2 className="text-[13px] font-semibold tracking-wide opacity-60 uppercase">
          活动连接 · {filtered.length}
          <span className="ml-2 normal-case font-normal opacity-60">
            / {conns.length} · 实时速率
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="glass-soft rounded-xl px-3 py-1.5 text-sm w-full sm:w-56 bg-transparent
            outline-none flex items-center gap-2 focus-within:ring-1 focus-within:ring-sky-400/40">
            <Search size={14} className="opacity-40 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索主机 / 规则 / 链路 / 进程…"
              aria-label="搜索连接"
              className="w-full bg-transparent outline-none placeholder:opacity-40"
            />
          </label>
          <select
            aria-label="网络类型"
            value={network}
            onChange={(e) => setNetwork(e.target.value as Network)}
            className="glass-soft rounded-xl px-2 py-1.5 text-sm bg-transparent outline-none"
          >
            <option value="all">全部</option>
            <option value="tcp">TCP</option>
            <option value="udp">UDP</option>
          </select>
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            className="glass-soft rounded-xl px-3 py-1.5 text-sm flex items-center gap-1.5"
          >
            {paused ? <Play size={13} /> : <Pause size={13} />}
            {paused ? "继续" : "暂停"}
          </button>
          <button
            type="button"
            disabled={!filtered.length || closingAll}
            onClick={() => void close(filtered.map((c) => c.id))}
            className="glass-soft rounded-xl px-3 py-1.5 text-sm disabled:opacity-40"
          >
            关闭筛选结果
          </button>
          <button
            type="button"
            disabled={!conns.length || closingAll}
            onClick={() => void close(conns.map((c) => c.id), true)}
            className="glass-soft rounded-xl px-3 py-1.5 text-sm text-rose-500 disabled:opacity-40"
          >
            关闭全部
          </button>
        </div>
      </div>

      {(loadError || actionError || (loading && conns.length === 0)) && (
        <div role="alert" className="glass-soft rounded-xl px-3 py-2 mb-3 text-sm
          flex items-center justify-between gap-3 shrink-0">
          <span className="text-rose-500">
            {loading && conns.length === 0 && !loadError
              ? "正在加载连接…"
              : loadError || actionError}
          </span>
          {loadError && (
            <button type="button" onClick={() => void refresh()}
              className="flex items-center gap-1 opacity-70 hover:opacity-100">
              <RefreshCw size={13} /> 重试
            </button>
          )}
        </div>
      )}

      <div className={`grid ${GRID} gap-x-2 px-2 pb-2 text-[11px] uppercase tracking-wide
        opacity-60 shrink-0 md:gap-x-3 md:px-3`}>
        <span>主机</span>
        <span className="hidden md:block">规则 / 链路</span>
        <span className="hidden md:block">进程</span>
        <span className="hidden md:block">类型</span>
        <button type="button" onClick={() => toggleSort("up")} aria-pressed={sort?.key === "up"} aria-label={`按上传排序，当前${sort?.key === "up" ? (sort.desc ? "降序" : "升序") : "未排序"}`} className="hidden md:flex items-center gap-1">
          上传 {sortIcon("up")}
        </button>
        <button type="button" onClick={() => toggleSort("down")} aria-pressed={sort?.key === "down"} aria-label={`按下载排序，当前${sort?.key === "down" ? (sort.desc ? "降序" : "升序") : "未排序"}`} className="hidden md:flex items-center gap-1">
          下载 {sortIcon("down")}
        </button>
        <span className="md:hidden max-[360px]:hidden">速率</span>
        <span />
      </div>

      <div className="flex-1 min-h-0 relative">
        <VirtualList
          items={filtered}
          rowHeight={ROW_H}
          className="h-full pr-1"
          keyOf={(c) => c.id}
          renderRow={(c) => (
            <ConnRow
              c={c}
              rates={rates.get(c.id) ?? { up: 0, down: 0 }}
              closing={closingIds.has(c.id) || closingAll}
              onClose={onClose}
            />
          )}
        />
        {loading && conns.length === 0 && (
          <div className="absolute inset-0 grid place-items-center text-sm opacity-50">
            正在加载连接…
          </div>
        )}
        {!loading && !loadError && filtered.length === 0 && (
          <div className="py-16 flex flex-col items-center gap-2 opacity-40 pointer-events-none">
            <Unplug size={28} />
            <span className="text-sm">{conns.length ? "没有匹配的连接" : "暂无活动连接"}</span>
          </div>
        )}
      </div>
    </GlassCard>
  );
}
