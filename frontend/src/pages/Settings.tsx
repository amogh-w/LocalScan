import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Activity, ChevronLeft, CircleCheck, CircleX, Globe, Image as ImageIcon, Languages, Palette, ScanText, type LucideIcon } from "lucide-react";
import { api, type Settings } from "../api";
import AppearancePicker from "../components/AppearancePicker";
import ImageSettings from "../components/ImageSettings";
import { ServiceRow, ServiceState, useServices } from "../components/Services";
import { Select } from "../components/kit";

const OCR_LABELS: Record<string, string> = {
  paddle_http: "PaddleOCR (GPU, separate process)",
  rapid: "RapidOCR (built in, GPU via DirectML)",
};

type SectionId = "services" | "languages" | "translation" | "reading" | "images" | "appearance";

const SECTIONS: { id: SectionId; label: string; icon: LucideIcon; blurb: string }[] = [
  { id: "services", label: "Services", icon: Activity, blurb: "The helper programs do the heavy work on this PC. Nothing starts by itself: start what you need." },
  { id: "languages", label: "Languages", icon: Globe, blurb: "What your letters are written in, and what you read them in." },
  { id: "translation", label: "Translation", icon: Languages, blurb: "The models that translate your letters and name them." },
  { id: "reading", label: "Reading pages", icon: ScanText, blurb: "The OCR engine that turns a photo into text." },
  { id: "images", label: "Photos & PDFs", icon: ImageIcon, blurb: "How sharp photos, cleaned pages and PDFs are, against how big the files get." },
  { id: "appearance", label: "Appearance", icon: Palette, blurb: "Look and size of the app. Saved on this device." },
];

/** One setting: its name and what it does on the left, the control on the right (below it when `wide`). */
function Row({ title, hint, wide, children }: { title: string; hint?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`set-row${wide ? " wide" : ""}`}>
      <span className="set-row-text">
        <span className="set-row-title">{title}</span>
        {hint && <span className="muted small">{hint}</span>}
      </span>
      <span className="set-row-ctl">{children}</span>
    </label>
  );
}

export default function SettingsPage({ section }: { section?: string }) {
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const onError = useCallback((m: string | null) => setError(m), []);
  const services = useServices(onError);

  useEffect(() => {
    api.getSettings().then(setS).catch((e) => setError(e.message));
  }, []);

  const save = async (patch: Parameters<typeof api.putSettings>[0]) => {
    try {
      setError(null);
      setS(await api.putSettings(patch));
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const current = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];
  const byId = (id: string) => services.list?.find((x) => x.id === id);
  /** The helper a section depends on, so the nav can say whether it is running. */
  const helper = (id: SectionId) => byId(id === "translation" ? "ollama" : id === "reading" && s ? s.ocr : "");

  /** A quiet line on a pane whose helper is off, pointing at where it is started. */
  const needs = (id: string) => {
    const svc = byId(id);
    return svc && svc.state !== "running" ? (
      <p className="set-note">
        <ServiceState state={svc.state} /> <a href="#/settings/services">Start {svc.name} under Services</a>
      </p>
    ) : null;
  };

  const model = (m: string) => <option key={m} value={m}>{m}</option>;

  return (
    <div className="screen set-screen">
      <header className="app-bar">
        <a className="btn btn-plain" href="#/" aria-label="Back" title="Back">
          <ChevronLeft /> <span className="bar-label">Library</span>
        </a>
        <div className="bar-title">Settings</div>
        <span className={`dot-state s-done set-saved${saved ? " on" : ""}`} role="status">{saved ? "Saved" : ""}</span>
      </header>

      <div className="set">
        <nav className="set-nav" aria-label="Settings sections">
          {SECTIONS.map((x) => {
            const svc = helper(x.id);
            return (
              <a key={x.id} href={`#/settings/${x.id}`} className="set-nav-item" aria-current={x.id === current.id ? "page" : undefined}>
                <x.icon />
                <span className="set-nav-label">{x.label}</span>
                {svc && <ServiceState state={svc.state} />}
              </a>
            );
          })}
        </nav>

        <main className="set-pane">
          <header className="set-head">
            <h1>{current.label}</h1>
            <p className="muted">{current.blurb}</p>
          </header>
          {error && <div className="alert tone-danger" role="alert"><CircleX className="size-5 shrink-0" />{error}</div>}

          {current.id === "services" && (
            services.list === null
              ? [0, 1, 2].map((i) => <div key={i} className="skel service-skel" aria-hidden="true" />)
              : services.list.map((svc) => <ServiceRow key={svc.id} svc={svc} services={services} />)
          )}

          {current.id === "appearance" && <AppearancePicker />}

          {current.id !== "services" && current.id !== "appearance" && !s && (
            <div className="skel service-skel" aria-hidden="true" />
          )}

          {s && current.id === "languages" && (
            <>
              <div className="set-row wide">
                <div className="set-row-text">
                  <h3 id="scan-lang">Scan languages</h3>
                  <p className="muted small">Pick all that appear in your letters.</p>
                </div>
                <div className="set-row-ctl">
                  <div className="lang-chips" role="group" aria-labelledby="scan-lang">
                    {s.languages.map((l) => {
                      const on = s.scan_languages.includes(l.code);
                      const only = on && s.scan_languages.length === 1;
                      return (
                        <button key={l.code} className="chip" aria-pressed={on} disabled={only}
                          title={only ? "At least one scan language is needed" : undefined}
                          onClick={() => save({ scan_languages: on ? s.scan_languages.filter((c) => c !== l.code) : [...s.scan_languages, l.code] })}>
                          {on && <CircleCheck />} {l.native === l.name ? l.name : `${l.name} (${l.native})`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <Row title="Translate to" hint="Applies to everything: reading the letters, translating, and AI names. Translations you already have stay saved for each language pair.">
                <Select value={s.translate_to} onChange={(e) => save({ translate_to: e.target.value })}>
                  {s.languages.map((l) => (
                    <option key={l.code} value={l.code} disabled={s.scan_languages.length === 1 && s.scan_languages[0] === l.code}>
                      {l.native === l.name ? l.name : `${l.name} (${l.native})`}
                    </option>
                  ))}
                </Select>
              </Row>
            </>
          )}

          {s && current.id === "translation" && (
            <>
              {needs("ollama")}
              <Row title="Translation model" hint="The model that translates your letters.">
                <Select value={s.ollama_model} onChange={(e) => save({ ollama_model: e.target.value })}>
                  <option value="">First installed model{s.ollama_models[0] ? ` (${s.ollama_models[0]})` : ""}</option>
                  {s.ollama_models.map(model)}
                </Select>
              </Row>
              <Row title="Model for names and sorting" hint="TranslateGemma only translates, so the AI name and Sort with AI need a general model here (for example qwen3.5:4b).">
                <Select value={s.ollama_chat_model} onChange={(e) => save({ ollama_chat_model: e.target.value })}>
                  <option value="">Same as the translation model</option>
                  {s.ollama_models.map(model)}
                </Select>
              </Row>
              {s.ollama_error && <p className="error small">Can't list models: {s.ollama_error}</p>}
              <Row title="Ollama address" hint="Where Ollama listens. Change it only if you run it somewhere else.">
                <input className="field" defaultValue={s.ollama_url} onBlur={(e) => e.target.value !== s.ollama_url && save({ ollama_url: e.target.value })} />
              </Row>
            </>
          )}

          {s && current.id === "reading" && (
            <>
              {needs(s.ocr)}
              <Row title="Engine" hint={s.ocr === "rapid"
                ? "PaddleOCR's models run inside the app on the GPU through DirectML (no CUDA), or on the CPU if no GPU is usable."
                : "PaddleOCR runs on the GPU in its own process."}>
                <Select value={s.ocr} onChange={(e) => save({ ocr_engine: e.target.value })}>
                  {s.ocr_engines.map((e) => <option key={e} value={e}>{OCR_LABELS[e] ?? e}</option>)}
                </Select>
              </Row>
              {s.ocr === "paddle_http" && (
                <Row title="Endpoint address" hint={<>The request format is set in <code>config.toml</code> (<code>ocr.paddle_http.request</code>).</>}>
                  <input className="field" defaultValue={s.paddle_url} onBlur={(e) => e.target.value !== s.paddle_url && save({ paddle_url: e.target.value })} />
                </Row>
              )}
            </>
          )}

          {s && current.id === "images" && <ImageSettings s={s} save={save} />}
        </main>
      </div>
    </div>
  );
}
