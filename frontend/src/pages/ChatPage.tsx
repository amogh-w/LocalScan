import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Check, ChevronLeft, FileText, History, MessageSquare, Plus, Square, Trash2, TriangleAlert, X } from "lucide-react";
import Markdown from "react-markdown";
import { api, chat, previewUrl, type ChatSource, type ChatSummary, type ChatTurn, type Doc } from "../api";
import EnginePills from "../components/EnginePills";
import Popover from "../components/Popover";

interface Message extends ChatTurn {
  error?: boolean;
  sources?: ChatSource[]; // the pages the answer was drawn from, when only matching passages were sent
}

const EXAMPLES = [
  "Summarize this in a few sentences",
  "What do I have to do, and by when?",
  "List every amount and date",
];

/**
 * Chat with chosen documents. The scope is the documents in the chips above the input: each question sends their text to
 * the model, which answers from it only. `#/chat/<doc id>` opens with that document already chosen.
 */
export default function ChatPage({ docId }: { docId?: string }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [scope, setScope] = useState<string[]>(docId ? [docId] : []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null); // the saved chat this conversation is in
  const [saved, setSaved] = useState<ChatSummary[]>([]);
  const [history, setHistory] = useState(false);
  const historyBtn = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const addBtn = useRef<HTMLButtonElement>(null);
  const abort = useRef<AbortController | null>(null);
  const loadSaved = () => api.listChats().then(setSaved).catch(() => setSaved([]));
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.listDocs().then(setDocs).catch(() => setDocs([]));
    loadSaved();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    abort.current?.abort();
  }, []);
  // Follow the answer as it is written.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const chosen = scope.map((id) => byId.get(id)).filter((d): d is Doc => !!d);
  const chosenOne = chosen.length === 1; // with one document the chips need only the page
  // A document with no pages has nothing to ask about.
  const shown = docs.filter((d) => d.pages.length > 0 && (!query.trim() || d.name.toLowerCase().includes(query.trim().toLowerCase())));
  const toggle = (id: string) => setScope((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    if (!scope.length) {
      setPicking(true);
      return;
    }
    const turns: ChatTurn[] = [...messages.filter((m) => !m.error), { role: "user", content: question }];
    setMessages([...messages, { role: "user", content: question }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const patch = (fn: (m: Message) => Message) =>
      setMessages((all) => all.map((m, i) => (i === all.length - 1 ? fn(m) : m)));
    try {
      await chat(scope, turns, chatId, (e) => {
        if ("chat" in e) setChatId(e.chat);
        else if ("t" in e) patch((m) => ({ ...m, content: m.content + e.t }));
        else if ("error" in e) patch((m) => ({ ...m, content: e.error, error: true }));
        else if (e.sources.length) patch((m) => ({ ...m, sources: e.sources }));
      }, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) patch((m) => ({ ...m, content: e instanceof Error ? e.message : String(e), error: true }));
    } finally {
      setBusy(false);
      abort.current = null;
      loadSaved();
    }
  };

  const open = async (id: string) => {
    setHistory(false);
    stop();
    try {
      const c = await api.getChat(id);
      setChatId(c.id);
      setScope(c.doc_ids);
      setMessages(c.messages.map((m) => ({ role: m.role, content: m.content, sources: m.sources ?? undefined })));
    } catch {
      loadSaved(); // it was deleted meanwhile
    }
  };
  const remove = async (id: string) => {
    await api.deleteChat(id).catch(() => undefined);
    if (id === chatId) clear();
    loadSaved();
  };

  const stop = () => abort.current?.abort();
  const clear = () => (stop(), setMessages([]), setChatId(null));

  return (
    <div className="screen chat-screen">
      <header className="app-bar">
        <a className="btn btn-plain" href={docId ? `#/doc/${docId}` : "#/"} aria-label="Back" title="Back">
          <ChevronLeft /> <span className="bar-label">Back</span>
        </a>
        <div className="bar-title with-icon"><MessageSquare /> Chat</div>
        <EnginePills />
        <button ref={historyBtn} className="btn btn-icon btn-plain" aria-haspopup="dialog" aria-expanded={history} aria-label="Earlier chats"
          title="Earlier chats" disabled={saved.length === 0} onClick={() => setHistory(!history)}>
          <History />
        </button>
        {messages.length > 0 && (
          <button className="btn btn-sm btn-gray" onClick={clear} title="Start a new conversation">New chat</button>
        )}
      </header>

      <main className="chat-main">
        <div className="chat-scroll">
          {messages.length === 0 ? (
            <div className="chat-empty">
              <MessageSquare />
              <h2 className="chat-title">Ask about your documents</h2>
              <p className="muted">
                {chosen.length
                  ? `Answers come only from ${chosen.length === 1 ? "this document" : `these ${chosen.length} documents`}.`
                  : "Tap one or more documents, then ask. Answers come only from them."}
              </p>
              {chosen.length === 0 && (
                <>
                  <ul className="recent chat-recent" aria-label="Recent documents">
                    {docs.filter((d) => d.pages.length).sort((x, y) => y.created - x.created).slice(0, 6).map((d) => (
                      <li key={d.id}>
                        <button type="button" className="recent-item" onClick={() => toggle(d.id)} title={`Ask about ${d.name}`}>
                          <span className="stack"><img src={previewUrl(d.id, d.pages[0], 300)} alt="" loading="lazy" draggable={false} /></span>
                          <span className="recent-name">{d.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="btn btn-gray" onClick={() => (setQuery(""), setPicking(true))}>
                    <Plus /> Choose other documents
                  </button>
                </>
              )}
              {chosen.length > 0 && (
                <div className="chat-examples">
                  {EXAMPLES.map((q) => (
                    <button key={q} type="button" className="chip" onClick={() => send(q)}>{q}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="chat-list" role="log" aria-live="polite">
              {messages.map((m, i) => (
                <div key={i} className={`bubble ${m.role}${m.error ? " error" : ""}`}>
                  {m.error && <TriangleAlert />}
                  <div className="bubble-text">
                    {!m.content ? (busy && i === messages.length - 1 ? <span className="typing" aria-label="Writing"><i /><i /><i /></span> : null)
                      : m.role === "assistant" && !m.error ? <Markdown>{m.content}</Markdown> : m.content}
                  </div>
                  {m.sources && (
                    <div className="bubble-sources">
                      <span className="small muted">Read from</span>
                      {m.sources.map((s) => (
                        <a key={`${s.doc_id}-${s.page}`} className="chip source-chip" href={`#/doc/${s.doc_id}/${s.page}`}
                          title={`Open ${s.name}, page ${s.page}`}>
                          <FileText /><span className="scope-name">{chosenOne ? "" : `${s.name}, `}p. {s.page}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={end} />
            </div>
          )}
        </div>

        <div className="chat-dock">
          <div className="chat-scope" aria-label="Documents in this chat">
            {chosen.map((d) => (
              <span key={d.id} className="chip scope-chip" title={d.name}>
                <FileText /><span className="scope-name">{d.name}</span>
                <button type="button" className="chip-x" aria-label={`Remove ${d.name} from the chat`} onClick={() => toggle(d.id)}><X /></button>
              </span>
            ))}
            <button ref={addBtn} type="button" className="btn btn-sm btn-plain add-chip" aria-haspopup="dialog" aria-expanded={picking}
              hidden={messages.length === 0 && chosen.length === 0}
              onClick={() => (setQuery(""), setPicking(!picking))}>
              <Plus /> {chosen.length ? "Add" : "Choose documents"}
            </button>
          </div>
          <form className="chat-input" onSubmit={(e) => (e.preventDefault(), send(input))}>
            <textarea className="field" rows={1} value={input} placeholder={chosen.length ? "Ask a question..." : "Choose a document first"}
              aria-label="Your question" maxLength={8000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }} />
            {busy ? (
              <button type="button" className="btn btn-filled btn-icon" onClick={stop} aria-label="Stop" title="Stop"><Square /></button>
            ) : (
              <button type="submit" className="btn btn-filled btn-icon" disabled={!input.trim()} aria-label="Send" title="Send (Enter)"><ArrowUp /></button>
            )}
          </form>
        </div>
      </main>

      {history && (
        <Popover anchor={historyBtn.current} onClose={() => setHistory(false)} label="Earlier chats" width={340}>
          <div className="pop-list" role="listbox" aria-label="Earlier chats">
            {saved.map((c) => (
              <div key={c.id} className="chat-row">
                <button type="button" className="menu-item" role="option" aria-selected={c.id === chatId} onClick={() => open(c.id)}>
                  <MessageSquare /><span className="ctx-label">{c.title}</span>
                  {c.id === chatId && <Check className="pop-check" />}
                </button>
                <button type="button" className="btn btn-icon btn-plain btn-sm" aria-label={`Delete ${c.title}`} title="Delete this chat"
                  onClick={() => remove(c.id)}><Trash2 /></button>
              </div>
            ))}
            {saved.length === 0 && <p className="muted small pop-empty">No saved chats yet.</p>}
          </div>
        </Popover>
      )}

      {picking && (
        <Popover anchor={addBtn.current} onClose={() => setPicking(false)} label="Choose documents" width={360}>
          <input className="field pop-search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a document..." aria-label="Find a document" />
          <div className="pop-list" role="listbox" aria-label="Documents" aria-multiselectable="true">
            {shown.map((d) => (
              <button key={d.id} type="button" className="menu-item" role="option" aria-selected={scope.includes(d.id)} onClick={() => toggle(d.id)}>
                <FileText /><span className="ctx-label">{d.name}</span>
                <span className="pop-count">{d.pages.length} {d.pages.length === 1 ? "page" : "pages"}</span>{scope.includes(d.id) && <Check className="pop-check" />}
              </button>
            ))}
            {!shown.length && <p className="muted small pop-empty">{docs.length ? "No document matches." : "No documents yet."}</p>}
          </div>
        </Popover>
      )}
    </div>
  );
}
