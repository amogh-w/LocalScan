import { useState } from "react";
import { Copy, Ellipsis, Languages, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { api, type Doc, type Page, type PageTranslation } from "../api";
import ContextMenu from "./ContextMenu";
import ProgressCard from "./ProgressCard";
import { AsyncButton, PdfLinks, StatusBadge } from "./common";
import { toast, tone } from "./kit";

interface Props {
  doc: Doc;
  page: Page | null; // the open page, for "This page"
  index: number;
  tstat: Record<string, PageTranslation>;
  busy: boolean;
  onGoTo: (index: number) => void;
  onTranslateAll: (again: boolean) => unknown;
  onTranslatePage: (page: Page, again: boolean) => unknown;
  onRemovePage: (page: Page) => unknown;
  onRemoveAll: () => unknown;
}

// A page is done when its text was read and every paragraph has a translation (a page with no text is done).
const pageDone = (s?: PageTranslation) => !!s && s.read && s.done === s.total;
const fullyTranslated = (s?: PageTranslation) => !!s && s.read && s.total > 0 && s.done === s.total;

/** A page worth a second look: a small photo, or a quarter or more of its lines were too hard for the OCR to read. */
export const UNSURE_SHARE = 0.25;
export const hardToRead = (s?: PageTranslation) =>
  !!s && !!s.read && (!!s.low_res || (s.lines ?? 0) > 0 && (s.unsure ?? 0) / (s.lines ?? 1) >= UNSURE_SHARE);

function qualityNote(s: PageTranslation): string {
  const parts: string[] = [];
  if (s.low_res) parts.push("This photo is small, so fine print may not be read.");
  if ((s.unsure ?? 0) > 0 && (s.lines ?? 0) > 0) parts.push(`${s.unsure} of ${s.lines} lines were hard to read and are left as photographed.`);
  return `${parts.join(" ")} A closer, sharper photo translates better.`;
}

/** The translation state in words that agree with the page counts (the PDF job's own status only while it works). */
function TranslateBadge({ doc, done, working }: { doc: Doc; done: number; working: boolean }) {
  const total = doc.pages.length;
  if (working || doc.status === "error") return <StatusBadge doc={doc} />;
  if (done === 0) return <span className="badge badge-outline">Not started</span>;
  const all = done === total;
  return (
    <span className="badge badge-tint" style={tone(all ? "green" : "yellow")}>
      {all ? (total === 1 ? "Translated" : `All ${total} translated`) : `${done} of ${total} translated`}
    </span>
  );
}

export async function copyText(get: () => Promise<{ text: string }>, what: string) {
  try {
    const { text } = await get();
    await navigator.clipboard.writeText(text);
    toast(`Copied ${what} (${text.length.toLocaleString()} characters)`, "success");
  } catch {
    toast("Could not copy: translate the page first", "error");
  }
}

/** Everything about translating this document: the one main action, progress per page, and the PDFs. */
export default function TranslatePanel({ doc, page, index, tstat, busy, onGoTo, onTranslateAll, onTranslatePage, onRemovePage, onRemoveAll }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const stat = page ? tstat[page.id] : undefined;
  const doneCount = doc.pages.filter((p) => pageDone(tstat[p.id])).length;
  const remaining = doc.pages.length - doneCount;
  const thisDone = fullyTranslated(stat);
  const anyDone = doc.pages.some((p) => (tstat[p.id]?.done ?? 0) > 0);
  const doubtful = doc.pages.some((p) => hardToRead(tstat[p.id]));

  return (
    <section className="opt-group">
      <div className="opt-head">
        <h3 className="with-icon"><Languages /> Translate</h3>
        <TranslateBadge doc={doc} done={doneCount} working={busy} />
        <button className="btn btn-icon btn-sm btn-plain ml-auto" aria-haspopup="menu" aria-label="More translation actions"
          title="Copy the text, translate again, or remove translations"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right - 240, y: r.bottom + 4 });
          }}>
          <Ellipsis />
        </button>
      </div>
      {doc.status === "error" && <p className="error small">{doc.error}</p>}
      {busy ? (doc.progress ? (
        <ProgressCard title={doc.progress.step} detail={doc.progress.detail} percent={doc.progress.percent}
          step={doc.progress.stage ? `Step ${doc.progress.stage} of ${doc.progress.stages}` : undefined}
          elapsed={doc.progress.elapsed} />
      ) : (
        <ProgressCard title={doc.status === "queued" ? "Waiting for its turn" : "Starting"}
          detail={doc.status === "queued" ? "Another document is being processed first" : undefined} />
      )) : (
        <div className="bar" role="progressbar" aria-label="Translated pages" aria-valuemin={0} aria-valuemax={doc.pages.length} aria-valuenow={doneCount}>
          <i style={{ "--v": doc.pages.length ? doneCount / doc.pages.length : 0 } as React.CSSProperties} />
        </div>
      )}

      {(remaining > 0 || doc.status !== "done") && (
        <AsyncButton className="btn btn-filled" disabled={busy} icon={<Languages />} onClick={() => onTranslateAll(false)}
          title="Translate the pages that are not done yet, then make the three PDFs">
          {remaining === 0 ? "Make the PDFs"
            : doneCount === 0 ? `Translate all ${doc.pages.length} page${doc.pages.length === 1 ? "" : "s"}`
            : `Translate remaining (${remaining})`}
        </AsyncButton>
      )}

      <div className="translate-part">
        <div className="page-dots" role="group" aria-label="Pages: green is translated, amber needs a look">
          {doc.pages.map((p, i) => {
            const done = pageDone(tstat[p.id]);
            const warn = hardToRead(tstat[p.id]);
            return (
              <button key={p.id} type="button" onClick={() => onGoTo(i)}
                className={`page-dot${done ? " on" : ""}${warn ? " warn" : ""}${p.id === page?.id ? " cur" : ""}`}
                title={`Page ${i + 1}: ${done ? "translated" : "not translated yet"}${warn ? ", hard to read" : ""}`}>
                {i + 1}
              </button>
            );
          })}
        </div>
        <p className="muted small dots-key">
          <span className="key-sq on" /> translated{doubtful && <> <span className="key-sq warn" /> hard to read</>} <span className="key-sq cur" /> open
        </p>
        {page && (
          <div className="page-box">
            <div className="translate-line">
              <span className="small">
                <b>Page {index + 1}</b>{" "}
                <span className={`badge ${thisDone ? "badge-tint" : "badge-outline"}`} style={thisDone ? tone("green") : undefined}>
                  {thisDone ? "Translated" : stat && stat.done > 0 ? "Partly translated" : "Not translated"}
                </span>
              </span>
            </div>
            {stat && hardToRead(stat) && (
              <div className="alert tone-yellow small" role="note"><TriangleAlert /><span>{qualityNote(stat)}</span></div>
            )}
            <div className="translate-line">
              <AsyncButton className={`btn btn-sm ${thisDone ? "btn-gray" : "btn-tinted"}`} disabled={busy}
                icon={thisDone ? <RefreshCw /> : <Languages />} onClick={() => onTranslatePage(page, thisDone)}
                title={thisDone ? "Translate this page again" : "Translate only this page"}>
                {thisDone ? "Translate again" : "Translate this page"}
              </AsyncButton>
              <button type="button" className="btn btn-sm btn-gray" disabled={!stat?.done}
                title="Copy this page's translated text" onClick={() => copyText(() => api.pageText(doc.id, page.id), `page ${index + 1}`)}>
                <Copy /> Copy text
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="pdf-box">
        <PdfLinks doc={doc} disabled={doc.status !== "done"} />
        {doc.status !== "done" && (
          <p className="muted small">
            {remaining > 0 ? `PDFs unlock when all ${doc.pages.length} pages are translated (${remaining} to go).` : "Press Make the PDFs above to build them."}
          </p>
        )}
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
          { label: "Copy this page's text", icon: <Copy />, disabled: !page || !stat?.done, onSelect: () => page && copyText(() => api.pageText(doc.id, page.id), `page ${index + 1}`) },
          { label: "Copy the text of all pages", icon: <Copy />, disabled: !anyDone, onSelect: () => copyText(() => api.docText(doc.id), "all pages") },
          { label: "Translate all pages again", icon: <RefreshCw />, disabled: busy, onSelect: () => onTranslateAll(true) },
          { label: "Remove translation of this page", icon: <Trash2 />, disabled: busy || !page || !stat?.done, onSelect: () => page && onRemovePage(page) },
          { label: "Remove all translations and PDFs", icon: <Trash2 />, danger: true, disabled: busy, onSelect: () => onRemoveAll() },
        ]} />
      )}
    </section>
  );
}
