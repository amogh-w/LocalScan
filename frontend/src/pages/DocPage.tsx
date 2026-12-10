import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera, ChevronLeft, ChevronRight, Copy, Ellipsis, Crop, FileUp, Keyboard, MessageSquare,
  Images, Languages, LayoutGrid, ListOrdered, LoaderCircle, Plus, 
  Check, FilePlus, Folder as FolderIcon, FolderInput, FolderOpen, Inbox, Split, Trash2, TriangleAlert, Undo2, X, type LucideIcon,
} from "lucide-react";
import { api, flattenFolders, imageUrl, prepareImage, previewUrl, translatedUrl, type Doc, type PageTranslation, type Folder, type Page, type Point } from "../api";
import ContextMenu, { type MenuItem } from "../components/ContextMenu";
import { Seg, ask } from "../components/kit";
import CornerEditor from "../components/CornerEditor";
import DocTitle from "../components/DocTitle";
import PageTools from "../components/PageTools";
import Organize from "../components/Organize";
import ProgressCard from "../components/ProgressCard";
import TranslatePanel, { copyText, hardToRead } from "../components/TranslatePanel";
import ZoomView from "../components/ZoomView";
import SortPages, { type SortResult } from "../components/SortPages";
import { AsyncButton } from "../components/common";

type Mode = "crop" | "preview" | "translated" | "compare";
const FIX: Mode[] = ["crop", "preview"];
const MODES: Mode[] = ["crop", "preview", "translated", "compare"];
const TOUCH = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches; // a phone or tablet: Take photo makes sense

const FULL: Point[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

// On narrow screens the three panels become tabs; on wide screens all three show side by side.
type Tab = "pages" | "page" | "options";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "pages", label: "Pages", icon: LayoutGrid },
  { id: "page", label: "Page", icon: Crop },
  { id: "options", label: "Document", icon: Languages },
];

/** `startPage` (1-based, from `#/doc/<id>/<page>`) opens that page, as a search result or a chat source does. */
export default function DocPage({ id, startPage }: { id: string; startPage?: number }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setModeState] = useState<Mode>(() => {
    const saved = localStorage.getItem("localscan_view");
    return MODES.includes(saved as Mode) ? (saved as Mode) : "crop";
  });
  const setMode = (m: Mode) => (localStorage.setItem("localscan_view", m), setModeState(m)); // the reading view sticks while you page through
  const [zoom, setZoom] = useState<string | null>(null);
  const [flash, setFlash] = useState(false); // hold C: the original on top of the translation
  const [keysOpen, setKeysOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [docMenu, setDocMenu] = useState<{ x: number; y: number } | null>(null);
  const shortcuts = useRef<{ go: (i: number) => void; index: number; count: number; translate: () => void; zoomPage: () => void } | undefined>(undefined);
  const [tstat, setTstat] = useState<Record<string, PageTranslation>>({}); // saved translation per page
  const [tab, setTab] = useState<Tab>("page");
  const [announce, setAnnounce] = useState(""); // read out by screen readers (page changes, started jobs)
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const camInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const lastFix = useRef<Mode>("crop"); // the view each group returns to
  const lastRead = useRef<Mode>("translated");
  const group = FIX.includes(mode) ? "fix" : "read";
  if (group === "fix") lastFix.current = mode; else lastRead.current = mode;
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sorting, setSorting] = useState<"split" | "order" | null>(null);
  const [sorted, setSorted] = useState<SortResult | null>(null);
  // Several pages can be picked (Ctrl/Cmd-click, Shift-click); the right-click menu acts on the picked pages.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[] } | null>(null);
  const [pagesMenu, setPagesMenu] = useState<{ x: number; y: number } | null>(null); // Sort / Fix order
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [moved, setMoved] = useState<{ doc: Doc; ids: string[]; positions: number[]; where: string } | null>(null);
  const dragFrom = useRef<number | null>(null);
  // Page edits are sent one at a time, in order; only the newest reply updates the screen.
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveSeq = useRef(0);

  const run = useCallback(async <T,>(fn: () => Promise<T>) => {
    try {
      setError(null);
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    run(() => api.getDoc(id).then(setDoc));
  }, [id, run]);
  useEffect(() => {
    document.title = doc ? `${doc.name} - Local Scan` : "Local Scan";
    return () => { document.title = "Local Scan"; };
  }, [doc?.name]);

  // Escape clears the picked pages (a hook, so it must stay above the early return below).
  useEffect(() => {
    if (!picked.size) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPicked(new Set());
      anchor.current = null;
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [picked.size]);

  // Keyboard: arrows turn pages, 1-4 pick the view, T translates, Z zooms, hold C flashes the original, ? lists them.
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.repeat && e.key.toLowerCase() === "c") return;
      if (document.querySelector("dialog[open], [role=menu]")) return; // a confirm or a menu is open: its keys, not ours
      const s = shortcuts.current;
      if (!s) return;
      const k = e.key;
      if (k === "ArrowRight" && s.index < s.count - 1) s.go(s.index + 1);
      else if (k === "ArrowLeft" && s.index > 0) s.go(s.index - 1);
      else if (k >= "1" && k <= "4") setMode(MODES[Number(k) - 1]);
      else if (k === "t" || k === "T") s.translate();
      else if (k === "z" || k === "Z") s.zoomPage();
      else if (k === "c" || k === "C") setFlash(true);
      else if (k === "?") setKeysOpen((o) => !o);
      else if (k === "Escape") setKeysOpen(false);
      else return;
      if (k.startsWith("Arrow") || k === "?") e.preventDefault();
    };
    const up = (e: KeyboardEvent) => (e.key === "c" || e.key === "C") && setFlash(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => (window.removeEventListener("keydown", down), window.removeEventListener("keyup", up));
  }, []);

  // Poll while the backend is working.
  const busy = doc?.status === "queued" || doc?.status === "processing";
  const remainingPages = doc ? doc.pages.filter((p) => !(tstat[p.id]?.read && tstat[p.id]?.done === tstat[p.id]?.total)).length : 0;
  const loadStatus = useCallback(() => api.translationStatus(id).then(setTstat).catch(() => {}), [id]);
  useEffect(() => {
    if (!busy) loadStatus(); // after every job, and on opening the document
  }, [busy, loadStatus, doc?.pages.length]);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => api.getDoc(id).then(setDoc).catch(() => {}), 1500);
    return () => clearInterval(t);
  }, [busy, id]);

  useEffect(() => {
    if (doc && (!selected || !doc.pages.some((p) => p.id === selected))) setSelected(doc.pages[(startPage ?? 1) - 1]?.id ?? doc.pages[0]?.id ?? null);
  }, [doc, selected]);

  const applied = (result: SortResult) => {
    setSorting(null);
    setSorted(result);
    setMoved(null);
    if (result.kind === "reorder") setDoc(result.doc);
  };

  const undoSort = () => run(async () => {
    if (!sorted) return;
    if (sorted.kind === "split") await api.bulk(sorted.docs.map((d) => d.id), "delete");
    else setDoc(await api.reorder(id, sorted.previous));
    setSorted(null);
  });

  const removeCopied = () => run(async () => {
    if (sorted?.kind !== "split" || !await ask({
      title: `Remove these ${sorted.copied.length} pages from this scan?`,
      text: "They stay in the new documents, and the removed copies go to the trash.", ok: "Remove", icon: "trash-2", danger: true,
    })) return;
    setDoc(await api.removePages(id, sorted.copied));
    setSorted({ ...sorted, removed: true });
  });

  if (!doc) {
    return (
      <div className="screen">
        <Header title="…" />
        {error && <p className="error content">{error}</p>}
      </div>
    );
  }

  const page = doc.pages.find((p) => p.id === selected) ?? null;
  const stat = page ? tstat[page.id] : undefined;
  const translatedPage = (s?: PageTranslation) => !!s && s.read && s.total > 0 && s.done === s.total;
  const index = page ? doc.pages.indexOf(page) : -1;

  const updatePage = (p: Page, patch: Partial<Pick<Page, "corners" | "rotation" | "filter">>) => {
    setDoc((d) => d && { ...d, status: d.status === "done" ? "draft" : d.status, pages: d.pages.map((q) => (q.id === p.id ? { ...q, ...patch } : q)) });
    const seq = ++saveSeq.current;
    saveQueue.current = saveQueue.current.then(() =>
      run(async () => {
        const saved = await api.patchPage(id, p.id, patch);
        if (seq === saveSeq.current) setDoc((d) => d && { ...d, pages: d.pages.map((q) => (q.id === p.id ? saved : q)) });
      }),
    );
    return saveQueue.current;
  };

  /** Translate every page and build the PDFs; again = ignore the saved translations and translate it all anew. */
  const translateAll = (again = false) =>
    run(async () => {
      await saveQueue.current; // never process before the last crop/filter change is stored
      setDoc(await api.process(id, again));
      setAnnounce("Translating started");
    });

  const translateThisPage = (p: Page, again = false) =>
    run(async () => {
      await saveQueue.current;
      setDoc(await api.translatePage(id, p.id, again));
      setMode("translated");
    });

  const removePageTranslation = async (p: Page) => {
    if (!await ask({
      title: `Remove the saved translation of page ${doc!.pages.indexOf(p) + 1}?`, ok: "Remove", icon: "trash-2", danger: true,
    })) return;
    await run(async () => {
      setDoc(await api.clearPageTranslation(id, p.id));
      await loadStatus();
    });
  };

  const removeAllTranslations = async () => {
    if (!await ask({
      title: "Remove all translations and PDFs?", text: "Your pages and photos stay.",
      ok: "Remove all", icon: "trash-2", danger: true,
    })) return;
    await run(async () => {
      setDoc(await api.clearTranslations(id));
      await loadStatus();
    });
  };

  const addPhotos = async (files: ArrayLike<File> | null) => {
    if (!files?.length) return;
    const list = Array.from(files);
    setUploading({ done: 0, total: list.length });
    await run(async () => {
      const cfg = await api.uploadConfig().catch(() => undefined); // the size limit chosen in Settings
      let last: Doc | null = null;
      for (let i = 0; i < list.length; i++) {
        last = await api.uploadPages(id, [await prepareImage(list[i], cfg)]);
        setDoc(last);
        setUploading({ done: i + 1, total: list.length });
      }
      if (last) setSelected(last.pages[last.pages.length - list.length]?.id ?? null);
      setMode("crop");
    });
    setUploading(null);
  };

  const importPdf = async (files: ArrayLike<File> | null) => {
    const f = files?.[0];
    if (!f) return;
    setUploading({ done: 0, total: 1 });
    await run(async () => setDoc(await api.importPdf(id, f)));
    setUploading(null);
  };

  const move = async (from: number, to: number) => {
    if (to < 0 || to >= doc.pages.length || from === to) return;
    const order = doc.pages.map((p) => p.id);
    const [m] = order.splice(from, 1);
    order.splice(to, 0, m);
    await run(async () => setDoc(await api.reorder(id, order)));
  };

  const removePage = async (p: Page) => {
    if (!await ask({ title: "Move this page to the trash?", ok: "Move to trash", icon: "trash-2", danger: true })) return;
    await run(async () => setDoc(await api.deletePage(id, p.id)));
  };

  const removeDoc = async () => {
    if (!await ask({
      title: `Move "${doc.name}" to the trash?`, text: "You can restore it from the trash for 30 days.",
      ok: "Move to trash", icon: "trash-2", danger: true,
    })) return;
    await run(async () => {
      await api.deleteDoc(id);
      location.hash = "#/";
    });
  };

  // --- picking pages and the right-click menu ---------------------------------------------------
  const clearPicked = () => {
    setPicked(new Set());
    anchor.current = null;
  };

  const clickThumb = (e: React.MouseEvent, p: Page) => {
    const from = anchor.current ?? selected; // a range starts at the last clicked page, else the open one
    if (e.shiftKey && from) {
      const ids = doc.pages.map((q) => q.id);
      const [a, b] = [ids.indexOf(from), ids.indexOf(p.id)].sort((m, n) => m - n);
      setPicked(new Set(ids.slice(a, b + 1)));
    } else if (e.ctrlKey || e.metaKey) {
      const next = new Set(picked);
      if (next.has(p.id)) next.delete(p.id);
      else next.add(p.id);
      setPicked(next);
      anchor.current = p.id;
    } else {
      clearPicked();
      anchor.current = p.id;
      openPage(p.id);
    }
  };

  /** The pages an action applies to, in document order: the picked pages, or just the one under the pointer. */
  const targets = (p: Page) => {
    const chosen = picked.has(p.id) ? picked : new Set([p.id]);
    if (!picked.has(p.id)) {
      setPicked(chosen);
      anchor.current = p.id;
    }
    return doc.pages.filter((q) => chosen.has(q.id)).map((q) => q.id);
  };

  const openMenu = (x: number, y: number, ids: string[]) => {
    if (busy) return;
    if (!folders) api.listFolders().then(setFolders).catch(() => setFolders([]));
    setMenu({ x, y, ids });
  };

  const movePagesTo = (ids: string[], folder: string | null | undefined, where: string) =>
    run(async () => {
      await saveQueue.current;
      const out = await api.movePages(id, ids, folder);
      setDoc(out.source);
      clearPicked();
      setSorted(null);
      setMoved({ doc: out.document, ids, positions: out.positions, where });
    });

  const undoMove = () => run(async () => {
    if (!moved) return;
    setDoc(await api.returnPages(id, moved.ids, moved.doc.id, moved.positions));
    setMoved(null);
  });

  const deletePages = async (ids: string[]) => {
    if (!await ask({
      title: `Move ${ids.length === 1 ? "this page" : `these ${ids.length} pages`} to the trash?`,
      ok: "Move to trash", icon: "trash-2", danger: true,
    })) return;
    await run(async () => {
      setDoc(await api.removePages(id, ids));
      clearPicked();
    });
  };

  const menuItems = (ids: string[]): MenuItem[] => {
    const many = ids.length > 1;
    const noun = many ? `${ids.length} pages` : "page";
    const tree = flattenFolders(folders ?? []);
    const list: MenuItem[] = [
      { label: `New scan from ${noun}`, icon: <FilePlus />, onSelect: () => movePagesTo(ids, undefined, "a new scan") },
      {
        label: "Move to folder", icon: <FolderInput />,
        children: [
          { label: "Same folder as this document", icon: <FolderOpen />, onSelect: () => movePagesTo(ids, undefined, "this document's folder") },
          { label: "Unfiled", icon: <Inbox />, onSelect: () => movePagesTo(ids, null, "Unfiled") },
          ...tree.map((f) => ({ label: f.name, depth: f.depth, icon: <FolderIcon />, onSelect: () => movePagesTo(ids, f.id, f.name) })),
          ...(folders && !tree.length ? [{ label: "No folders yet", disabled: true }] : []),
        ],
      },
      { label: many ? `Move ${ids.length} pages to the trash` : "Move page to the trash", icon: <Trash2 />, danger: true, onSelect: () => deletePages(ids) },
    ];
    const at = many ? -1 : doc.pages.findIndex((q) => q.id === ids[0]);
    return at < 0 ? list : [
      { label: "Move earlier", icon: <ChevronLeft />, disabled: at === 0, onSelect: () => move(at, at - 1) },
      { label: "Move later", icon: <ChevronRight />, disabled: at === doc.pages.length - 1, onSelect: () => move(at, at + 1) },
      ...list,
    ];
  };

  const openPage = (pageId: string) => {
    setSelected(pageId);
    setTab("page");
  };
  const goTo = (i: number) => { if (doc.pages[i]) { setSelected(doc.pages[i].id); setAnnounce(`Page ${i + 1} of ${doc.pages.length}`); } };
  const imageFor = (big = false) => !page ? null : mode === "translated" && stat && stat.done > 0
    ? translatedUrl(id, page.id, stat.done, big ? 2400 : 1200) : previewUrl(id, page, big ? 2400 : 1200);
  shortcuts.current = {
    go: goTo, index, count: doc.pages.length,
    translate: () => { if (!busy && doc.pages.length) translateAll(false); },
    zoomPage: () => { const src = imageFor(true); if (src && mode !== "crop") setZoom(src); },
  };
  const jumpTo = (v: string) => {
    const n = parseInt(v, 10);
    if (n >= 1 && n <= doc.pages.length) goTo(n - 1);
  };

  const onDropFiles = (e: React.DragEvent) => {
    setDropping(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return; // a thumbnail being reordered, not files
    e.preventDefault();
    if (busy) return;
    const images = files.filter((f) => f.type.startsWith("image/"));
    const pdf = files.find((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    (async () => {
      if (images.length) await addPhotos(images);
      if (pdf) await importPdf([pdf]);
    })();
  };

  const addInputs = (
    <>
      {TOUCH && <input ref={camInput} type="file" accept="image/*" capture="environment" hidden disabled={busy}
        onChange={(e) => (addPhotos(e.target.files), (e.target.value = ""))} />}
      <input ref={photoInput} type="file" accept="image/*" multiple hidden disabled={busy}
        onChange={(e) => (addPhotos(e.target.files), (e.target.value = ""))} />
      <input ref={pdfInput} type="file" accept="application/pdf" hidden disabled={busy}
        onChange={(e) => (importPdf(e.target.files), (e.target.value = ""))} />
    </>
  );
  const addTile = (
    <button type="button" className="page-add" disabled={busy} aria-haspopup="menu" aria-expanded={!!addMenu} title="Add photos or a PDF"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setAddMenu({ x: r.left, y: r.bottom + 4 });
      }}>
      <Plus /><span>Add</span>
    </button>
  );

  return (
    <div className="screen doc-screen">
      <Header
        title={<DocTitle doc={doc} onChange={setDoc} onError={setError} />}
        right={
          <>
            <button className="btn btn-icon btn-plain" aria-haspopup="menu" aria-expanded={!!docMenu} aria-label="More document actions" title="More"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setDocMenu({ x: r.right - 250, y: r.bottom + 4 });
              }}>
              <Ellipsis />
            </button>
          </>
        }
      />
      <div className="sr-only" role="status" aria-live="polite">{announce}</div>
      {error && <p className="error banner" role="alert">{error}</p>}

      <div className={`workspace show-${tab}`}>
        {/* Pages: thumbnail grid */}
        <aside className="panel pages-panel"
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
          onDrop={onDropFiles}>
          {dropping && <div className="drop-overlay"><div>Drop to add pages<br /><span className="muted small">photos or a PDF</span></div></div>}
          <div className="panel-head">
            <h2>Pages</h2>
            {picked.size > 0 ? (
              <span className="picked-bar">
                <span className="small">{picked.size} selected</span>
                <button className="btn btn-gray btn-sm" disabled={busy} aria-haspopup="menu"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    openMenu(r.left, r.bottom + 4, doc.pages.filter((q) => picked.has(q.id)).map((q) => q.id));
                  }}>
                  Actions
                </button>
                <button className="btn btn-icon btn-sm btn-plain" onClick={clearPicked} aria-label="Clear selection" title="Clear selection (Esc)"><X /></button>
              </span>
            ) : (
              <span className="picked-bar">
                <span className="muted small">{doc.pages.length}</span>
                {doc.pages.length >= 2 && (
                  <button className="btn btn-icon btn-sm btn-plain" disabled={busy} aria-haspopup="menu" aria-label="More page actions"
                    title="Sort the pages with AI, or fix their order"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setPagesMenu({ x: r.left, y: r.bottom + 4 });
                    }}>
                    <Ellipsis />
                  </button>
                )}
              </span>
            )}
          </div>
          {addInputs}
          {uploading && (
            <ProgressCard title="Uploading photos" detail={`${uploading.done} of ${uploading.total} done`}
              percent={Math.round(100 * uploading.done / Math.max(1, uploading.total))} />
          )}
          {doc.pages.length === 0 && (
            <div className="empty-state">
              <Camera />
              <p>Take a photo of each page, or choose photos you already have.</p>
            </div>
          )}
          {(
            <div className="page-grid">
              {doc.pages.map((p, i) => (
                <button
                  key={p.id}
                  className={`page-thumb${p.id === selected ? " selected" : ""}${picked.has(p.id) ? " picked" : ""}`}
                  onClick={(e) => clickThumb(e, p)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenu(e.clientX, e.clientY, targets(p));
                  }}
                  aria-pressed={picked.has(p.id) || undefined}
                  aria-current={p.id === selected ? "true" : undefined}
                  onKeyDown={(e) => {
                    if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
                      e.preventDefault();
                      const r = e.currentTarget.getBoundingClientRect();
                      openMenu(r.right, r.top, targets(p));
                    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowLeft")) { e.preventDefault(); move(i, i - 1); }
                    else if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowRight")) { e.preventDefault(); move(i, i + 1); }
                  }}
                  draggable={!busy}
                  onDragStart={() => (dragFrom.current = i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dragFrom.current !== null && move(dragFrom.current, i)}
                  aria-label={`Page ${i + 1}${translatedPage(tstat[p.id]) ? ", translated" : ""}${hardToRead(tstat[p.id]) ? ", hard to read" : ""}`}
                >
                  <img src={previewUrl(id, p, 300)} alt="" loading="lazy" />
                  <span className="num">{i + 1}</span>
                  {translatedPage(tstat[p.id]) && <span className="tick" title="Translated"><Check /></span>}
                  {hardToRead(tstat[p.id]) && <span className="warn-mark" title="Hard to read: some lines are left as photographed"><TriangleAlert /></span>}
                </button>
              ))}
              {addTile}
            </div>
          )}
        </aside>

        {/* Page: the selected page, large, with page navigation underneath */}
        <main className="panel page-panel">
          {page ? (
            <>
              <div className="view-bar">
                <Seg label="View" value={group} onChange={(g) => setMode(g === "fix" ? lastFix.current : lastRead.current)} options={[
                  { id: "fix", label: <><Crop /> <span className="seg-text">Fix scan</span></>, title: "Check the crop and the colour (1, 2)" },
                  { id: "read", label: <><Languages /> <span className="seg-text">Read</span></>, title: "Read the translation (3, 4)" },
                ]} />
                {group === "fix" ? (
                  <Seg label="Show" className="seg-sub" value={mode} onChange={setMode} options={[
                    { id: "crop", label: "Corners", title: "Drag the corners (1)" },
                    { id: "preview", label: "Cleaned", title: "The cleaned scan, with the colour applied (2)" },
                  ]} />
                ) : (
                  <Seg label="Show" className="seg-sub" value={mode} onChange={setMode} options={[
                    { id: "translated", label: "Translation", title: "The translated page (3)" },
                    { id: "compare", label: "Compare", title: "Original and translation side by side (4)" },
                  ]} />
                )}
              </div>
              <div className="stage">
                {mode === "crop" ? (
                  <CornerEditor
                    key={page.id}
                    src={imageUrl(id, page.id)}
                    aspect={page.width / page.height}
                    corners={page.corners}
                    rotation={page.rotation}
                    onCommit={(corners) => !busy && updatePage(page, { corners })}
                  />
                ) : mode === "translated" ? (
                  stat && stat.done > 0 ? (
                    <>
                      <img key={`t${page.id}`} className="preview stage-img" src={translatedUrl(id, page.id, stat.done)} alt={`Page ${index + 1} of ${doc.pages.length}, translated`}
                        title="Click to zoom (Z). Hold C to see the original." onClick={() => setZoom(imageFor(true))} />
                      <div className="stage-overlay">
                        {hardToRead(stat) && <span className="glass-chip warn"><TriangleAlert /> Hard to read</span>}
                        <button type="button" className="glass-chip" onClick={() => copyText(() => api.pageText(id, page.id), `page ${index + 1}`)}>
                          <Copy /> Copy text
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="translated-empty">
                      <div className="te-icon">{busy ? <LoaderCircle className="spin" /> : <Languages />}</div>
                      {busy ? (
                        <>
                          <h3>Translating…</h3>
                          <p>You can follow the progress in the Translate box on the right.</p>
                        </>
                      ) : stat?.read && stat.total === 0 ? (
                        <>
                          <h3>Nothing to translate</h3>
                          <p>This page has no text, only numbers or codes, so it looks the same in every language.</p>
                        </>
                      ) : (
                        <>
                          <h3>Page {index + 1} is not translated yet</h3>
                          <p>Translate just this page to see its translation here. The other pages are left alone.</p>
                          <AsyncButton className="btn btn-filled" icon={<Languages />} onClick={() => translateThisPage(page)}>
                            Translate this page
                          </AsyncButton>
                        </>
                      )}
                    </div>
                  )
                ) : mode === "compare" ? (
                  <div className="compare">
                    <figure>
                      <figcaption>Original</figcaption>
                      <img src={previewUrl(id, page)} alt="Original page" onClick={() => setZoom(previewUrl(id, page, 2400))} />
                    </figure>
                    <figure>
                      <figcaption>{stat && stat.done > 0 ? "Translated" : "Translated (not yet)"}</figcaption>
                      {stat && stat.done > 0 ? (
                        <img src={translatedUrl(id, page.id, stat.done)} alt="Translated page" onClick={() => setZoom(translatedUrl(id, page.id, stat.done, 2400))} />
                      ) : (
                        <img className="dim" src={previewUrl(id, page)} alt="Not translated yet" />
                      )}
                    </figure>
                  </div>
                ) : (
                  <img key={`p${page.id}`} className="preview stage-img" src={previewUrl(id, page)} alt={`Page ${index + 1} of ${doc.pages.length}, cleaned scan`} title="Click to zoom (Z)" onClick={() => setZoom(imageFor(true))} />
                )}
                {flash && mode !== "crop" && (
                  <div className="flash-original"><img src={previewUrl(id, page)} alt="" aria-hidden="true" /></div>
                )}
              </div>
              {group === "fix" && (
                <PageTools filter={page.filter} busy={!!busy}
                  onFilter={(filter) => updatePage(page, { filter })}
                  onDetect={() => run(async () => {
                    const saved = await api.autodetect(id, page.id);
                    setDoc((d) => d && { ...d, pages: d.pages.map((q) => (q.id === page.id ? saved : q)) });
                  })}
                  onFull={() => updatePage(page, { corners: FULL })}
                  onRotate={(turns) => updatePage(page, { rotation: (page.rotation + 360 + 90 * turns) % 360 })}
                  onDelete={() => removePage(page)} />
              )}
              <nav className="pager" aria-label="Page navigation">
                <button className="btn btn-icon btn-sm btn-gray" disabled={index <= 0} onClick={() => goTo(index - 1)}
                  aria-label="Previous page" title="Previous page">
                  <ChevronLeft />
                </button>
                <span className="pager-label">
                  Page{" "}
                  <input key={page.id} className="field pager-jump" defaultValue={index + 1} inputMode="numeric" aria-label="Go to page"
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} onBlur={(e) => jumpTo(e.target.value)} />{" "}
                  of {doc.pages.length}
                </span>
                <button className="btn btn-icon btn-sm btn-gray" disabled={index >= doc.pages.length - 1} onClick={() => goTo(index + 1)}
                  aria-label="Next page" title="Next page">
                  <ChevronRight />
                </button>
              </nav>
            </>
          ) : (
            <div className="empty-state">
              <Crop />
              <p>No pages yet. Add photos or import a PDF.</p>
            </div>
          )}
        </main>

        {/* Options: color, crop, other actions, then translate/export */}
        <aside className="panel options-panel">
          <div className="options-panel-grid">
          {doc.pages.length > 0 && (
            <TranslatePanel doc={doc} page={page} index={index} tstat={tstat} busy={!!busy} onGoTo={goTo}
              onTranslateAll={translateAll} onTranslatePage={translateThisPage} onRemovePage={removePageTranslation}
              onRemoveAll={removeAllTranslations} />
          )}
          <Organize doc={doc} onChange={setDoc} onError={setError} />
          </div>
        </aside>
      </div>

      {zoom && <ZoomView src={zoom} onClose={() => setZoom(null)} />}
      {keysOpen && (
        <div className="keys-card" role="dialog" aria-label="Keyboard shortcuts">
          <h4>Keyboard</h4>
          <div><span><kbd>←</kbd> <kbd>→</kbd></span><span>previous / next page</span></div>
          <div><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span>Corners, Cleaned, Translation, Compare</span></div>
          <div><span><kbd>T</kbd></span><span>translate the remaining pages</span></div>
          <div><span>hold <kbd>C</kbd></span><span>show the original</span></div>
          <div><span><kbd>Z</kbd></span><span>zoom the page</span></div>
          <div><span><kbd>?</kbd> <kbd>Esc</kbd></span><span>show / hide this</span></div>
        </div>
      )}
      {docMenu && (
        <ContextMenu x={docMenu.x} y={docMenu.y} onClose={() => setDocMenu(null)} items={[
          { label: "Copy the translated text", icon: <Copy />, onSelect: () => copyText(() => api.docText(id), "all pages") },
          { label: "Chat with this document", icon: <MessageSquare />, onSelect: () => { location.hash = `#/chat/${id}`; } },
          { label: "Keyboard shortcuts", icon: <Keyboard />, onSelect: () => setKeysOpen(true) },
          { label: "Move to the trash", icon: <Trash2 />, danger: true, disabled: !!busy, onSelect: () => removeDoc() },
        ]} />
      )}
      {addMenu && (
        <ContextMenu x={addMenu.x} y={addMenu.y} onClose={() => setAddMenu(null)} items={[
          ...(TOUCH ? [{ label: "Take a photo", icon: <Camera />, onSelect: () => camInput.current?.click() }] : []),
          { label: TOUCH ? "Choose photos" : "Add photos", icon: <Images />, onSelect: () => photoInput.current?.click() },
          { label: "Import a PDF", icon: <FileUp />, onSelect: () => pdfInput.current?.click() },
        ]} />
      )}
      {sorting && <SortPages doc={doc} split={sorting === "split"} onClose={() => setSorting(null)} onApplied={applied} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.ids)} onClose={() => setMenu(null)} />}
      {pagesMenu && (
        <ContextMenu x={pagesMenu.x} y={pagesMenu.y} onClose={() => setPagesMenu(null)} items={[
          { label: "Sort with AI", icon: <Split />, onSelect: () => setSorting("split") },
          { label: "Fix order", icon: <ListOrdered />, onSelect: () => setSorting("order") },
        ]} />
      )}
      {moved && (
        <div className="toasts"><div className="toast" role="status">
          <span>Moved {moved.ids.length === 1 ? "1 page" : `${moved.ids.length} pages`} to {moved.where === "a new scan" ? "a new scan" : moved.where}.</span>
          <a className="btn btn-gray btn-sm" href={`#/doc/${moved.doc.id}`}>Open</a>
          <AsyncButton onClick={undoMove} icon={<Undo2 />}>Undo</AsyncButton>
          <button className="btn btn-icon btn-sm btn-plain" onClick={() => setMoved(null)} aria-label="Dismiss" title="Dismiss"><X /></button>
        </div></div>
      )}
      {sorted && !moved && (
        <div className="toasts"><div className="toast" role="status">
          <span>
            {sorted.kind === "split"
              ? `Created ${sorted.docs.length} document${sorted.docs.length === 1 ? "" : "s"}. ${sorted.removed ? "The pages were removed from this scan." : "This scan is unchanged."}`
              : "Page order updated."}
          </span>
          {sorted.kind === "split" && <a className="btn btn-gray btn-sm" href="#/">Library</a>}
          {sorted.kind === "split" && !sorted.removed && (
            <AsyncButton onClick={removeCopied} icon={<Trash2 />}>Remove from this scan</AsyncButton>
          )}
          {!(sorted.kind === "split" && sorted.removed) && (
            <AsyncButton onClick={undoSort} icon={<Undo2 />}>Undo</AsyncButton>
          )}
          <button className="btn btn-icon btn-sm btn-plain" onClick={() => setSorted(null)} aria-label="Dismiss" title="Dismiss"><X /></button>
        </div></div>
      )}

      {tab === "page" && doc.pages.length > 0 && (
        <div className={`doc-action${busy ? " away" : ""}`} aria-hidden={busy || undefined}>
          {doc.status === "done" ? (
            <button type="button" className="btn btn-filled" onClick={() => setTab("options")}><Languages /> Open the PDFs</button>
          ) : (
            <AsyncButton className="btn btn-filled" icon={<Languages />} onClick={() => translateAll(false)}>
              {remainingPages === doc.pages.length ? `Translate all ${doc.pages.length}` : `Translate remaining (${remainingPages})`}
            </AsyncButton>
          )}
        </div>
      )}

      <nav className="tabbar doc-tabbar" aria-label="Sections" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} className="tab" role="tab" onClick={() => setTab(t.id)} aria-selected={tab === t.id}>
            <t.icon className="size-6" />
            <span>{t.label}</span>
            {t.id === "options" && (busy || doc.status === "done") && <span className={`dot ${doc.status}`}><span className="sr-only">{busy ? "Translating" : "PDFs ready"}</span></span>}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Header({ title, right }: { title: React.ReactNode; right?: React.ReactNode }) {
  return (
    <header className="app-bar">
      <a className="btn btn-plain" href="#/" aria-label="Back" title="Back">
        <ChevronLeft /> <span className="bar-label">Library</span>
      </a>
      <div className="bar-title">{title}</div>
      {right}
    </header>
  );
}
