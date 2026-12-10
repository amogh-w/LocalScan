import { useEffect, useState } from "react";
import { api, type Health } from "../api";

const NAMES: Record<string, string> = { paddle_http: "PaddleOCR", rapid: "RapidOCR" };

/**
 * The two helpers a translation needs, in the top bar: the OCR engine and the translator. Each is green when it
 * answers and red when it does not, with a Start button (they never start by themselves). Settings > Services
 * still has the logs and Stop.
 */
export default function EnginePills({ onlyOff = false }: { onlyOff?: boolean }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [starting, setStarting] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    const load = () => api.health().then((h) => alive && setHealth(h)).catch(() => {});
    load();
    const t = setInterval(load, starting.size ? 1500 : 6000);
    return () => (alive = false, clearInterval(t));
  }, [starting.size]);

  if (!health) return null;
  if (onlyOff && health.ocr.ok && health.translator.ok) return null; // nothing to tell: both helpers answer
  const pills = [
    { id: health.ocr.engine, name: NAMES[health.ocr.engine] ?? "OCR", ok: health.ocr.ok, detail: health.ocr.detail },
    { id: "ollama", name: "Ollama", ok: health.translator.ok, detail: health.translator.detail },
  ];

  const start = async (id: string) => {
    setStarting((s) => new Set(s).add(id));
    try {
      await api.startService(id);
    } catch {
      setStarting((s) => (s.delete(id), new Set(s)));
      setFailed((f) => new Set(f).add(id)); // say so: Settings > Services has the log
      return;
    }
    setTimeout(() => setStarting((s) => (s.delete(id), new Set(s))), 20000);
  };

  return (
    <div className="engine-pills" role="group" aria-label="Helper programs">
      {pills.map((p) => {
        const wait = !p.ok && starting.has(p.id);
        return (
          <span key={p.id} className={`engine-pill${p.ok ? " ok" : wait ? " wait" : ""}`} title={`${p.id === "ollama" ? "Translates your pages and powers chat and naming" : "Reads the text on your pages"}. ${p.detail}`}>
            <span className="eng-dot" aria-hidden="true" />
            <span className="eng-name">{p.name}</span>
            <span className="eng-state">{p.ok ? "ready" : wait ? "starting…" : failed.has(p.id) ? "did not start" : "off"}</span>
            {!p.ok && !wait && <button type="button" className="eng-start" aria-label={`Start ${p.name}`} onClick={() => start(p.id)} title={`Start ${p.name}`}>{failed.has(p.id) ? "Retry" : "Start"}</button>}
          </span>
        );
      })}
    </div>
  );
}
