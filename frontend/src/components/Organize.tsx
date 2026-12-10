import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Folder as FolderIcon, FolderPlus, FolderTree, Inbox, Plus, Tag as TagIcon, X } from "lucide-react";
import { api, flattenFolders, type Doc, type Folder, type Tag } from "../api";
import Popover from "./Popover";
import { tone } from "./kit";

interface Props {
  doc: Doc;
  onChange: (doc: Doc) => void;
  onError: (message: string) => void;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * "Organize" in the Document panel: where the document lives (one folder) and what it is about (tags).
 * Both are one click away and need no form: a picker opens under the button, you type to filter, click to choose, or
 * create a new folder or tag from what you typed.
 */
export default function Organize({ doc, onChange, onError }: Props) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [open, setOpen] = useState<"folder" | "tag" | null>(null);
  const [query, setQuery] = useState("");
  const folderBtn = useRef<HTMLButtonElement>(null);
  const tagBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    Promise.all([api.listFolders(), api.listTags()])
      .then(([f, t]) => (setFolders(f), setTags(t.tags)))
      .catch((e) => onError(String(e.message ?? e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (e: unknown) => onError(e instanceof Error ? e.message : String(e));
  const run = async (fn: () => Promise<Doc>) => {
    try {
      onChange(await fn());
    } catch (e) {
      fail(e);
    }
  };
  const close = () => (setOpen(null), setQuery(""));

  const tree = useMemo(() => flattenFolders(folders), [folders]);
  const here = tree.find((f) => f.id === doc.folder_id);
  const current = doc.tags.map((t) => t.id);
  const q = query.trim();

  // ---- folder
  const pickFolder = (id: string | null) => (close(), id !== doc.folder_id && run(() => api.moveDoc(doc.id, id)));
  const createFolder = async () => {
    try {
      const f = await api.createFolder(q);
      setFolders((all) => [...all, f]);
      pickFolder(f.id);
    } catch (e) {
      fail(e);
    }
  };
  const shownFolders = tree.filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()));
  const exactFolder = tree.some((f) => same(f.name, q));

  // ---- tags
  const toggleTag = (t: Tag) =>
    run(() => api.setDocTags(doc.id, current.includes(t.id) ? current.filter((id) => id !== t.id) : [...current, t.id]));
  const createTag = async () => {
    try {
      const tag = await api.createTag(q);
      setTags((all) => [...all, tag]);
      setQuery("");
      await run(() => api.setDocTags(doc.id, [...current, tag.id]));
    } catch (e) {
      fail(e);
    }
  };
  const shownTags = tags.filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()));
  const exactTag = tags.find((t) => same(t.name, q));

  const enter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (open === "folder") {
      if (q && !exactFolder && !shownFolders.length) createFolder();
      else if (shownFolders[0]) pickFolder(shownFolders[0].id);
      else if (!q) pickFolder(null);
    } else if (q) {
      if (exactTag) toggleTag(exactTag);
      else if (shownTags.length === 1) toggleTag(shownTags[0]);
      else createTag();
    }
  };

  const search = (placeholder: string) => (
    <input className="field pop-search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={enter}
      placeholder={placeholder} aria-label={placeholder} maxLength={80} />
  );

  return (
    <section className="opt-group organize compact">
      <h3 className="with-icon"><FolderTree /> Organize</h3>
      <div className="org-row">
        <span className="field-label">Folder</span>
        <button ref={folderBtn} type="button" className="btn btn-gray btn-sm picker-btn org-folder" aria-haspopup="dialog" aria-expanded={open === "folder"}
          title="Choose the folder this document lives in" onClick={() => (setQuery(""), setOpen(open === "folder" ? null : "folder"))}>
          {here ? <FolderIcon /> : <Inbox />}
          <span className="picker-name">{here ? here.name : "Unfiled"}</span>
          <ChevronDown className="picker-caret" />
        </button>
        <span className="field-label">Tags</span>
        <div className="tag-list">
          {doc.tags.map((x) => (
            <span key={x.id} className="tchip" style={tone(x.color)}>
              <TagIcon className="tchip-icon" />
              <span className="tchip-name">{x.name}</span>
              <button type="button" className="tchip-x" onClick={() => run(() => api.setDocTags(doc.id, current.filter((id) => id !== x.id)))}
                aria-label={`Remove tag ${x.name}`} title="Remove tag"><X /></button>
            </span>
          ))}
          <button ref={tagBtn} type="button" className="btn btn-sm btn-plain add-chip" aria-haspopup="dialog" aria-expanded={open === "tag"}
            title="Add or remove tags" aria-label={doc.tags.length ? "Add or remove tags" : "Add a tag"} onClick={() => (setQuery(""), setOpen(open === "tag" ? null : "tag"))}>
            <Plus /> {doc.tags.length ? "Tag" : "Add a tag"}
          </button>
        </div>
      </div>

      {open === "folder" && (
        <Popover anchor={folderBtn.current} onClose={close} label="Choose a folder" width={320}>
          {search("Find or create a folder…")}
          <div className="pop-list" role="listbox" aria-label="Folders">
            {!q && (
              <button type="button" className="menu-item" role="option" aria-selected={!doc.folder_id} onClick={() => pickFolder(null)}>
                <Inbox /><span className="ctx-label">Unfiled</span>{!doc.folder_id && <Check className="pop-check" />}
              </button>
            )}
            {shownFolders.map((f) => (
              <button key={f.id} type="button" className="menu-item" role="option" aria-selected={f.id === doc.folder_id}
                style={!q && f.depth ? { paddingLeft: `calc(0.875rem + ${f.depth * 0.9}rem)` } : undefined} onClick={() => pickFolder(f.id)}>
                <FolderIcon /><span className="ctx-label">{f.name}</span>
                <span className="pop-count">{f.count}</span>{f.id === doc.folder_id && <Check className="pop-check" />}
              </button>
            ))}
            {!tree.length && !q && <p className="muted small pop-empty">No folders yet. Type a name to create the first one.</p>}
            {q && !exactFolder && (
              <button type="button" className="menu-item pop-create" onClick={createFolder}>
                <FolderPlus /><span className="ctx-label">Create folder "{q}"</span>
              </button>
            )}
          </div>
        </Popover>
      )}

      {open === "tag" && (
        <Popover anchor={tagBtn.current} onClose={close} label="Choose tags" width={300}>
          {search("Find or create a tag…")}
          <div className="pop-list" role="listbox" aria-label="Tags" aria-multiselectable="true">
            {shownTags.map((x) => (
              <button key={x.id} type="button" className="menu-item" role="option" aria-selected={current.includes(x.id)} onClick={() => toggleTag(x)}>
                <span className="tag-dot" style={tone(x.color)} /><span className="ctx-label">{x.name}</span>
                <span className="pop-count">{x.count ?? ""}</span>{current.includes(x.id) && <Check className="pop-check" />}
              </button>
            ))}
            {!tags.length && !q && <p className="muted small pop-empty">No tags yet. Type a name to create the first one.</p>}
            {q && !exactTag && (
              <button type="button" className="menu-item pop-create" onClick={createTag}>
                <TagIcon /><span className="ctx-label">Create tag "{q}"</span>
              </button>
            )}
          </div>
        </Popover>
      )}
    </section>
  );
}
