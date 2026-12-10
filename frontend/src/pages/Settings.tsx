import { useEffect, useState } from "react";
import { ChevronLeft, CircleCheck, CircleX, Globe, Languages, ScanText } from "lucide-react";
import { api, type Settings } from "../api";
import AppearancePicker from "../components/AppearancePicker";
import ImageSettings from "../components/ImageSettings";
import Services from "../components/Services";
import { Select, tone } from "../components/kit";

const OCR_LABELS: Record<string, string> = {
  paddle_http: "PaddleOCR (GPU, separate process)",
  rapid: "RapidOCR (built in, GPU via DirectML)",
};

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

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

  return (
    <div className="screen">
      <header className="app-bar">
        <a className="btn btn-plain" href="#/" aria-label="Back" title="Back">
          <ChevronLeft /> <span className="bar-label">Library</span>
        </a>
        <div className="bar-title">Settings</div>
        {saved && (
          <span className="badge badge-tint" style={tone("green")}>
            <CircleCheck /> Saved
          </span>
        )}
      </header>
      <main className="content">
        <Services onError={setError} />
        {error && <div className="alert tone-danger" role="alert"><CircleX className="size-5 shrink-0" />{error}</div>}
        {s && (
          <>
            <section className="card stack">
              <h2 className="with-icon">
                <Globe /> Languages
              </h2>
              <div className="lang-pick">
                <span className="lang-label">Scan languages (pick all that appear in your letters)</span>
                <div className="lang-chips" role="group" aria-label="Scan languages">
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
              <label className="labelled">
                Translate to
                <Select value={s.translate_to} onChange={(e) => save({ translate_to: e.target.value })}>
                  {s.languages.map((l) => (
                    <option key={l.code} value={l.code} disabled={s.scan_languages.length === 1 && s.scan_languages[0] === l.code}>
                      {l.native === l.name ? l.name : `${l.name} (${l.native})`}
                    </option>
                  ))}
                </Select>
              </label>
              <p className="muted small">
                Applies to everything: reading the letters, translating, and AI names. Translations you already have
                stay saved for each language pair.
              </p>
            </section>

            <section className="card stack">
              <h2 className="with-icon">
                <Languages /> Translation (Ollama)
              </h2>
              <label className="labelled">
                Model
                <Select value={s.ollama_model} onChange={(e) => save({ ollama_model: e.target.value })}>
                  <option value="">First installed model{s.ollama_models[0] ? ` (${s.ollama_models[0]})` : ""}</option>
                  {s.ollama_models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="labelled">
                Model for AI names and sorting
                <Select value={s.ollama_chat_model} onChange={(e) => save({ ollama_chat_model: e.target.value })}>
                  <option value="">Same as the translation model</option>
                  {s.ollama_models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </label>
              <p className="muted small">
                TranslateGemma only translates, so the AI name and Sort with AI need a general model here (for example qwen3.5:4b).
              </p>
              {s.ollama_error && <p className="error small">Can't list models: {s.ollama_error}</p>}
              <label className="labelled">
                Ollama URL
                <input className="field" defaultValue={s.ollama_url} onBlur={(e) => e.target.value !== s.ollama_url && save({ ollama_url: e.target.value })} />
              </label>
            </section>

            <ImageSettings s={s} save={save} />

            <section className="card stack">
              <h2 className="with-icon">
                <ScanText /> OCR
              </h2>
              <label className="labelled">
                Engine
                <Select value={s.ocr} onChange={(e) => save({ ocr_engine: e.target.value })}>
                  {s.ocr_engines.map((e) => (
                    <option key={e} value={e}>
                      {OCR_LABELS[e] ?? e}
                    </option>
                  ))}
                </Select>
              </label>
              {s.ocr === "paddle_http" && (
                <>
                  <label className="labelled">
                    Endpoint URL
                    <input className="field" defaultValue={s.paddle_url} onBlur={(e) => e.target.value !== s.paddle_url && save({ paddle_url: e.target.value })} />
                  </label>
                  <p className="muted small">
                    PaddleOCR runs on the GPU in its own process. Start it under Services above. The request format is set
                    in <code>config.toml</code> (<code>ocr.paddle_http.request</code>).
                  </p>
                </>
              )}
              {s.ocr === "rapid" && (
                <p className="muted small">PaddleOCR's models run inside the app on the GPU through DirectML (no CUDA), or on the CPU if no GPU is usable. Start it under Services above.</p>
              )}
            </section>
          </>
        )}

        <AppearancePicker />
      </main>
    </div>
  );
}
