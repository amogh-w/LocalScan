import { useState } from "react";
import { Copy, Ellipsis, Languages, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { api, type Doc, type Page, type PageTranslation } from "../api";
import ContextMenu from "./ContextMenu";
import ProgressCard from "./ProgressCard";
import { AsyncButton, PdfLinks, StatusBadge } from "./common";
import EnginePills from "./EnginePills";
import { ask, toast } from "./kit";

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
  if (doc.status === "error") return <StatusBadge doc={doc} />;
  if (working) return <span className="dot-state s-queued">{doc.status === "queued" ? "Waiting" : "Translating"}</span>;
  if (done === 0) return doc.status === "done"
    ? <span className="dot-state s-queued">Out of date, translate again</span>
    : <span className="dot-state s-off">Not started</span>;
  const all = done === total;
  return (
    <span className={`dot-state ${all ? "s-done" : "s-queued"}`}>
      {all ? (total === 1 ? "Translated" : `All ${total} translated`) : `${done} of ${total} translated`}
    </span>
  );
}

export async function copyText(get: () => Promise<{ text: string }>, what: string) {
  try {
    const { text } = await get();
    await navigator.clipboard.writeText(text);
    toast(`Copied ${what} (${text.length.toLocaleString()} characters)`, "success");
  } catch (e) {
    toast(e instanceof TypeError || (e instanceof DOMException && e.name === "NotAllowedError")
      ? "Could not copy. Allow clipboard access and try again."
      : "Translate the page first to copy its text.", "error");
  }
}

/** Everything about translating this document: the one main action, progress per page, and the PDFs. */
export default function TranslatePanel({ doc, page, index, tstat, busy, onTranslateAll, onTranslatePage, onRemovePage, onRemoveAll }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const stat = page ? tstat[page.id] : undefined;
  const doneCount = doc.pages.filter((p) => pageDone(tstat[p.id])).length;
  const remaining = doc.pages.length - doneCount;
  const thisDone = fullyTranslated(stat);
  const anyDone = doc.pages.some((p) => (tstat[p.id]?.done ?? 0) > 0);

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

      {!busy && (remaining > 0 || doc.status !== "done") && (
        <AsyncButton className="btn btn-filled" disabled={busy} icon={<Languages />} onClick={() => onTranslateAll(false)}
          title="Translate the pages that are not done yet, then make the three PDFs">
          {remaining === 0 ? "Make the PDFs"
            : doneCount === 0 ? `Translate all ${doc.pages.length} page${doc.pages.length === 1 ? "" : "s"}`
            : `Translate remaining (${remaining})`}
        </AsyncButton>
      )}

      {!busy && <div className="engine-need"><EnginePills onlyOff /></div>}

      {page && stat && hardToRead(stat) && (
        <div className="alert tone-yellow small" role="note"><TriangleAlert /><span>{qualityNote(stat)}</span></div>
      )}
      {page && !busy && (
        <div className="this-page">
          <span className="small muted">
            Page {index + 1}: <span className={`dot-state ${thisDone ? "s-done" : "s-off"}`}>
              {thisDone ? "Translated" : stat && stat.done > 0 ? "Partly translated" : "Not translated"}
            </span>
          </span>
          <AsyncButton className="btn btn-sm btn-plain" icon={thisDone ? <RefreshCw /> : <Languages />}
            title={thisDone ? "Translate this page again, replacing its translation" : "Translate only this page"}
            onClick={async () => {
              if (thisDone && !await ask({ title: `Translate page ${index + 1} again?`, text: "Its current translation is replaced.", ok: "Translate again", icon: "refresh-cw" })) return;
              await onTranslatePage(page, thisDone);
            }}>
            {thisDone ? "Translate again" : "Translate this page"}
          </AsyncButton>
        </div>
      )}

      {doc.status === "done" ? (
        <div className="pdf-box result">
          <h3>Your PDFs are ready</h3>
          <PdfLinks doc={doc} layout="stack" />
          <button type="button" className="btn btn-sm btn-plain self-start" disabled={!anyDone}
            onClick={() => copyText(() => api.docText(doc.id), "all pages")}><Copy /> Copy all text</button>
        </div>
      ) : (
        <p className="muted small pdf-wait">
          {busy ? "You can leave this page. Translating keeps going and the PDFs appear here when it is done."
            : remaining > 0 ? (doc.pages.length === 1 ? "The three PDFs appear here when this page is translated." : `The three PDFs appear here when all ${doc.pages.length} pages are translated (${remaining} to go).`) : "Press Make the PDFs above to build them."}
        </p>
      )}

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
