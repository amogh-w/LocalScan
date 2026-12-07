import { useEffect } from "react";

/** The page full screen, to read small print; click it or press Esc to close. Scroll to move around. */
export default function ZoomView({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div className="zoom-view" role="dialog" aria-label="Zoomed page" onClick={onClose}>
      <img src={src} alt="Zoomed page" />
      <span className="zoom-hint">Click or press Esc to close</span>
    </div>
  );
}
