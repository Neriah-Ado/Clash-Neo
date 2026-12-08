import { useMemo, useRef, useState } from "react";
import { ArrowRight, Search, ScrollText } from "lucide-react";
import { GlassCard } from "../components/glass";
import { makeRules } from "../lib/mock";
import { explainRule } from "../lib/rule-matcher";
import type { RuleMatch } from "../types";

export function RulesView() {
  const rules = useMemo(() => makeRules(), []);
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("");
  const [match, setMatch] = useState<RuleMatch | null>(null);
  const [error, setError] = useState("");
  const resultRef = useRef<HTMLDivElement>(null);

  const filtered = rules.filter(
    (r) =>
      !query ||
      r.type.toLowerCase().includes(query.toLowerCase()) ||
      r.payload.toLowerCase().includes(query.toLowerCase()) ||
      r.proxy.includes(query),
  );

  const explain = () => {
    try {
      const result = explainRule(target, rules);
      setError("");
      setMatch(result);
      requestAnimationFrame(() => {
        setQuery("");
        document.getElementById(`rule-${result.rule?.id ?? "none"}`)?.scrollIntoView({
          behavior: "smooth", block: "nearest",
        });
        resultRef.current?.focus();
      });
    } catch (err) {
      setMatch(null);
      setError(err instanceof Error ? err.message : "判断失败，请检查输入");
    }
  };

  const locate = (result: RuleMatch) => {
    setQuery("");
    requestAnimationFrame(() => document.getElementById(`rule-${result.rule?.id ?? "none"}`)?.scrollIntoView({
      behavior: "smooth", block: "nearest",
    }));
  };

  return (
    <GlassCard className="p-5 fade-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold tracking-wide opacity-60 uppercase">
          规则 · {filtered.length} 条
        </h2>
        <div className="relative w-full sm:w-auto">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-40" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索规则…"
            aria-label="搜索规则"
            className="glass-soft w-full rounded-xl pl-8 pr-3 py-1.5 text-sm sm:w-56 bg-transparent outline-none placeholder:opacity-40"
          />
        </div>
      </div>

      <form
        className="glass-soft rounded-2xl p-4 mb-4 space-y-3"
        onSubmit={(e) => { e.preventDefault(); explain(); }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">判断走向</span>
          <span className="text-[11px] opacity-50">基于模拟规则 · 非内核实际判定</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={target}
            onChange={(e) => { setTarget(e.target.value); setError(""); setMatch(null); }}
            placeholder="输入域名或 IP，例如 API.OpenAI.com / 91.108.4.5"
            aria-label="域名或 IP 地址"
            aria-invalid={!!error}
            className="glass-soft w-full min-w-0 flex-1 rounded-xl px-3 py-2 text-sm sm:min-w-64 bg-transparent outline-none placeholder:opacity-40"
          />
          <button type="submit" className="glass glass-interactive rounded-xl px-4 py-2 text-sm">
            判断走向
          </button>
        </div>
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        {match && (
          <div ref={resultRef} tabIndex={-1} role="status" className="rounded-xl bg-emerald-500/10 p-3 text-sm outline-none">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono break-all">{match.input}</span>
              <ArrowRight size={14} className="opacity-40" />
              <span className="font-medium">{match.policy}</span>
              <span className="opacity-40 text-xs">第 {match.rule ? rules.indexOf(match.rule) + 1 : "—"} 条规则</span>
              <button type="button" onClick={() => locate(match)} className="ml-auto text-xs underline opacity-70 hover:opacity-100">
                定位命中规则
              </button>
            </div>
            <p className="mt-1.5 text-xs opacity-60">{match.reason}</p>
          </div>
        )}
        <p className="text-[11px] opacity-45">
          支持 DomainSuffix、DomainKeyword、IP-CIDR、GeoIP CN、Match，按列表顺序匹配；GeoIP 仅以私网等地址模拟 CN，不查询真实归属地。
        </p>
      </form>

      <div className="space-y-2 max-h-[calc(100vh-390px)] min-h-48 overflow-y-auto pr-1">
        {filtered.map((r) => (
          <div
            key={r.id}
            id={`rule-${r.id}`}
            className={`glass-soft glass-interactive flex min-w-0 flex-col items-stretch gap-2 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-3 ${
              match?.rule?.id === r.id ? "ring-2 ring-emerald-400/70" : ""
            }`}
          >
            <span className="glass-soft max-w-[40%] shrink-0 truncate rounded-full px-2.5 py-0.5 text-[11px] font-mono w-fit">
              {r.type}
            </span>
            <span className="font-mono w-full min-w-0 truncate sm:flex-1">
              {r.payload || <span className="opacity-40">— 匹配所有流量 —</span>}
            </span>
            <span className="glass-soft w-full max-w-full shrink-0 truncate rounded-full px-2 py-1 text-xs font-medium w-fit sm:w-auto sm:max-w-[35%] sm:px-3">
              {r.proxy}
            </span>
            <span className="hidden shrink-0 text-[11px] opacity-30 font-mono sm:block">
              {r.size === 3 ? "—" : `${r.size} 项`}
            </span>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="py-16 flex flex-col items-center gap-2 opacity-40">
            <ScrollText size={28} />
            <span className="text-sm">没有匹配的规则</span>
          </div>
        )}
      </div>
    </GlassCard>
  );
}
