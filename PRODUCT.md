# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
One person (the owner), scanning paper letters, mostly German, with a phone camera and then working on a Windows PC. The jobs: capture a letter and straighten it, read it in English, file it (folders and tags), find it again later, and ask questions of one or several documents. Whether others will use it is undecided.

## Product Purpose
Local Scan replaces "Adobe Scan, then Google Translate" with a fully offline app that is growing into a scan manager. It turns photographed letters into three PDFs (Original with a searchable text layer, Translated with the same layout, Side by side), keeps them organised, searches them and answers questions about them. Success is a letter that goes from camera to understood in minutes, and is easy to find a year later.

## Positioning
Everything runs on one PC (OCR, translation, search, chat); nothing leaves the machine. A cloud scanner cannot truthfully claim that, and a translator website cannot keep the original layout.

## Operating Context
A phone on the same Wi-Fi photographs and uploads; the PC does the heavy work (PaddleOCR or RapidOCR, Ollama models) and shows the review screens. Helper programs (Ollama, OCR) are started by hand from Settings. Windows 11, RTX 5080. Documents are private letters (authorities, contracts, insurance).

## Capabilities and Constraints
Corner-adjustable scan, filters, per-page OCR and translation, three PDFs, folders and tags, trash, ranked and explained search, saved chats with page sources, AI naming and sorting only when clicked, per-page translation status. Frontend is React, Vite and TypeScript with hash routing, served by FastAPI; it must keep working offline (no CDN, no webfonts). The cuppa-ui kit's theme hooks (`ui-flavor`, `ui-accent`, `ui-radius`) and helpers (`ui.js`) remain in use; the Catppuccin look is not binding. Labels in the UI never name a language.

## Brand Commitments
No existing brand. Names: "Local Scan"; the three PDFs are Original, Translated and Side by side. Binding: it never renames or acts on documents without a click, and nothing leaves the machine.

## Evidence on Hand
Real letters in `data/` (private, never copied into tests, fixtures or design files). No testimonials or public assets exist; do not invent any.

## Product Principles
1. Privacy is visible: it is obvious that everything stays on this PC.
2. Honest state: say what is read, translated or waiting, per page, and what needs starting.
3. One clear next step per document; depth is available but never in the way.
4. The document is the hero: the page image and its text, not chrome.
5. Fast to find: search and chat are first-class, not hidden screens.

## Accessibility & Inclusion
Readable contrast in light and dark (WCAG AA), 44px touch targets on the phone, keyboard use on the PC, reduced motion honoured.
