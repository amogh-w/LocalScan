import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, CircleX, Play, RefreshCw, ScrollText, Square } from "lucide-react";
import { api, type Health, type ServiceInfo } from "../api";
import { AsyncButton } from "./common";
import { ask } from "./kit";

type Check = { ok: boolean; detail: string };

/** Which part of /api/health describes which service: the OCR check belongs to the engine chosen in Settings. */
const checkOf = (id: string, h: Health | null): Check | undefined =>
  id === "ollama" ? h?.translator : id === h?.ocr.engine ? h?.ocr : undefined;

const STATE: Record<ServiceInfo["state"], { label: string; dot: string }> = {
  running: { label: "Running", dot: "done" },
  starting: { label: "Starting", dot: "queued" },
  stopped: { label: "Stopped", dot: "off" },
};

/** The state of a service as a dot and a word. */
export function ServiceState({ state }: { state: ServiceInfo["state"] }) {
  return <span className={`dot-state s-${STATE[state].dot}`}>{STATE[state].label}</span>;
}

/** The last lines of a service's log, refreshed while it is open. */
function Logs({ id }: { id: string }) {
  const [text, setText] = useState<string | null>(null);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.serviceLogs(id).then((r) => live && setText(r.text), () => {});
    load();
    const t = setInterval(load, 2000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [id]);
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight; // follow the end
  }, [text]);
  return (
    <pre ref={box} className="log" tabIndex={0} aria-label="Log">
      {text === null ? "Loading…" : text || "No log output yet."}
    </pre>
  );
}

/**
 * The helper services (Ollama, the OCR engines): their state, polled every two seconds, and the health check (which
 * asks a service to do a little work) on opening, after a start or stop, and on request. Nothing starts by itself.
 */
export function useServices(onError: (message: string | null) => void) {
  const [list, setList] = useState<ServiceInfo[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);
  const seen = useRef<Record<string, string>>({});

  const check = useCallback(() => {
    setChecking(true);
    api.health().then(setHealth).catch((e) => onError(e.message)).finally(() => setChecking(false));
  }, [onError]);

  useEffect(() => {
    let live = true;
    const load = () =>
      api.services().then((next) => {
        if (!live) return;
        setList(next);
        // a service that just came up or went down: its health has changed too
        if (next.some((s) => seen.current[s.id] && seen.current[s.id] !== s.state && s.state !== "starting")) check();
        seen.current = Object.fromEntries(next.map((s) => [s.id, s.state]));
      }, () => {});
    load();
    const t = setInterval(load, 2000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [check]);

  useEffect(check, [check]);

  const act = async (fn: () => Promise<ServiceInfo>) => {
    try {
      onError(null);
      const done = await fn();
      setList((all) => all && all.map((s) => (s.id === done.id ? done : s)));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  return { list, health, checking, check, act };
}

export type ServicesState = ReturnType<typeof useServices>;

/** One helper service as a settings row: what it is and whether it runs on the left, Start or Stop and Logs on the right. */
export function ServiceRow({ svc, services }: { svc: ServiceInfo; services: ServicesState }) {
  const [logs, setLogs] = useState(false);
  const { health, checking, check, act } = services;
  const c = checkOf(svc.id, health);
  return (
    <div className="set-row svc">
      <div className="set-row-text">
        <h3>{svc.name} <ServiceState state={svc.state} /></h3>
        {svc.detail && <p className="muted small">{svc.detail}</p>}
        {c && svc.state === "running" && (
          <p className={`small with-icon svc-check ${c.ok ? "ok" : "error"}`}>
            {c.ok ? <CircleCheck /> : <CircleX />} {c.detail}
          </p>
        )}
      </div>
      <div className="set-row-ctl svc-actions">
        {svc.state === "stopped" ? (
          <AsyncButton className="btn btn-sm btn-tinted" icon={<Play />} onClick={() => act(() => api.startService(svc.id))}>
            Start
          </AsyncButton>
        ) : (
          <AsyncButton className="btn btn-sm btn-danger-tinted" icon={<Square />}
            onClick={async () => await ask({
              title: `Stop ${svc.name}?`, text: "Translating or reading pages will not work until it is started again.",
              ok: "Stop", icon: "power", danger: true,
            }) && act(() => api.stopService(svc.id))}>
            Stop
          </AsyncButton>
        )}
        <button className="btn btn-sm btn-gray" aria-pressed={logs} onClick={() => setLogs(!logs)}>
          <ScrollText /> Logs
        </button>
        {svc.state === "running" && (
          <button className="btn btn-sm btn-plain btn-icon" onClick={check} disabled={checking}
            aria-label={`Check ${svc.name} again`} title="Check again">
            <RefreshCw className={checking ? "spin" : undefined} />
          </button>
        )}
      </div>
      {logs && <div className="svc-logs"><Logs id={svc.id} /></div>}
    </div>
  );
}
