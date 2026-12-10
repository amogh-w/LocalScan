import { useCallback, useEffect, useRef, useState } from "react";
import type { Point } from "../api";

interface Props {
  src: string;
  aspect: number; // image width / height
  corners: Point[]; // TL, TR, BR, BL, normalised 0..1, in the photo as taken
  rotation?: number; // the page's rotation (clockwise, multiples of 90): the photo is shown turned the same way
  onCommit: (corners: Point[]) => void;
}

type Drag = { kind: "corner"; index: number } | { kind: "edge"; index: number; last: Point };

const LOUPE = 120; // px
const ZOOM = 2.5;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

// The corners are stored on the photo as taken. When the page is rotated the photo is shown turned, so a point is
// mapped to where it appears (show) and a pointer position back to the photo (unshow).
const show = (p: Point, turns: number): Point =>
  turns === 1 ? [1 - p[1], p[0]] : turns === 2 ? [1 - p[0], 1 - p[1]] : turns === 3 ? [p[1], 1 - p[0]] : p;
const unshow = (p: Point, turns: number): Point =>
  turns === 1 ? [p[1], 1 - p[0]] : turns === 2 ? [1 - p[0], 1 - p[1]] : turns === 3 ? [1 - p[1], p[0]] : p;

/** The photo turned by `turns` quarter turns, filling its (already turned) box. */
function TurnedImage({ src, aspect, turns }: { src: string; aspect: number; turns: number }) {
  const sideways = turns % 2 === 1;
  return (
    <img src={src} alt="" draggable={false}
      style={sideways
        ? { position: "absolute", left: "50%", top: "50%", width: `${aspect * 100}%`, height: `${100 / aspect}%`,
            transform: `translate(-50%, -50%) rotate(${turns * 90}deg)` }
        : turns === 2 ? { transform: "rotate(180deg)" } : undefined} />
  );
}
export default function CornerEditor({ src, aspect, corners, rotation = 0, onCommit }: Props) {
  const turns = (((rotation / 90) % 4) + 4) % 4;
  const shownAspect = turns % 2 === 1 ? 1 / aspect : aspect;
  const boxRef = useRef<HTMLDivElement>(null);
  const [pts, setPts] = useState<Point[]>(corners);
  // The drag lives in a ref: pointer events can arrive faster than React re-renders.
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [focus, setFocus] = useState<Point | null>(null);
  const ptsRef = useRef(pts);
  const setPoints = (next: Point[]) => {
    ptsRef.current = next;
    setPts(next);
  };

  useEffect(() => {
    if (!dragRef.current) setPoints(corners);
  }, [corners]);

  const toNorm = useCallback((e: React.PointerEvent): Point => {
    const r = boxRef.current!.getBoundingClientRect();
    return unshow([clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)], turns);
  }, [turns]);

  const start = (d: Drag) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag(d.kind === "edge" ? { ...d, last: toNorm(e) } : d);
    setFocus(d.kind === "corner" ? ptsRef.current[d.index] : toNorm(e));
  };

  const move = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = toNorm(e);
    const old = ptsRef.current;
    if (drag.kind === "corner") {
      setPoints(old.map((q, i) => (i === drag.index ? p : q)));
    } else {
      const dx = p[0] - drag.last[0];
      const dy = p[1] - drag.last[1];
      const a = drag.index;
      const b = (drag.index + 1) % 4;
      setPoints(old.map((q, i) => (i === a || i === b ? [clamp(q[0] + dx), clamp(q[1] + dy)] : q)));
      setDrag({ ...drag, last: p });
    }
    setFocus(p);
  };

  const end = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    move(e); // the final position may come only with pointerup
    setDrag(null);
    setFocus(null);
    onCommit(ptsRef.current);
  };

  // Keyboard: arrows nudge the focused handle (Shift = bigger steps); the crop is saved a moment after the last key.
  const commitTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(commitTimer.current), []);
  const nudge = (d: Drag) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.004;
    const dir: Record<string, Point> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const v = dir[e.key];
    if (!v) return;
    e.preventDefault();
    const old = ptsRef.current;
    const move = (q: Point): Point => {
      const s = show(q, turns);
      return unshow([clamp(s[0] + v[0]), clamp(s[1] + v[1])], turns);
    };
    const a = d.index;
    const b = (d.index + 1) % 4;
    setPoints(old.map((q, i) => (d.kind === "corner" ? (i === a ? move(q) : q) : i === a || i === b ? move(q) : q)));
    window.clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => onCommit(ptsRef.current), 400);
  };
  const where = (p: Point) => `${p[1] < 0.5 ? "Top" : "Bottom"} ${p[0] < 0.5 ? "left" : "right"}`;
  const edgeName = (m: Point) => (Math.abs(m[0] - 0.5) > Math.abs(m[1] - 0.5) ? (m[0] < 0.5 ? "Left edge" : "Right edge") : m[1] < 0.5 ? "Top edge" : "Bottom edge");

  const shown = pts.map((p) => show(p, turns));
  const poly = shown.map(([x, y]) => `${x},${y}`).join(" ");
  const mids: Point[] = shown.map((p, i) => {
    const q = shown[(i + 1) % 4];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });

  // Loupe sits in the top corner opposite the finger so it is never covered.
  const box = boxRef.current?.getBoundingClientRect();
  const shownFocus = focus && show(focus, turns);
  const loupeLeft = shownFocus && shownFocus[0] < 0.5;

  return (
    <div className="corner-editor" role="group" aria-label="Page corners. Drag a handle, or focus it and use the arrow keys."
      onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div className="ce-box" ref={boxRef} style={{ aspectRatio: String(shownAspect), ["--ar" as string]: shownAspect }}>
        <TurnedImage src={src} aspect={aspect} turns={turns} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none">
          <defs>
            <mask id="ce-mask">
              <rect x="0" y="0" width="1" height="1" fill="white" />
              <polygon points={poly} fill="black" />
            </mask>
          </defs>
          <rect x="0" y="0" width="1" height="1" className="ce-shade" mask="url(#ce-mask)" />
          <polygon points={poly} className="ce-quad" />
        </svg>
        {mids.map((m, i) => (
          <button
            type="button"
            key={`m${i}`}
            className="ce-handle ce-edge"
            aria-label={edgeName(m)}
            style={{ left: `${m[0] * 100}%`, top: `${m[1] * 100}%` }}
            onPointerDown={start({ kind: "edge", index: i, last: m })}
            onKeyDown={nudge({ kind: "edge", index: i, last: m })}
          />
        ))}
        {shown.map((p, i) => (
          <button
            type="button"
            key={`c${i}`}
            className={`ce-handle ce-corner${drag?.kind === "corner" && drag.index === i ? " active" : ""}`}
            aria-label={`${where(p)} corner`}
            style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }}
            onPointerDown={start({ kind: "corner", index: i })}
            onKeyDown={nudge({ kind: "corner", index: i })}
          />
        ))}
        {shownFocus && box && (
          <div className="ce-loupe" style={{ width: LOUPE, height: LOUPE, [loupeLeft ? "right" : "left"]: 8, top: 8 }}>
            <div style={{
              position: "absolute", width: box.width * ZOOM, height: box.height * ZOOM,
              left: LOUPE / 2 - shownFocus[0] * box.width * ZOOM, top: LOUPE / 2 - shownFocus[1] * box.height * ZOOM,
            }}>
              <TurnedImage src={src} aspect={aspect} turns={turns} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
