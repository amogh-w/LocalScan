import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * A small panel anchored under a button (the kit's `menu` look). It stays inside the window, and closes on Escape,
 * an outside click or a resize. Unlike ContextMenu it holds anything: a search field and a list, for instance.
 */
export default function Popover({ anchor, onClose, children, width = 300, label }: {
  anchor: HTMLElement | null; onClose: () => void; children: ReactNode; width?: number; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = Math.min(width, window.innerWidth - 16);
    const h = ref.current?.getBoundingClientRect().height ?? 0;
    const below = r.bottom + 6;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
      top: below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below,
      width: Math.max(w, Math.min(r.width, w)),
    });
  }, [anchor, width, children]);

  useEffect(() => {
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor?.contains(t)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose(), anchor?.focus());
    document.addEventListener("mousedown", away, true);
    document.addEventListener("touchstart", away, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", away, true);
      document.removeEventListener("touchstart", away, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);

  return (
    <div ref={ref} className="menu popover" role="dialog" aria-label={label}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width: pos?.width ?? width, visibility: pos ? "visible" : "hidden" }}>
      {children}
    </div>
  );
}
