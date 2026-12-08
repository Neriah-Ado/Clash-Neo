import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Hand-rolled fixed-row virtualization.
 *
 * Why not "render everything + memo": metacubexd#1277 (3000+ connections
 * makes the connections page unusable and memory keeps climbing) and
 * metacubexd#1987 (the connections page's real-time refresh is the main CPU
 * sink) are both DOM-size problems — memoizing thousands of rows still
 * leaves thousands of live DOM nodes. Only a windowed list keeps both DOM
 * size and reconciliation cost flat as the connection count grows.
 *
 * Scroll handling is rAF-coalesced and passive; sticky-bottom tail mode
 * serves the log stream without fighting the user's scroll position.
 */
export function VirtualList<T>({
  items,
  rowHeight,
  overscan = 8,
  className = "",
  keyOf,
  renderRow,
  tail = false,
}: {
  items: T[];
  rowHeight: number;
  overscan?: number;
  className?: string;
  keyOf: (item: T, index: number) => string;
  renderRow: (item: T, index: number) => ReactNode;
  tail?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState({ start: 0, end: 0 });
  const frame = useRef(0);
  const sticky = useRef(true);
  const scrollTop = useRef(0);
  const previousItems = useRef(items);
  const latestKeyOf = useRef(keyOf);
  latestKeyOf.current = keyOf;

  const recompute = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const start = Math.max(0, Math.floor(el.scrollTop / rowHeight) - overscan);
    const end = Math.min(
      items.length,
      Math.ceil((el.scrollTop + el.clientHeight) / rowHeight) + overscan,
    );
    setWin((w) => (w.start === start && w.end === end ? w : { start, end }));
  }, [items.length, rowHeight, overscan]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const scheduleRecompute = () => {
      if (!frame.current) {
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          recompute();
        });
      }
    };
    const onScroll = () => {
      scrollTop.current = el.scrollTop;
      sticky.current =
        el.scrollTop + el.clientHeight >= el.scrollHeight - rowHeight * 2;
      scheduleRecompute();
    };
    const onResize = scheduleRecompute;
    el.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
    observer?.observe(el);
    recompute();
    return () => {
      el.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      if (frame.current) {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
      }
    };
  }, [recompute, rowHeight]);

  // Keep the same row under the user's eyes when earlier rows are removed or
  // the list is sorted. Native scroll anchoring is disabled below so this is
  // the single source of truth (including overscan/filtered lists).
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const oldItems = previousItems.current;
    const top = scrollTop.current;
    if (oldItems !== items && oldItems.length && top > 0) {
      const oldIndex = Math.min(oldItems.length - 1, Math.floor(top / rowHeight));
      const oldItem = oldItems[oldIndex];
      const key = latestKeyOf.current(oldItem, oldIndex);
      const newIndex = items.findIndex((item, index) => latestKeyOf.current(item, index) === key);
      if (newIndex >= 0) {
        const nextTop = newIndex * rowHeight + (top % rowHeight);
        if (Math.abs(nextTop - el.scrollTop) > 0.5) {
          el.scrollTop = nextTop;
          scrollTop.current = nextTop;
          recompute();
        }
      }
    }
    scrollTop.current = el.scrollTop;
    previousItems.current = items;
  }, [items, rowHeight, recompute]);

  useEffect(() => {
    recompute();
    const el = viewport.current;
    if (tail && sticky.current && el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [items.length, recompute, tail]);

  return (
    <div
      ref={viewport}
      className={`overflow-y-auto ${className}`}
      style={{ overflowAnchor: "none" }}
    >
      <div style={{ height: items.length * rowHeight, position: "relative" }}>
        {items
          .slice(win.start, Math.max(win.end, win.start))
          .map((item, i) => (
            <div
              key={keyOf(item, win.start + i)}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: rowHeight,
                transform: `translateY(${(win.start + i) * rowHeight}px)`,
                contain: "layout style paint",
              }}
            >
              {renderRow(item, win.start + i)}
            </div>
          ))}
      </div>
    </div>
  );
}
