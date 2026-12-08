import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Check, ChevronLeft, FileText, MessageSquare, Plus, Square, TriangleAlert, X } from "lucide-react";
import Markdown from "react-markdown";
import { api, chat, type ChatSource, type ChatTurn, type Doc } from "../api";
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
  const [query, setQuery] = useState("");
  const addBtn = useRef<HTMLButtonElement>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.listDocs().then(setDocs).catch(() => setDocs([]));
  }, []);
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
    const history: ChatTurn[] = [...messages.filter((m) => !m.error), { role: "user", content: question }];
    setMessages([...messages, { role: "user", content: question }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const patch = (fn: (m: Message) => Message) =>
      setMessages((all) => all.map((m, i) => (i === all.length - 1 ? fn(m) : m)));
    try {
      await chat(scope, history, (e) => {
        if ("t" in e) patch((m) => ({ ...m, content: m.content + e.t }));
        else if ("error" in e) patch((m) => ({ ...m, content: e.error, error: true }));
        else if (e.sources.length) patch((m) => ({ ...m, sources: e.sources }));
      }, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) patch((m) => ({ ...m, content: e instanceof Error ? e.message : String(e), error: true }));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const stop = () => abort.current?.abort();
  const clear = () => (stop(), setMessages([]));

  return (
    <div className="screen chat-screen">
      <header className="app-bar">
        <a className="btn btn-icon btn-plain" href={docId ? `#/doc/${docId}` : "#/"} aria-label="Back" title="Back">
          <ChevronLeft />
        </a>
        <div className="bar-title with-icon"><MessageSquare /> Chat</div>
        <EnginePills />
        {messages.length > 0 && (
          <button className="btn btn-sm btn-gray" onClick={clear} title="Clear the conversation">New chat</button>
        )}
      </header>

      <main className="chat-main">
        <div className="chat-scroll">
          {messages.length === 0 ? (
            <div className="chat-empty">
              <MessageSquare />
              <h2>Ask about your documents</h2>
              <p className="muted">
                {chosen.length
                  ? `Answers come only from ${chosen.length === 1 ? "this document" : `these ${chosen.length} documents`}.`
                  : "Choose one or more documents below, then ask. Answers come only from them."}
              </p>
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
