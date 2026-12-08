import { useEffect, useRef, useState } from "react";

/**
 * setInterval that parks itself while the tab is hidden and catches up
 * once on return — keeps backdrop panes from repainting in background tabs.
 */
export function usePausableInterval(
  fn: () => void | Promise<void>,
  ms: number,
  paused = false,
) {
  const saved = useRef(fn);
  saved.current = fn;

  useEffect(() => {
    if (paused) return;
    let timer: number | undefined;
    let stopped = false;
    let inFlight = false;

    const schedule = () => {
      if (stopped || document.hidden || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void run();
      }, ms);
    };

    const run = async () => {
      if (stopped || document.hidden || inFlight) return;
      inFlight = true;
      try {
        await saved.current();
      } catch {
        // Callers own user-facing error reporting; never create an
        // unhandled rejection from a background polling loop.
      } finally {
        inFlight = false;
        schedule();
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
      } else {
        void run();
      }
    };

    if (!document.hidden) void run();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ms, paused]);
}

/** rAF-eased counter that settles on the target value. */
export function useCountUp(target: number, duration = 600): number {
  const [value, setValue] = useState(target);
  const fromRef = useRef(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (reduceMotion()) {
      fromRef.current = target;
      setValue(target);
      return;
    }
    const from = fromRef.current;
    if (from === target) return;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = from + (target - from) * eased;
      setValue(v);
      fromRef.current = v;
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [target, duration]);

  return value;
}

function reduceMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Cursor-tracked specular highlight. One passive pointermove per card,
 * coordinate writes throttled to rAF so hover never floods style recalc.
 */
export function useCursorGlow<T extends HTMLElement>(enabled = true) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || reduceMotion()) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    let rect: DOMRect | null = null;
    const apply = () => {
      frame = 0;
      el.style.setProperty("--mx", `${x}px`);
      el.style.setProperty("--my", `${y}px`);
    };
    const onEnter = (e: PointerEvent) => {
      rect = el.getBoundingClientRect();
      x = e.clientX - rect.left;
      y = e.clientY - rect.top;
    };
    const onMove = (e: PointerEvent) => {
      if (!rect) rect = el.getBoundingClientRect();
      x = e.clientX - rect.left;
      y = e.clientY - rect.top;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      rect = null;
    };
    el.addEventListener("pointerenter", onEnter, { passive: true });
    el.addEventListener("pointermove", onMove, { passive: true });
    el.addEventListener("pointerleave", onLeave, { passive: true });
    return () => {
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return ref;
}
