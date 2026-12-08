"""Translate text blocks with a local Ollama model, whole document at a time for context."""
import hashlib
import json
import logging
import re
from collections.abc import Callable, Iterator
from typing import Any

import httpx

from ..languages import LANGUAGES
from ..ocr.base import Block

log = logging.getLogger(__name__)

_embed_on_cpu = False  # set when the GPU failed to embed; see OllamaTranslator.embed

MAX_CHARS_PER_CHUNK = 2500  # a few chunks per letter, so the UI can show progress

SYSTEM_PROMPT = """You are a professional translator of official and business correspondence \
(letters from banks, insurers, landlords, employers, government offices, courts).
Translate each numbered text segment from {src} to {tgt}.

Rules:
- The segments come from one document, in reading order. Use the whole document as context \
so names, terms and tone stay consistent.
- Translate faithfully and naturally, the way a professional would; keep the formal register.
- Keep unchanged, exactly as written: personal names, company and brand names, street names \
(e.g. "Beispielweg 12" and "Hauptstraße 5" stay as they are, never "Example Street"), postcodes, \
city names, IBAN/BIC, account, customer, contract and reference numbers, phone numbers, emails, URLs.
- Amounts: keep the figures, write them the English way (85,00 EUR -> EUR 85.00).
- Salutations and titles are translated (Herrn -> Mr., Frau -> Ms.); the name after them is kept.
- Translate labels around them (e.g. "Kundennummer:" -> "Customer number:").
- Dates: translate month names, keep the day/month/year order of the source.
- A segment may be a fragment (a table cell, a heading, a line of an address). Translate just that fragment.
- Some segments contain line breaks ("\n"): an address, a contact box, a table or a list. Translate them line by line and keep exactly the same number of lines, in the same order.
- If a segment has nothing to translate (only numbers, a name, a code), return it unchanged.
- Never merge, split, drop or add segments. Never add notes or explanations.

Reply with a JSON object mapping every segment id to its translation, nothing else."""


# TranslateGemma is trained on one prompt, sent as a single user message (it has no system role), one text at a time,
# decoded greedily. The sentence about names is the only addition: on a test set of contract and letter lines it kept
# every name, street, city and code (49 of 49 checks), where the plain prompt translated a company name and a street,
# and putting the note after the text made the model repeat it. Same JSON prompt as the other models scored 48 of 49.
GEMMA_PROMPT = (
    "You are a professional {src} ({src_code}) to {tgt} ({tgt_code}) translator. Your goal is to accurately convey the "
    "meaning and nuances of the original {src} text while adhering to {tgt} grammar, vocabulary, and cultural "
    "sensitivities.\nProduce only the {tgt} translation, without any additional explanations or commentary. "
    "Keep personal names, company names, street names, city names, postcodes, numbers and codes exactly as written. "
    "Please translate the following {src} text into {tgt}:\n\n\n{text}"
)
# With several scan languages there is no single source language to name.
GEMMA_PROMPT_ANY = (
    "You are a professional translator into {tgt} ({tgt_code}). Your goal is to accurately convey the meaning and "
    "nuances of the original text while adhering to {tgt} grammar, vocabulary, and cultural sensitivities.\n"
    "Produce only the {tgt} translation, without any additional explanations or commentary. "
    "Keep personal names, company names, street names, city names, postcodes, numbers and codes exactly as written. "
    "Please translate the following text into {tgt}:\n\n\n{text}"
)


def _code(name: str) -> str:
    """The ISO code of a language named in prompts ("German" -> "de")."""
    for lang in LANGUAGES.values():
        if lang.name.lower() == name.strip().lower():
            return lang.code
    return name.strip().lower()[:2]


def _chunks(blocks: list[Block]) -> list[list[Block]]:
    out, cur, size = [], [], 0
    for b in blocks:
        if cur and size + len(b["text"]) > MAX_CHARS_PER_CHUNK:
            out.append(cur)
            cur, size = [], 0
        cur.append(b)
        size += len(b["text"])
    if cur:
        out.append(cur)
    return out


def _parse_json(content: str) -> dict[str, Any]:
    content = re.sub(r"<think>.*?</think>", "", content, flags=re.S).strip()
    m = re.search(r"\{.*\}", content, flags=re.S)
    if not m:
        raise ValueError("no JSON object in model reply")
    return json.loads(m.group(0))


class OllamaTranslator:
    name = "ollama"

    def __init__(self, url: str = "http://localhost:11434", model: str = "", temperature: float = 0.1,
                 timeout: float = 600, chat_model: str = "", embed_model: str = "bge-m3", **_: Any) -> None:
        self.url = url.rstrip("/")
        self.model = model
        # AI naming and page sorting need a general instruction model; a translation-only model (TranslateGemma)
        # cannot do them, so they use this one when it is set.
        self.chat_model = chat_model
        self.embed_model = embed_model or "bge-m3"  # for searching documents by meaning
        self.temperature = temperature
        self.timeout = timeout

    def list_models(self) -> list[str]:
        r = httpx.get(f"{self.url}/api/tags", timeout=5)
        r.raise_for_status()
        return sorted(m["name"] for m in r.json().get("models", []))

    def _model(self) -> str:
        if not self.model:
            models = self.list_models()
            if not models:
                raise RuntimeError("Ollama has no models installed (run: ollama pull <model>)")
            self.model = models[0]
        return self.model

    @property
    def is_gemma(self) -> bool:
        return "translategemma" in self._model().lower()

    def cache_key(self) -> str:
        prompt = hashlib.sha1((GEMMA_PROMPT if self.is_gemma else SYSTEM_PROMPT).encode()).hexdigest()[:8]
        return f"ollama:{self._model()}:{prompt}"

    def health(self) -> tuple[bool, str]:
        try:
            models = self.list_models()
            return True, f"{self.url} ({len(models)} models, using {self.model or (models[0] if models else 'none')})"
        except Exception as e:  # noqa: BLE001 - shown in the UI
            return False, f"{self.url}: {e}"

    def _chat(self, system: str, user: str, ids: list[str]) -> dict[str, Any]:
        schema = {"type": "object", "properties": {i: {"type": "string"} for i in ids}, "required": ids}
        return self.chat_json(system, user, schema, model=self._model())

    def chat_json(self, system: str, user: str, schema: dict[str, Any], model: str = "", num_predict: int = 0) -> dict[str, Any]:
        """One chat turn whose reply must match `schema` (Ollama structured outputs), on the chat model.
        `num_predict` caps the reply in tokens (a small model can run on without end; the reply is then not valid JSON)."""
        body: dict[str, Any] = {
            "model": model or self.chat_model or self._model(),
            "stream": False,
            "think": False,
            "format": schema,
            "options": {"temperature": self.temperature, "num_ctx": 16384, **({"num_predict": num_predict} if num_predict else {})},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        r = httpx.post(f"{self.url}/api/chat", json=body, timeout=self.timeout)
        if r.status_code == 400 and "think" in r.text:
            body.pop("think")  # model without a thinking switch
            r = httpx.post(f"{self.url}/api/chat", json=body, timeout=self.timeout)
        r.raise_for_status()
        return _parse_json(r.json()["message"]["content"])

    def chat_text(self, system: str, user: str, num_predict: int = 200, model: str = "") -> str:
        """One short free-text chat turn on the chat model, cut off after `num_predict` tokens."""
        body: dict[str, Any] = {
            "model": model or self.chat_model or self._model(),
            "stream": False,
            "think": False,
            "options": {"temperature": 0.2, "num_ctx": 4096, "num_predict": num_predict, "repeat_penalty": 1.3},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        r = httpx.post(f"{self.url}/api/chat", json=body, timeout=self.timeout)
        if r.status_code == 400 and "think" in r.text:
            body.pop("think")
            r = httpx.post(f"{self.url}/api/chat", json=body, timeout=self.timeout)
        r.raise_for_status()
        return r.json()["message"]["content"]

    def embed(self, texts: list[str], batch: int = 32) -> list[list[float]]:
        """One embedding per text, from the embedding model (bge-m3 by default), in batches, on the GPU.

        On this PC the stock cuBLAS dies with an illegal instruction on real text (Windows hides AVX-512 from it, see CLAUDE.md;
        `scripts/fix_ollama.py` applies the fix). If it does anyway, for instance after an Ollama update put the files back,
        this falls back to the CPU (`num_gpu` 0, about 10 times slower) and stays there until the server restarts."""
        global _embed_on_cpu
        out: list[list[float]] = []
        for i in range(0, len(texts), batch):
            body: dict[str, Any] = {"model": self.embed_model, "input": texts[i:i + batch]}
            if _embed_on_cpu:
                body["options"] = {"num_gpu": 0}
            r = httpx.post(f"{self.url}/api/embed", json=body, timeout=self.timeout)
            if r.status_code >= 400 and not _embed_on_cpu:  # the runner died: try again on the CPU
                log.warning("embedding on the GPU failed (%s), using the CPU: %s", r.status_code, r.text[:200])
                _embed_on_cpu = True
                body["options"] = {"num_gpu": 0}
                r = httpx.post(f"{self.url}/api/embed", json=body, timeout=self.timeout)
            r.raise_for_status()
            out += r.json()["embeddings"]
        return out

    def chat_stream(self, messages: list[dict[str, str]], model: str = "") -> Iterator[str]:
        """A free-text chat turn on the chat model, yielded piece by piece as Ollama writes it."""
        body: dict[str, Any] = {
            "model": model or self.chat_model or self._model(),
            "stream": True,
            "think": False,
            "options": {"temperature": 0.2, "num_ctx": 24576},
            "messages": messages,
        }
        for attempt in range(2):
            with httpx.stream("POST", f"{self.url}/api/chat", json=body, timeout=self.timeout) as r:
                if r.status_code == 400 and attempt == 0 and "think" in r.read().decode(errors="ignore"):
                    body.pop("think")  # model without a thinking switch
                    continue
                r.raise_for_status()
                for line in r.iter_lines():
                    if not line:
                        continue
                    part = json.loads(line)
                    if part.get("error"):
                        raise RuntimeError(part["error"])
                    if text := part.get("message", {}).get("content"):
                        yield text
                    if part.get("done"):
                        return
                return

    def _translate_chunk(self, chunk: list[Block], context: str, src: str, tgt: str) -> dict[str, str | None]:
        system = SYSTEM_PROMPT.format(src=src, tgt=tgt)
        result: dict[str, str | None] = {}
        todo = chunk
        for _attempt in range(3):
            segments = {b["id"]: b["text"] for b in todo}
            user = ""
            if context:
                user += f"Earlier part of the document, for context only (do not translate):\n{context}\n\n"
            user += "Segments to translate:\n" + json.dumps(segments, ensure_ascii=False, indent=1)
            try:
                reply = self._chat(system, user, list(segments))
            except (ValueError, json.JSONDecodeError) as e:
                log.warning("bad translation reply, retrying: %s", e)
                continue
            for b in todo:
                val = reply.get(b["id"])
                if isinstance(val, str) and val.strip():
                    result[b["id"]] = val.strip()
            todo = [b for b in todo if b["id"] not in result]
            if not todo:
                break
        for b in todo:  # give up on these: None tells the caller to show the source text but not to cache it
            log.warning("no translation for %s, will retry on the next run", b["id"])
            result[b["id"]] = None
        return result

    def _gemma_text(self, text: str, src: str, tgt: str) -> str:
        """One text through TranslateGemma's own prompt: a single user turn, greedy decoding."""
        many = " and " in src or "," in src
        template = GEMMA_PROMPT_ANY if many else GEMMA_PROMPT
        prompt = template.format(src=src, src_code=_code(src), tgt=tgt, tgt_code=_code(tgt), text=text)
        body = {"model": self._model(), "stream": False, "options": {"temperature": 0, "num_ctx": 8192},
                "messages": [{"role": "user", "content": prompt}]}
        r = httpx.post(f"{self.url}/api/chat", json=body, timeout=self.timeout)
        r.raise_for_status()
        return re.sub(r"<think>.*?</think>", "", r.json()["message"]["content"], flags=re.S).strip()

    def _gemma_block(self, text: str, src: str, tgt: str) -> str | None:
        """A block keeps its line count: a mismatch is retried, then each line is translated by itself."""
        lines = text.split("\n")
        for _ in range(2):
            out = self._gemma_text(text, src, tgt)
            if out and (len(lines) == 1 or len(out.split("\n")) == len(lines)):
                return out
        parts = [self._gemma_text(l, src, tgt) if l.strip() else l for l in lines]
        return "\n".join(parts) if all(p.strip() or not l.strip() for p, l in zip(parts, lines)) else None

    def translate_blocks(self, blocks: list[Block], src: str = "German", tgt: str = "English",
                         on_progress: Callable[[int, int], None] | None = None) -> list[str | None]:
        if self.is_gemma:
            result: dict[str, str | None] = {}
            chunks = _chunks(blocks)
            for i, chunk in enumerate(chunks):
                if on_progress:
                    on_progress(i, len(chunks))
                for b in chunk:
                    try:
                        result[b["id"]] = self._gemma_block(b["text"], src, tgt)
                    except (httpx.HTTPError, KeyError) as e:
                        log.warning("no translation for %s (%s), will retry on the next run", b["id"], e)
                        result[b["id"]] = None
            return [result[b["id"]] for b in blocks]
        out: dict[str, str | None] = {}
        context = ""
        chunks = _chunks(blocks)
        for i, chunk in enumerate(chunks):
            if on_progress:
                on_progress(i, len(chunks))
            out.update(self._translate_chunk(chunk, context, src, tgt))
            context = "\n".join(b["text"] for b in chunk)[-1500:]
        return [out[b["id"]] for b in blocks]
