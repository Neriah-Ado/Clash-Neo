import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Gauge, RefreshCw, Repeat } from "lucide-react";
import { GlassCard, LatencyBadge, SectionTitle } from "../components/glass";
import { VirtualList } from "../components/virtual-list";
import type { ProxyGroup, ProxyNode } from "../types";
import {
  activeGroups,
  PROFILE_ACTIVATED,
  pushOperationLog,
  regionOf,
} from "../lib/mock";
import { toast } from "../lib/toast";
import { usePausableInterval } from "../lib/hooks";

const typeLabel: Record<string, string> = {
  Selector: "手动",
  URLTest: "自动",
  Fallback: "故障",
};

const FAILover_THRESHOLD = 300; // ms

const NodeTile = memo(function NodeTile({
  node,
  selected,
  onSelect,
  disabled,
}: {
  node: ProxyNode;
  selected: boolean;
  onSelect: (nodeId: string) => void;
  disabled: boolean;
}) {
  return (
    <button
      onClick={() => onSelect(node.id)}
      disabled={disabled}
      className={`node-tile h-16 glass-soft glass-interactive text-left px-3 py-2.5 disabled:cursor-not-allowed disabled:opacity-50 ${selected ? "glass-active" : ""}`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            node.alive ? "bg-emerald-500" : "bg-rose-500"
          }`}
        />
        <span className="text-sm font-medium truncate">{node.name}</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-[11px] opacity-40 font-mono truncate max-w-[120px]">
          {node.server}
        </span>
        <LatencyBadge delay={node.delay} />
      </div>
    </button>
  );
});

function NodeGrid({
  nodes,
  selectedId,
  onSelect,
  disabled,
}: {
  nodes: ProxyNode[];
  selectedId: string;
  onSelect: (nodeId: string) => void;
  disabled: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(3);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const update = () => {
      const width = element.clientWidth;
      setColumns(width < 420 ? 1 : width < 720 ? 2 : 3);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(() => {
    const result: ProxyNode[][] = [];
    for (let index = 0; index < nodes.length; index += columns) {
      result.push(nodes.slice(index, index + columns));
    }
    return result;
  }, [nodes, columns]);

  return (
    <div ref={viewportRef} className="h-[520px] min-h-0">
      <VirtualList
        items={rows}
        rowHeight={74}
        overscan={4}
        className="h-full"
        keyOf={(_row, index) => String(index)}
        renderRow={(row) => (
          <div
            className="grid gap-2.5"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {row.map((node) => (
              <NodeTile
                key={node.id}
                node={node}
                selected={selectedId === node.id}
                onSelect={onSelect}
                disabled={disabled}
              />
            ))}
          </div>
        )}
      />
    </div>
  );
}

/**
 * Regional auto-failover (mihomo url-test keeps the pool global, which
 * lets a "香港" selector silently land on a US node; this monitor instead
 * only ever moves within the same region prefix, so exit-country
 * guarantees survive a latency spike).
 */
function failoverTick(
  prev: ProxyGroup[],
  threshold: number,
): { groups: ProxyGroup[]; switched: string[] } {
  const switched: string[] = [];
  const nodeState = new Map<string, ProxyNode>();

  for (const group of prev) {
    for (const node of group.nodes) {
      if (nodeState.has(node.id)) continue;
      if (!node.alive) {
        nodeState.set(
          node.id,
          Math.random() < 0.15
            ? { ...node, alive: true, delay: Math.round(120 + Math.random() * 260) }
            : node,
        );
        continue;
      }
      let delay = Math.max(25, Math.round(node.delay! * (0.92 + Math.random() * 0.22)));
      if (Math.random() < 0.04) delay = Math.round(320 + Math.random() * 560);
      const dead = Math.random() < 0.02;
      nodeState.set(node.id, { ...node, delay: dead ? null : delay, alive: !dead });
    }
  }

  const groups = prev.map((group) => {
    const nodes = group.nodes.map((node) => nodeState.get(node.id) ?? node);
    let now = nodes.some((node) => node.name === group.now) ? group.now : "";

    if (group.type === "URLTest") {
      const best = nodes
        .filter((node) => node.alive)
        .sort((a, b) => a.delay! - b.delay!)[0];
      now = best?.name ?? now;
    } else if (group.type === "Selector") {
      const current = nodes.find((node) => node.name === now);
      const degraded =
        !current || !current.alive || (current.delay ?? Infinity) > threshold;
      if (degraded) {
        const region = current ? regionOf(current.name) : "";
        const candidate = nodes
          .filter(
            (node) =>
              node.alive &&
              node.name !== now &&
              node.delay != null &&
              node.delay < threshold &&
              regionOf(node.name) === region,
          )
          .sort((a, b) => a.delay! - b.delay!)[0];
        if (candidate) {
          if (current) {
            switched.push(
              `${now.split(" ·")[0]} → ${candidate.name.split(" ·")[0]}（${current.delay ?? "超时"} → ${candidate.delay}ms）`,
            );
          }
          now = candidate.name;
        }
      }
    }

    return { ...group, nodes, now: now || group.now };
  });
  return { groups, switched };
}

export function ProxiesView({ running = true }: { running?: boolean }) {
  const [groups, setGroups] = useState<ProxyGroup[]>(() => activeGroups());
  const [activeId, setActiveId] = useState("g-main");
  const [testing, setTesting] = useState(false);
  const [autoFailover, setAutoFailover] = useState(true);
  const groupsRef = useRef(groups);
  const failoverRef = useRef(autoFailover);
  const testTimer = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  groupsRef.current = groups;
  failoverRef.current = autoFailover;

  useEffect(() => {
    const regen = () => {
      generation.current += 1;
      if (testTimer.current !== undefined) clearTimeout(testTimer.current);
      testTimer.current = undefined;
      setTesting(false);
      const next = activeGroups();
      setGroups(next);
      setActiveId((id) => (next.some((g) => g.id === id) ? id : next[0]?.id ?? ""));
    };
    window.addEventListener(PROFILE_ACTIVATED, regen);
    return () => {
      window.removeEventListener(PROFILE_ACTIVATED, regen);
      if (testTimer.current !== undefined) clearTimeout(testTimer.current);
    };
  }, []);

  useEffect(() => {
    if (running) return;
    generation.current += 1;
    if (testTimer.current !== undefined) clearTimeout(testTimer.current);
    testTimer.current = undefined;
    setTesting(false);
  }, [running]);

  usePausableInterval(() => {
    if (!failoverRef.current) return;
    const { groups: next, switched } = failoverTick(
      groupsRef.current,
      FAILover_THRESHOLD,
    );
    setGroups(next);
    for (const msg of switched.slice(0, 2)) {
      toast.push(`同地区自动切换：${msg}`, "warn");
    }
  }, 3000, !running);

  const group = useMemo(
    () => groups.find((g) => g.id === activeId) ?? groups[0],
    [groups, activeId],
  );

  const selectNode = useCallback(
    (nodeId: string) => {
      if (!running) return;
      setGroups((prev) =>
        prev.map((g) => {
          if (g.id !== activeId || g.type !== "Selector") return g;
          const node = g.nodes.find((item) => item.id === nodeId);
          return node ? { ...g, now: node.name } : g;
        }),
      );
    },
    [activeId, running],
  );

  const runTest = () => {
    if (!group || testing || !running) return;
    const runGeneration = generation.current;
    setTesting(true);
    pushOperationLog(`开始代理组测速：${group.name}`);
    testTimer.current = window.setTimeout(() => {
      testTimer.current = undefined;
      if (runGeneration !== generation.current) return;
      const delays = new Map(
        group.nodes.map((node) => {
          const delay = Math.random() < 0.08 ? null : Math.round(30 + Math.random() * 420);
          return [node.id, delay] as const;
        }),
      );
      setGroups((prev) =>
        prev.map((item) => ({
          ...item,
          nodes: item.nodes.map((node) => {
            if (!delays.has(node.id)) return node;
            const delay = delays.get(node.id)!;
            return {
              ...node,
              delay,
              alive: delay !== null,
              history: [...node.history.slice(-19), delay ?? 0],
            };
          }),
        })),
      );
      setTesting(false);
      pushOperationLog(`代理组测速完成：${group.name}`);
    }, 700);
  };

  if (!group) {
    return (
      <GlassCard className="p-10 text-center fade-rise">
        <Gauge size={30} className="mx-auto opacity-40" />
        <p className="mt-3 text-sm opacity-60">没有可用订阅或代理组，请先在订阅页导入配置。</p>
      </GlassCard>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 fade-rise">
      <GlassCard className="p-3 space-y-1.5 h-fit">
        <SectionTitle title="代理组" />
        {groups.map((g) => (
          <button
            key={g.id}
            onClick={() => setActiveId(g.id)}
            className={`w-full text-left px-3 py-2.5 rounded-xl transition-all ${
              g.id === activeId ? "glass-active" : "hover:bg-white/30 dark:hover:bg-white/5"
            }`}
          >
            <div className="text-sm font-medium truncate">{g.name}</div>
            <div className="mt-0.5 flex items-center justify-between text-[11px] opacity-50">
              <span>
                {typeLabel[g.type]} · {g.nodes.length} 节点
              </span>
              <span className="truncate max-w-[90px]">{g.now}</span>
            </div>
          </button>
        ))}
      </GlassCard>

      <GlassCard className="lg:col-span-3 p-5 h-fit">
        <SectionTitle
          title={group.name}
          extra={
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setAutoFailover(!autoFailover);
                  toast.push(
                    autoFailover
                      ? "已关闭同地区自动切换"
                      : `已开启同地区自动切换（阈值 ${FAILover_THRESHOLD}ms）`,
                  );
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl transition-all ${
                  autoFailover ? "glass-active font-medium" : "glass-soft opacity-70"
                }`}
                title="当前节点延迟超标或掉线时，自动切换到同地区最优节点"
              >
                <Repeat size={13} />
                同地区自动切换
              </button>
              <button
                onClick={runTest}
                disabled={testing || !running}
                className="glass-soft glass-interactive flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl disabled:opacity-50"
              >
                <RefreshCw size={13} className={testing ? "animate-spin" : ""} />
                {testing ? "测速中" : "延迟测速"}
              </button>
            </div>
          }
        />
        <div className="mb-3 flex items-center gap-2 text-xs opacity-60">
          <Gauge size={13} />
          当前使用：<span className="font-medium opacity-90">{group.now}</span>
          {autoFailover && (
            <span className="opacity-50">· 高于 {FAILover_THRESHOLD}ms 自动换同地区节点</span>
          )}
        </div>
        <NodeGrid
          nodes={group.nodes}
          selectedId={group.nodes.find((node) => node.name === group.now)?.id ?? ""}
          onSelect={selectNode}
          disabled={!running}
        />
      </GlassCard>
    </div>
  );
}
