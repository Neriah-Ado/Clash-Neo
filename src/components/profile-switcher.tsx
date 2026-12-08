import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Rss } from "lucide-react";
import type { Profile } from "../types";
import {
  activateProfile,
  getActiveProfile,
  getProfiles,
  PROFILE_ACTIVATED,
  PROFILE_LIST_CHANGED,
} from "../lib/mock";
import { toast } from "../lib/toast";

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

/**
 * Persistent quick switcher in the sidebar: every page is one click away
 * from swapping the active subscription — no detour through the profiles
 * page. Node pools rebuild via the PROFILE_ACTIVATED event.
 */
export function ProfileSwitcher() {
  const [open, setOpen] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>(() => [...getProfiles()]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeId = getActiveProfile()?.id ?? null;
  const active = profiles.find((p) => p.id === activeId);

  useEffect(() => {
    const sync = () => setProfiles([...getProfiles()]);
    window.addEventListener(PROFILE_LIST_CHANGED, sync);
    window.addEventListener(PROFILE_ACTIVATED, sync);
    return () => {
      window.removeEventListener(PROFILE_LIST_CHANGED, sync);
      window.removeEventListener(PROFILE_ACTIVATED, sync);
    };
  }, []);

  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [open]);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const trigger = triggerRef.current;
      closeMenu(false);
      if (!trigger) return;
      const focusable = [...document.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null);
      const index = focusable.indexOf(trigger);
      const next = event.shiftKey ? focusable[index - 1] : focusable[index + 1];
      (next ?? trigger).focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next].focus();
  };

  return (
    <div className="relative mt-3 px-1">
      <button
        ref={triggerRef}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
          if (event.key === "Escape") closeMenu(true);
        }}
        aria-label={`切换当前订阅：${active ? profileLabel(active) : "无订阅"}`}
        aria-expanded={open}
        aria-haspopup="menu"
        className="w-full glass-soft glass-interactive rounded-xl px-3 py-2
          flex items-center gap-2 text-xs"
      >
        <Rss size={13} className="shrink-0 opacity-70" />
        <span className="profile-switcher-label flex-1 truncate text-left font-medium">
          {active ? profileLabel(active) : "无订阅"}
        </span>
        <ChevronDown
          size={13}
          className={`shrink-0 opacity-50 transition-transform duration-300 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="订阅列表"
          onKeyDown={onMenuKeyDown}
          className="glass profile-switcher-menu absolute left-1 right-1 top-full mt-1.5 max-h-[min(70vh,420px)] overflow-y-auto p-1.5
            space-y-1 z-30 fade-rise"
          style={{ animationDuration: "0.25s" }}
        >
          {profiles.map((p) => {
            const isActive = p.id === activeId;
            return (
              <button
                key={p.id}
                role="menuitem"
                aria-current={isActive ? "true" : undefined}
                onClick={() => {
                  closeMenu(true);
                  if (!isActive) {
                    activateProfile(p.id);
                    toast.push(
                      `快速切换 →「${profileLabel(p)}」（${p.nodeCount} 节点）`,
                      "success",
                    );
                  }
                }}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-xs
                  flex items-center gap-2 transition-all ${
                    isActive ? "glass-active" : "hover:bg-white/25 dark:hover:bg-white/5"
                  }`}
              >
                <span className="flex-1 truncate">{profileLabel(p)}</span>
                <span className="opacity-50 font-mono shrink-0">{p.nodeCount}</span>
                {isActive && <Check size={12} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
