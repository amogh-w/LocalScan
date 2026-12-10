import QRCode from "qrcode";
import {
  Camera, FileText, FileUp, Files, Folder, FolderInput, Inbox, Languages, Menu, MessageSquare, Pencil, Plus, RotateCcw, Settings, Smartphone, Sparkles, Square,
  Search, SquareCheck, Tag as TagIcon, Trash2, X, CircleX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, flattenFolders, previewUrl, type Doc, type Folder as FolderT, type LibraryView, type SearchHit, type Tag } from "../api";
import { AiRenameButton, AiSuggestion, useAiRename } from "../components/AiRename";
import NameEditor from "../components/NameEditor";
import Sidebar, { DOC_DRAG_TYPE } from "../components/Sidebar";
import { ask, tone } from "../components/kit";
import TagChip from "../components/TagChip";
import { AsyncButton, PdfLinks, StatusBadge } from "../components/common";

const isPhone = matchMedia("(pointer: coarse)").matches;

function inView(d: Doc, v: LibraryView) {
  if (v.kind === "unfiled") return !d.folder_id;
  if (v.kind === "folder") return d.folder_id === v.id;
  if (v.kind === "trash") return false;
  if (v.kind === "tag") return d.tags.some((t) => t.id === v.id);
  return true;
}

const CASE_COLORS = ["peach", "teal", "blue", "green"];

export default function Library({ view }: { view: LibraryView }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [trashed, setTrashed] = useState<Doc[]>([]);
  const [folders, setFolders] = useState<FolderT[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{ url: string; svg: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null); // null while there is no search or it is running

  const loadLibrary = useCallback(async () => {
    try {
      const [d, f, t, bin] = await Promise.all([api.listDocs(), api.listFolders(), api.listTags(), api.listDocs({ kind: "trash" })]);
      setDocs(d);
      setTrashed(bin);
      setFolders(f);
      setTags(t.tags);
      setColors(t.colors);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    loadLibrary();
    const t = setInterval(loadLibrary, 3000);
    return () => clearInterval(t);
  }, [loadLibrary]);

  useEffect(() => {
    setSelected(new Set());
    setDrawer(false);
    setQuery("");
  }, [view.kind, "id" in view ? view.id : ""]);

  // Search the text of the documents in this view (meaning and word fragments), a moment after typing stops.
  const q = query.trim();
  useEffect(() => {
    setHits(null);
    if (q.length < 2 || view.kind === "trash") return;
    let stale = false;
    const t = setTimeout(() => {
      api.search(q, view).then((r) => !stale && setHits(r)).catch((e) => !stale && (setError(e instanceof Error ? e.message : String(e)), setHits([])));
    }, 400);
    return () => (stale = true, clearTimeout(t));
  }, [q, view.kind, "id" in view ? view.id : ""]); // eslint-disable-line react-hooks/exhaustive-deps
  const searching = q.length >= 2 && view.kind !== "trash";

  useEffect(() => {
    if (isPhone) return;
    api.serverInfo().then(async ({ lan_url, dev_url }) => {
      // While the Vite dev server runs the phone gets it (hot reload), whichever port this page was opened on.
      const url = new URL(dev_url ?? lan_url);
      const svg = await QRCode.toString(url.origin, { type: "svg", margin: 1 });
      setQr({ url: url.origin, svg });
    });
  }, []);

  // Scans with pages come first; drafts with no pages yet go to the end so the first row is real documents.
  const shown = useMemo(() => {
    if (view.kind === "trash") return trashed;
    const list = (docs ?? []).filter((d) => inView(d, view));
    return [...list.filter((d) => d.pages.length), ...list.filter((d) => !d.pages.length)];
  }, [docs, trashed, view]);
  const folderName = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await loadLibrary();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const newScan = async () => {
    const doc = await api.createDoc();
    if (view.kind === "folder") await api.moveDoc(doc.id, view.id); // new scans land in the open folder
    if (view.kind === "tag") await api.setDocTags(doc.id, [view.id]);
    location.hash = `#/doc/${doc.id}`;
  };

  const pdfInput = useRef<HTMLInputElement>(null);
  const importHere = async (file: File | undefined) => {
    if (!file) return;
    try {
      const doc = await api.createDoc();
      if (view.kind === "folder") await api.moveDoc(doc.id, view.id);
      await api.importPdf(doc.id, file);
      location.hash = `#/doc/${doc.id}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const [chatCount, setChatCount] = useState<number | null>(null);
  useEffect(() => {
    api.listChats().then((c) => setChatCount(c.length)).catch(() => setChatCount(null));
  }, []);
  const recent = useMemo(() => (docs ?? []).filter((d) => d.pages.length).sort((x, y) => y.created - x.created).slice(0, 8), [docs]);

  const ids = [...selected];
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const title =
    view.kind === "all" ? { icon: <Files />, text: "All documents" }
    : view.kind === "unfiled" ? { icon: <Inbox />, text: "Unfiled" }
    : view.kind === "trash" ? { icon: <Trash2 />, text: "Trash" }
    : view.kind === "folder" ? { icon: <Folder />, text: folderName.get(view.id) ?? "Folder" }
    : { icon: <TagIcon />, text: tags.find((t) => t.id === view.id)?.name ?? "Tag" };

  return (
    <div className="screen lib-screen">
      <header className="app-bar">
        <button className="btn btn-icon btn-plain menu-btn" onClick={() => setDrawer(!drawer)} aria-label="Folders and tags" title="Folders and tags">
          <Menu />
        </button>
        <h1>Local Scan</h1>
        <a className="btn btn-plain" href="#/chat" title="Chat with documents">
          <MessageSquare /> <span className="bar-label">Chat</span>
        </a>
        <a className="btn btn-plain" href="#/settings" title="Settings">
          <Settings /> <span className="bar-label">Settings</span>
        </a>
      </header>

      <div className={`lib${drawer ? " drawer-open" : ""}`}>
        <div className="drawer-backdrop" onClick={() => setDrawer(false)} />
        <aside className="lib-side">
          <Sidebar view={view} folders={folders} tags={tags} colors={colors} total={docs?.length ?? 0}
            unfiled={(docs ?? []).filter((d) => !d.folder_id).length} trashed={trashed.length} onChanged={loadLibrary} onError={setError}
            onDropDocs={(folderId, dropped) => act(() => api.bulk(dropped, "move", { folder_id: folderId }))} />
          {qr && (
            <details className="qr-card">
              <summary className="with-icon">
                <Smartphone /> Scan from your phone
              </summary>
              <div className="qr latte" dangerouslySetInnerHTML={{ __html: qr.svg }} />
              <p className="muted small">
                Same Wi-Fi, open <code>{qr.url}</code>
              </p>
            </details>
          )}
        </aside>

        <main className="lib-main">
          <div className="lib-head">
            <h2 className="with-icon lib-title">
              {title.icon} {title.text} <span className="muted small">{shown.length}</span>
            </h2>
            {view.kind !== "trash" && (
              <div className="lib-search">
                <Search />
                <input className="field" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                  placeholder="Search the text of your documents" aria-label="Search the text of your documents" maxLength={200} />
                {query && (
                  <button type="button" className="btn btn-icon btn-plain btn-sm search-clear" onClick={() => setQuery("")}
                    aria-label="Clear search" title="Clear search"><X /></button>
                )}
              </div>
            )}
            {view.kind === "trash" ? (
              <AsyncButton className="btn btn-danger-tinted" disabled={!trashed.length} icon={<Trash2 />}
                onClick={async () => await ask({
                  title: `Delete ${trashed.length} document${trashed.length === 1 ? "" : "s"} for good?`,
                  text: "This cannot be undone.", ok: "Empty trash", icon: "trash-2", danger: true,
                }) && act(() => api.emptyTrash())}>
                Empty trash
              </AsyncButton>
            ) : (
              view.kind !== "all" && (
                <AsyncButton className="btn btn-filled" onClick={newScan} icon={<Plus />}>
                  New scan
                </AsyncButton>
              )
            )}
          </div>

          {error && <div className="alert tone-danger" role="alert"><CircleX className="size-5 shrink-0" />{error}</div>}
          {view.kind === "all" && !searching && (
            <>
              <div className="lib-actions">
                <AsyncButton className="btn btn-filled lib-scan" onClick={newScan} icon={<Camera />}>Scan a letter</AsyncButton>
                <button type="button" className="btn btn-gray" onClick={() => pdfInput.current?.click()}><FileUp /> Import PDF</button>
                <a className="btn btn-gray" href="#/chat"><MessageSquare /> Ask your documents</a>
                <input ref={pdfInput} type="file" accept="application/pdf" hidden
                  onChange={(e) => (importHere(e.target.files?.[0]), (e.target.value = ""))} />
              </div>
              {recent.length > 0 && (
                <section aria-label="Recent scans">
                  <h2 className="lib-sub">Recent scans</h2>
                  <ul className="recent">
                    {recent.map((d) => (
                      <li key={d.id}>
                        <a className="recent-item" href={`#/doc/${d.id}`} title={d.name}>
                          <span className="stack">
                            {[1, 2].map((n) => d.pages[n]
                              ? <img key={n} className={`behind b${n}`} src={previewUrl(d.id, d.pages[n], 320)} alt="" loading="lazy" draggable={false} />
                              : <span key={n} className={`behind blank b${n}`} aria-hidden="true" />)}
                            <img className="front" src={previewUrl(d.id, d.pages[0], 560)} alt="" loading="lazy" draggable={false} />
                          </span>
                          <span className="recent-name">{d.name}</span>
                          <span className={`dot-state s-${d.status}`}>{d.status === "done" ? "Translated" : d.status === "error" ? "Needs a look" : d.status === "draft" ? "Ready to translate" : "In progress"}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section aria-label="Your case">
                <h2 className="lib-sub">Your case</h2>
                <ul className="case-row">
                  {folders.filter((f) => !f.parent_id).slice(0, 4).map((f, i) => (
                    <li key={f.id}>
                      <a className="case-item" style={{ "--c": `var(--ctp-${CASE_COLORS[i % CASE_COLORS.length]})` } as React.CSSProperties} href={`#/folder/${f.id}`}>
                        <Folder /><span>{f.name}</span><b>{f.count}</b>
                      </a>
                    </li>
                  ))}
                  <li><a className="case-item" style={{ "--c": "var(--ctp-mauve)" } as React.CSSProperties} href="#/chat"><MessageSquare /><span>Saved chats</span><b>{chatCount ?? ""}</b></a></li>
                  <li><a className="case-item" style={{ "--c": "var(--ctp-overlay1)" } as React.CSSProperties} href="#/trash"><Trash2 /><span>Trash</span><b>{trashed.length}</b></a></li>
                </ul>
              </section>
            </>
          )}
          {view.kind === "trash" && shown.length > 0 && (
            <p className="muted small">Documents in the trash are deleted for good after 30 days.</p>
          )}
          {docs && shown.length === 0 && view.kind === "trash" && (
            <div className="empty-state lib-empty">
              <Trash2 />
              <p>The trash is empty.</p>
            </div>
          )}
          {docs && shown.length === 0 && view.kind !== "trash" && (
            <div className="empty-state lib-empty">
              {title.icon}
              <p>{docs.length === 0 ? "No documents yet. Start with New scan." : "Nothing here yet. Drag documents onto a folder to file them."}</p>
            </div>
          )}

          {searching && (
            <SearchResults hits={hits} q={q} />
          )}

          <ul className="doc-grid" hidden={searching}>
            {shown.map((d) => view.kind === "trash" ? (
              <TrashCard key={d.id} doc={d}
                onRestore={() => act(() => api.bulk([d.id], "restore"))}
                onPurge={async () => await ask({
                  title: `Delete "${d.name}" for good?`, text: "This cannot be undone.", ok: "Delete forever",
                  icon: "trash-2", danger: true,
                }) && act(() => api.bulk([d.id], "purge"))} />
            ) : (
              <DocCard key={d.id} doc={d} folderName={view.kind !== "folder" && d.folder_id ? folderName.get(d.folder_id) : undefined}
                selected={selected.has(d.id)} selecting={selected.size > 0} onToggle={() => toggle(d.id)}
                dragIds={selected.has(d.id) ? ids : [d.id]} onError={setError}
                onChange={(saved) => setDocs((all) => all && all.map((x) => (x.id === saved.id ? saved : x)))} />
            ))}
          </ul>
        </main>
      </div>

      {selected.size > 0 && (
        <BulkBar count={selected.size} folders={folders} tags={tags}
          onClear={() => setSelected(new Set())}
          onSelectAll={() => setSelected(new Set(shown.map((d) => d.id)))}
          onMove={(folderId) => act(() => api.bulk(ids, "move", { folder_id: folderId }))}
          onTag={(tagId) => act(() => api.bulk(ids, "tag", { tag_id: tagId }))}
          onDelete={async () => await ask({
            title: `Move ${ids.length} document${ids.length === 1 ? "" : "s"} to the trash?`,
            text: "You can restore them from the trash for 30 days.", ok: "Move to trash", icon: "trash-2", danger: true,
          }) && act(async () => {
            await api.bulk(ids, "delete");
            setSelected(new Set());
          })} />
      )}
    </div>
  );
}

/** What the search found: one row per document, with the page and the text around the match. */
function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const words = terms.filter((t) => t.length >= 3).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  // Odd positions of the split are the matches (the pattern is one capturing group), shown case-insensitively and inside longer words.
  return <>{text.split(new RegExp(`(${words.join("|")})`, "gi")).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

function SearchResults({ hits, q }: { hits: SearchHit[] | null; q: string }) {
  if (hits === null) return <p className="muted lib-searching" role="status">Searching... the first search reads every document, so it can take a moment.</p>;
  if (!hits.length) return <div className="empty-state lib-empty"><Search /><p>Nothing matches "{q}".</p></div>;
  return (
    <ul className="search-results" aria-label="Search results">
      {hits.map((h) => (
        <li key={h.doc_id}>
          <a className="search-hit" href={`#/doc/${h.doc_id}/${h.page}`}>
            <span className="hit-title">
              <FileText /> {h.name} <span className="badge badge-outline">page {h.page}</span>
              <span className="badge badge-tint" style={tone(h.match === "word" ? "green" : "yellow")}
                title={h.match === "word" ? "This page contains a word you searched for" : "No shared word: this page is about something similar"}>
                {h.match === "word" ? "word match" : "similar meaning"}
              </span>
            </span>
            <span className="hit-snippet"><Highlight text={h.snippet} terms={h.terms} /></span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function BulkBar(p: {
  count: number; folders: FolderT[]; tags: Tag[]; onClear: () => void; onSelectAll: () => void;
  onMove: (folderId: string | null) => void; onTag: (tagId: string) => void; onDelete: () => unknown;
}) {
  return (
    <div className="bulk-bar" role="toolbar" aria-label="Selected documents">
      <span className="bulk-count">{p.count} selected</span>
      <button className="btn btn-gray btn-sm" onClick={p.onSelectAll}>Select all</button>
      <label className="btn btn-gray btn-sm select-btn">
        <FolderInput /> Move to
        <select value="" onChange={(e) => e.target.value && p.onMove(e.target.value === "__none" ? null : e.target.value)}>
          <option value="" disabled>Move to…</option>
          <option value="__none">Unfiled</option>
          {flattenFolders(p.folders).map((f) => (
            <option key={f.id} value={f.id}>{"  ".repeat(f.depth) + f.name}</option>
          ))}
        </select>
      </label>
      <label className="btn btn-gray btn-sm select-btn">
        <TagIcon /> Add tag
        <select value="" onChange={(e) => e.target.value && p.onTag(e.target.value)} disabled={!p.tags.length}>
          <option value="" disabled>{p.tags.length ? "Add tag…" : "No tags yet"}</option>
          {p.tags.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
      </label>
      <AsyncButton className="btn btn-danger-tinted btn-sm" onClick={p.onDelete} icon={<Trash2 />}>
        Move to trash
      </AsyncButton>
      <button className="btn btn-icon btn-sm btn-plain" onClick={p.onClear} aria-label="Clear selection" title="Clear selection">
        <X />
      </button>
    </div>
  );
}

function TrashCard({ doc: d, onRestore, onPurge }: { doc: Doc; onRestore: () => unknown; onPurge: () => unknown }) {
  const first = d.pages[0];
  const left = Math.max(0, 30 - Math.floor((Date.now() / 1000 - (d.deleted_at ?? 0)) / 86400));
  return (
    <li className="tile card">
      <div className="tile-thumb">
        {first ? <img src={previewUrl(d.id, first, 640)} alt="" draggable={false} loading="lazy" />
          : <div className="tile-empty"><FileText /><span>No pages</span></div>}
      </div>
      <div className="tile-body">
        <span className="tile-title" title={d.name}>{d.name}</span>
        <div className="tile-meta">
          {d.pages.length} page{d.pages.length === 1 ? "" : "s"} · deleted for good in {left} day{left === 1 ? "" : "s"}
        </div>
      </div>
      <div className="tile-foot actions">
        <AsyncButton className="btn btn-gray btn-sm" onClick={onRestore} icon={<RotateCcw />}>Restore</AsyncButton>
        <AsyncButton className="btn btn-danger-tinted btn-sm" onClick={onPurge} icon={<Trash2 />}>Delete forever</AsyncButton>
      </div>
    </li>
  );
}

function DocCard({ doc: d, folderName, selected, selecting, onToggle, dragIds, onChange, onError }: {
  doc: Doc; folderName?: string; selected: boolean; selecting: boolean; onToggle: () => void; dragIds: string[];
  onChange: (doc: Doc) => void; onError: (m: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const ai = useAiRename(d, onChange, onError);
  const first = d.pages[0];
  const href = `#/doc/${d.id}`;
  // While selecting, clicking the card toggles it instead of opening it.
  const open = (e: React.MouseEvent) => {
    if (selecting) {
      e.preventDefault();
      onToggle();
    }
  };

  const rename = async (name: string) => {
    try {
      onChange(await api.renameDoc(d.id, name));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  // Documents that aren't finished get one clear next step instead of PDF buttons.
  const next =
    d.status === "draft" ? (d.pages.length ? { label: "Review & translate", icon: <Languages /> } : { label: "Add pages", icon: <Camera /> })
    : d.status === "error" ? { label: "Open to retry", icon: <Languages /> }
    : null;

  return (
    <li className={`tile card${first ? "" : " tile-no-pages"}${selected ? " selected" : ""}${selecting ? " selecting" : ""}`}
      draggable={!renaming}
      onDragStart={(e) => {
        e.dataTransfer.setData(DOC_DRAG_TYPE, JSON.stringify(dragIds));
        e.dataTransfer.effectAllowed = "move";
      }}>
      <div className="tile-thumb">
        <a href={href} onClick={open} draggable={false} tabIndex={-1} aria-label={`Open ${d.name}`}>
          {first ? (
            <img src={previewUrl(d.id, first, 640)} alt="" draggable={false} loading="lazy" />
          ) : (
            <div className="tile-empty">
              <FileText />
              <span>No pages yet</span>
            </div>
          )}
        </a>
        <button className="btn btn-icon btn-sm btn-gray select-box" onClick={onToggle} aria-pressed={selected}
          aria-label={selected ? `Deselect ${d.name}` : `Select ${d.name}`} title={selected ? "Deselect" : "Select"}>
          {selected ? <SquareCheck /> : <Square />}
        </button>
        {!renaming && (
          <div className="tile-actions">
            <AiRenameButton ai={ai} doc={d} />
            <button className="btn btn-icon btn-sm btn-gray" onClick={() => setRenaming(true)} aria-label={`Rename ${d.name}`} title="Rename">
              <Pencil />
            </button>
          </div>
        )}
      </div>

      <div className="tile-body">
        {renaming ? (
          <NameEditor value={d.name} autoFocus className="title-input tile-rename" label="Document name"
            onSave={rename} onDone={() => setRenaming(false)} />
        ) : (
          <a className="tile-title" href={href} onClick={open} draggable={false} title={d.name}>
            {d.name_source === "ai" && (
              <span className="ai-mark" title="Named by AI">
                <Sparkles />
              </span>
            )}
            {d.name}
          </a>
        )}
        <div className="tile-meta">
          {d.pages.length} page{d.pages.length === 1 ? "" : "s"} ·{" "}
          {new Date(d.created * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
        </div>
        <AiSuggestion ai={ai} />
        {(folderName || d.tags.length > 0) && (
          <div className="tile-tags">
            {folderName && (
              <span className="badge badge-outline">
                <Folder /> {folderName}
              </span>
            )}
            {d.tags.map((t) => (
              <TagChip key={t.id} tag={t} />
            ))}
          </div>
        )}
        {/* Finished documents show their PDFs and unstarted ones their next step; the badge is for in-between states. */}
        {(d.status === "queued" || d.status === "processing" || d.status === "error") && <StatusBadge doc={d} />}
      </div>

      {d.status === "done" ? (
        <div className="tile-foot">
          <PdfLinks doc={d} />
        </div>
      ) : (
        next && (
          <div className="tile-foot">
            <a className="btn btn-sm btn-tinted tile-cta" href={href}>
              {next.icon} {next.label}
            </a>
          </div>
        )
      )}
    </li>
  );
}
