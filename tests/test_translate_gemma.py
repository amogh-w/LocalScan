"""TranslateGemma gets its own prompt (one user turn, one text at a time), and AI naming keeps a general model."""
import httpx

from app.translate import ollama
from app.translate.ollama import OllamaTranslator


class FakeOllama:
    """Stands in for httpx.post: records the request bodies and answers like a translation model."""

    def __init__(self, answer):
        self.bodies, self.answer = [], answer

    def __call__(self, url, json, timeout):
        self.bodies.append(json)
        prompt = json["messages"][-1]["content"]
        text = prompt.split("\n\n\n", 1)[-1]
        return httpx.Response(200, json={"message": {"content": self.answer(text)}}, request=httpx.Request("POST", url))


def block(i, text):
    return {"id": f"b{i}", "text": text, "bbox": [0, 0, 1, 1], "lines": [], "flow": True}


def test_translategemma_gets_one_user_turn_per_block_with_the_official_wording(monkeypatch):
    fake = FakeOllama(lambda t: f"EN({t})")
    monkeypatch.setattr(ollama.httpx, "post", fake)
    out = OllamaTranslator(model="translategemma:4b").translate_blocks([block(0, "Hallo Welt"), block(1, "Guten Tag")], "German", "English")
    assert out == ["EN(Hallo Welt)", "EN(Guten Tag)"]
    first = fake.bodies[0]
    assert [m["role"] for m in first["messages"]] == ["user"]  # no system role, no JSON format
    assert "format" not in first and first["options"]["temperature"] == 0
    prompt = first["messages"][0]["content"]
    assert prompt.startswith("You are a professional German (de) to English (en) translator.")
    assert "Keep personal names, company names, street names" in prompt and prompt.endswith("\n\n\nHallo Welt")


def test_several_scan_languages_use_the_generic_prompt(monkeypatch):
    fake = FakeOllama(lambda t: "ok")
    monkeypatch.setattr(ollama.httpx, "post", fake)
    OllamaTranslator(model="translategemma:4b").translate_blocks([block(0, "Hallo")], "German and English", "English")
    assert fake.bodies[0]["messages"][0]["content"].startswith("You are a professional translator into English (en).")


def test_a_block_keeps_its_line_count(monkeypatch):
    calls = []

    def answer(text):
        calls.append(text)
        return "one line" if "\n" in text else f"EN({text})"  # the whole block comes back as one line

    monkeypatch.setattr(ollama.httpx, "post", FakeOllama(answer))
    out = OllamaTranslator(model="translategemma:4b").translate_blocks([block(0, "Zeile eins\nZeile zwei")], "German", "English")
    assert out == ["EN(Zeile eins)\nEN(Zeile zwei)"]  # retried, then translated line by line


def test_other_models_still_use_the_json_prompt_and_naming_uses_the_chat_model(monkeypatch):
    seen = []

    def post(url, json, timeout):
        seen.append(json)
        return httpx.Response(200, json={"message": {"content": '{"b0": "Hello"}'}}, request=httpx.Request("POST", url))

    monkeypatch.setattr(ollama.httpx, "post", post)
    t = OllamaTranslator(model="qwen2.5:14b")
    assert t.translate_blocks([block(0, "Hallo")]) == ["Hello"] and seen[0]["messages"][0]["role"] == "system" and "format" in seen[0]
    g = OllamaTranslator(model="translategemma:4b", chat_model="qwen2.5:14b")
    g.chat_json("system", "user", {"type": "object"})
    assert seen[-1]["model"] == "qwen2.5:14b"  # naming and sorting do not use the translation-only model
    assert OllamaTranslator(model="translategemma:4b").cache_key() != t.cache_key()
