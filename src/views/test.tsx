import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Gauge, Play, Square, XCircle } from "lucide-react";
import { GlassCard } from "../components/glass";
import { VirtualList } from "../components/virtual-list";
import { activeGroups, getActiveProfile, PROFILE_ACTIVATED, pushOperationLog, testNode } from "../lib/mock";
import type { ProxyGroup, ProxyNode, TestResult } from "../types";

const ROW_H = 42;
type Scope = "node" | "group" | "all";

const ResultRow = memo(function ResultRow({ result }: { result: TestResult }) {
  const ok = result.delay != null && Number.isFinite(result.delay) && result.delay > 0;
  return (
    <div className="h-full flex items-center gap-3 px-2 text-xs">
      {ok ? <CheckCircle2 size={14} className="text-emerald-500 shrink-0" /> : <XCircle size={14} className="text-rose-500 shrink-0" />}
      <span className="flex-1 truncate">{result.nodeName}</span>
      <span className={`font-mono ${ok ? "text-emerald-500" : "text-rose-500"}`}>
        {ok ? `${result.delay} ms` : "超时"}
      </span>
      <span className="opacity-40 font-mono shrink-0">
        {new Date(result.testedAt).toLocaleTimeString()}
      </span>
    </div>
  );
});

function uniqueNodes(nodes: ProxyNode[]): ProxyNode[] {
  return [...new Map(nodes.map((n) => [n.id, n])).values()];
}

export function TestView({ running: coreRunning = true }: { running?: boolean }) {
  const [groups, setGroups] = useState<ProxyGroup[]>(() => activeGroups());
  const [scope, setScope] = useState<Scope>("all");
  const [nodeId, setNodeId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [results, setResults] = useState<TestResult[]>([]);
  const [running, setRunning] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState("");
  const [testedCount, setTestedCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [failedRequests, setFailedRequests] = useState(0);
  const runRef = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; runRef.current += 1; };
  }, []);

  useEffect(() => {
    if (coreRunning) {
      setError("");
      return;
    }
    runRef.current += 1;
    setRunning(false);
    setCancelled(true);
    setError("内核已停止，延迟测试已暂停");
  }, [coreRunning]);

  const reset = useCallback((next: ProxyGroup[]) => {
    runRef.current += 1;
    setGroups(next);
    setResults([]);
    setRunning(false);
    setCancelled(false);
    setTestedCount(0);
    setTotal(0);
    setFailedRequests(0);
    setError("");
    setNodeId(next[0]?.nodes[0]?.id ?? "");
    setGroupId(next[0]?.id ?? "");
  }, []);

  useEffect(() => {
    const onActivated = () => reset(activeGroups());
    window.addEventListener(PROFILE_ACTIVATED, onActivated);
    return () => window.removeEventListener(PROFILE_ACTIVATED, onActivated);
  }, [reset]);

  const allNodes = useMemo(() => uniqueNodes(groups.flatMap((g) => g.nodes)), [groups]);
  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  const selectedNode = allNodes.find((n) => n.id === nodeId) ?? allNodes[0];
  const nodes = scope === "node" ? (selectedNode ? [selectedNode] : [])
    : scope === "group" ? uniqueNodes(group?.nodes ?? []) : allNodes;
  const done = results.length;
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;
  const successful = results.filter((r) => r.delay != null && Number.isFinite(r.delay) && r.delay > 0);
  const timeouts = done - successful.length;
  const fastest = successful.length ? successful.reduce((a, b) => a.delay! < b.delay! ? a : b) : null;
  const average = successful.length
    ? Math.round(successful.reduce((sum, r) => sum + r.delay!, 0) / successful.length) : null;

  const clearResults = () => {
    setResults([]);
    setError("");
    setTestedCount(0);
    setTotal(0);
    setFailedRequests(0);
    setCancelled(false);
  };

  const changeScope = (next: Scope) => {
    if (running) return;
    setScope(next);
    clearResults();
  };

  const run = async () => {
    if (running || !coreRunning) return;
    if (!nodes.length) {
      setError(getActiveProfile() ? "当前测试范围内没有节点" : "没有可用订阅，请先导入并启用配置");
      return;
    }
    const runId = ++runRef.current;
    setRunning(true);
    setCancelled(false);
    setError("");
    setResults([]);
    setTestedCount(0);
    setTotal(nodes.length);
    setFailedRequests(0);
    pushOperationLog(`开始延迟测试：${nodes.length} 个节点（${scope === "node" ? "单节点" : scope === "group" ? "代理组" : "全部节点"}）`);
    let failures = 0;
    try {
      for (const node of nodes) {
        if (runRef.current !== runId) return;
        let result: TestResult;
        try {
          result = await testNode(node);
          // A zero/negative/non-finite latency is never a successful test.
          if (result.delay != null && (!Number.isFinite(result.delay) || result.delay <= 0)) result = { ...result, delay: null };
        } catch {
          failures += 1;
          result = { nodeId: node.id, nodeName: node.name, delay: null, testedAt: Date.now() };
        }
        if (!mounted.current || runRef.current !== runId) return;
        setResults((prev) => [...prev, result]);
        setTestedCount((prev) => prev + 1);
      }
      if (mounted.current && runRef.current === runId) {
        setRunning(false);
        setFailedRequests(failures);
        pushOperationLog(`延迟测试完成：${nodes.length} 个节点${failures ? `，${failures} 个请求异常` : ""}`);
      }
    } finally {
      if (mounted.current && runRef.current === runId) setRunning(false);
    }
  };

  const cancel = () => {
    runRef.current += 1;
    setRunning(false);
    setCancelled(true);
    pushOperationLog(`已取消延迟测试（已完成 ${done}/${total}）`);
  };

  return (
    <GlassCard className="p-5 fade-rise space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-semibold tracking-wide opacity-60 uppercase">节点延迟测试</h2>
          <p className="text-xs opacity-45 mt-1">仅测试延迟，不修改代理组的手动选择或当前节点。</p>
        </div>
        <div className="flex gap-2">
          {running && <button onClick={cancel} className="glass-soft glass-interactive flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm"><Square size={14} />取消</button>}
          <button onClick={() => void run()} disabled={running || !coreRunning} className="glass glass-interactive flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm disabled:opacity-50">
            <Play size={14} />{running ? "测试中…" : "开始测试"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="测试范围" value={scope} disabled={running || !coreRunning} onChange={(e) => changeScope(e.target.value as Scope)} className="glass-soft rounded-xl px-3 py-2 bg-transparent outline-none">
          <option value="node">选择节点</option>
          <option value="group">选择代理组</option>
          <option value="all">全部节点</option>
        </select>
        {scope === "node" && (
          <select aria-label="节点" value={selectedNode?.id ?? ""} disabled={running || !coreRunning} onChange={(e) => { setNodeId(e.target.value); clearResults(); }} className="glass-soft rounded-xl px-3 py-2 bg-transparent outline-none max-w-80">
            {allNodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
        )}
        {scope === "group" && (
          <select aria-label="代理组" value={group?.id ?? ""} disabled={running || !coreRunning} onChange={(e) => { setGroupId(e.target.value); clearResults(); }} className="glass-soft rounded-xl px-3 py-2 bg-transparent outline-none">
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}（{g.nodes.length}）</option>)}
          </select>
        )}
        <span className="text-xs opacity-50">{nodes.length} 个待测节点</span>
      </div>
      {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}

      <div className="space-y-2">
        <div className="flex justify-between text-xs opacity-60">
          <span>{running ? `正在测试 ${done + 1}/${total}` : cancelled ? `已取消 · 已完成 ${done}/${total}` : done === total && total > 0 ? `测试完成 ${done}/${total}` : "等待测试"}</span>
          <span className="font-mono">{progress}%</span>
        </div>
        <div className="h-1.5 rounded-full overflow-hidden bg-white/10" role="progressbar" aria-label="节点测试进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div className={`h-full transition-all ${cancelled ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${progress}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "成功", value: successful.length, icon: CheckCircle2, tone: "text-emerald-500" },
          { label: "超时 / 失败", value: timeouts, icon: XCircle, tone: "text-rose-500" },
          { label: "最快", value: fastest ? `${fastest.delay} ms` : "—", icon: Gauge, tone: "text-sky-500" },
          { label: "平均延迟", value: average != null ? `${average} ms` : "—", icon: Gauge, tone: "text-violet-500" },
        ].map(({ label, value, icon: Icon, tone }) => (
          <div key={label} className="glass-soft rounded-2xl p-3">
            <div className="flex items-center gap-1.5 text-xs opacity-50"><Icon size={13} />{label}</div>
            <div className={`mt-2 font-mono text-lg ${tone}`}>{value}</div>
          </div>
        ))}
      </div>
      {failedRequests > 0 && <p role="alert" className="text-xs text-amber-500">{failedRequests} 个测试请求异常，已按超时计入；可重新测试。</p>}

      <div className="min-h-48 h-64">
        <VirtualList items={results} rowHeight={ROW_H} className="h-full" keyOf={(r) => r.nodeId} renderRow={(r) => <ResultRow result={r} />} />
        {results.length === 0 && <p className="py-16 text-center text-sm opacity-35">暂无测试结果</p>}
      </div>
    </GlassCard>
  );
}
