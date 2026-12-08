import { memo, useEffect, useRef } from "react";
import type { TrafficSample } from "../types";
import { fmtSpeed, makeTrafficHistory, nextTraffic } from "../lib/mock";

const WIDTH = 560;
const HEIGHT = 150;
const FRAME_MS = 1000 / 30;

interface ChartState {
  target: TrafficSample[];
  display: TrafficSample[];
  live: TrafficSample;
}

function createChartState(): ChartState {
  const target = makeTrafficHistory();
  return {
    target,
    display: target.map((sample) => ({ ...sample })),
    live: { ...target[target.length - 1] },
  };
}

export const TrafficChart = memo(function TrafficChart({
  running,
}: {
  running: boolean;
}) {
  const downLine = useRef<SVGPathElement>(null);
  const downArea = useRef<SVGPathElement>(null);
  const upLine = useRef<SVGPathElement>(null);
  const upArea = useRef<SVGPathElement>(null);
  const upText = useRef<HTMLDivElement>(null);
  const downText = useRef<HTMLDivElement>(null);
  const stateRef = useRef<ChartState | null>(null);
  if (stateRef.current === null) stateRef.current = createChartState();
  const state = stateRef.current;

  useEffect(() => {
    const setSpeedText = () => {
      if (upText.current) upText.current.textContent = fmtSpeed(state.live.up);
      if (downText.current) downText.current.textContent = fmtSpeed(state.live.down);
    };

    if (!running) {
      state.live = { up: 0, down: 0 };
      setSpeedText();
      return;
    }

    let raf = 0;
    let sampleTimer = 0;
    let lastFrame = 0;
    let disposed = false;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const maxOf = (key: "up" | "down", floor: number) => {
      let max = floor;
      for (let i = 0; i < state.display.length; i++) {
        const value = state.display[i][key];
        if (value > max) max = value;
      }
      return max;
    };

    const buildPath = (key: "up" | "down", max: number) => {
      const step = WIDTH / Math.max(1, state.display.length - 1);
      let line = `M 0,${(HEIGHT - (state.display[0][key] / max) * HEIGHT).toFixed(1)}`;
      for (let i = 1; i < state.display.length; i++) {
        const y0 = HEIGHT - (state.display[i - 1][key] / max) * HEIGHT;
        const y1 = HEIGHT - (state.display[i][key] / max) * HEIGHT;
        const cx = ((i - 0.5) * step).toFixed(1);
        line += ` C ${cx},${y0.toFixed(1)} ${cx},${y1.toFixed(1)} ${(i * step).toFixed(1)},${y1.toFixed(1)}`;
      }
      return { line, area: `${line} L ${WIDTH},${HEIGHT} L 0,${HEIGHT} Z` };
    };

    const render = () => {
      const down = buildPath("down", maxOf("down", 1e6));
      const up = buildPath("up", maxOf("up", 1e5));
      downLine.current?.setAttribute("d", down.line);
      downArea.current?.setAttribute("d", down.area);
      upLine.current?.setAttribute("d", up.line);
      upArea.current?.setAttribute("d", up.area);
    };

    const scheduleFrame = () => {
      if (disposed || document.hidden || raf) return;
      raf = requestAnimationFrame(frame);
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed || document.hidden) return;
      if (lastFrame && now - lastFrame < FRAME_MS) {
        scheduleFrame();
        return;
      }

      const delta = lastFrame ? Math.min(now - lastFrame, 50) : FRAME_MS;
      lastFrame = now;
      const ease = reduceMotion ? 1 : 1 - Math.exp(-delta / 90);
      let maxDelta = 0;
      let maxTarget = 1;

      for (let i = 0; i < state.display.length; i++) {
        const display = state.display[i];
        const target = state.target[i];
        const upDelta = target.up - display.up;
        const downDelta = target.down - display.down;
        display.up += upDelta * ease;
        display.down += downDelta * ease;
        if (Math.abs(upDelta) > maxDelta) maxDelta = Math.abs(upDelta);
        if (Math.abs(downDelta) > maxDelta) maxDelta = Math.abs(downDelta);
        if (target.up > maxTarget) maxTarget = target.up;
        if (target.down > maxTarget) maxTarget = target.down;
      }

      render();
      if (maxDelta > Math.max(1, maxTarget * 0.01)) scheduleFrame();
    };

    const startAnimation = () => {
      if (disposed || document.hidden || raf) return;
      lastFrame = 0;
      scheduleFrame();
    };

    const sample = () => {
      if (disposed || document.hidden) return;
      const next = nextTraffic(state.target[state.target.length - 1]);
      state.target.copyWithin(0, 1);
      state.target[state.target.length - 1] = next;
      state.live = next;
      setSpeedText();
      startAnimation();
    };

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (sampleTimer) window.clearInterval(sampleTimer);
      sampleTimer = 0;
    };

    const start = () => {
      if (disposed || document.hidden) return;
      render();
      setSpeedText();
      if (!sampleTimer) sampleTimer = window.setInterval(sample, 1000);
      startAnimation();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else {
        sample();
        start();
      }
    };

    if (state.live.up === 0 && state.live.down === 0) {
      state.live = { ...state.target[state.target.length - 1] };
    }
    start();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [running, state]);

  return (
    <div className="relative">
      <div className="flex items-end gap-6 mb-3">
        <div>
          <div className="text-xs opacity-50">↑ 上传</div>
          <div
            ref={upText}
            style={{ color: "var(--accent)" }}
            className="text-xl font-semibold font-mono"
          />
        </div>
        <div>
          <div className="text-xs opacity-50">↓ 下载</div>
          <div
            ref={downText}
            style={{ color: "var(--accent-2)" }}
            className="text-xl font-semibold font-mono"
          />
        </div>
        <div className="ml-auto text-xs opacity-50 font-mono">近 60 秒</div>
      </div>
      <svg viewBox="0 0 560 150" className="w-full h-[150px]" preserveAspectRatio="none">
        <defs>
          <linearGradient id="grad-down" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: "var(--accent-2)", stopOpacity: 0.35 }} />
            <stop offset="100%" style={{ stopColor: "var(--accent-2)", stopOpacity: 0 }} />
          </linearGradient>
          <linearGradient id="grad-up" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: "var(--accent)", stopOpacity: 0.4 }} />
            <stop offset="100%" style={{ stopColor: "var(--accent)", stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        <path ref={downArea} fill="url(#grad-down)" />
        <path ref={upArea} fill="url(#grad-up)" />
        <path
          ref={downLine}
          fill="none"
          className="traffic-line stroke-[var(--accent-2)]"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          ref={upLine}
          fill="none"
          className="traffic-line stroke-[var(--accent)]"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
});
