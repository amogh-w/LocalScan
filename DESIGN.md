---
name: Local Scan
description: A briefcase for scans. Catppuccin surfaces, one lavender action, compartments one step away.
colors:
  accent-lavender: "#b4befe"
  accent-solid: "#b4befe"
  accent-ink: "#b4befe"
  ground-mantle: "#181825"
  card-base: "#1e1e2e"
  control-surface0: "#313244"
  control-surface1: "#45475a"
  border-surface2: "#585b70"
  ink-text: "#cdd6f4"
  ink-muted: "#c3cce9"
  on-accent-crust: "#11111b"
  state-done-green: "#a6e3a1"
  state-reading-yellow: "#f9e2af"
  state-attention-red: "#f38ba8"
  state-draft-blue: "#89b4fa"
  green-ink: "#a6e3a1"
  red-ink: "#f38ba8"
  yellow-ink: "#f9e2af"
  compartment-peach: "#fab387"
  compartment-teal: "#94e2d5"
  compartment-blue: "#89b4fa"
  compartment-green: "#a6e3a1"
  compartment-chats-mauve: "#cba6f7"
  compartment-trash-overlay: "#7f849c"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  title:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.375
  label:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.25
  caption:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.25
rounded:
  case-tab: "4px"
  ctl: "12px"
  card: "20px"
  sheet: "28px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "20px"
components:
  button-scan:
    backgroundColor: "{colors.accent-solid}"
    textColor: "{colors.on-accent-crust}"
    typography: "{typography.display}"
    rounded: "{rounded.ctl}"
    height: "6.5rem"
    padding: "0 1.25rem"
  button-secondary:
    backgroundColor: "{colors.control-surface0}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
    height: "3.25rem"
    padding: "0 1.25rem"
  button-secondary-hover:
    backgroundColor: "{colors.control-surface1}"
  case-item:
    backgroundColor: "{colors.card-base}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
    height: "3.5rem"
    padding: "0 16px"
  recent-thumb:
    backgroundColor: "{colors.control-surface0}"
    rounded: "{rounded.ctl}"
    width: "180px"
    height: "240px"
  search-field:
    backgroundColor: "{colors.control-surface0}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
  app-bar:
    backgroundColor: "{colors.card-base}"
    textColor: "{colors.ink-text}"
---

# Design System: Local Scan

## Overview

**Creative North Star: "The Aktentasche"** (the briefcase)

Local Scan is a case you open to find your latest letters and one very large Scan button. Capture comes first. The compartments (folders, saved chats, trash) sit one step below, and the full document grid follows. It should not read as a timetable, a settings page or a dashboard. It stays calm, soft and large-radiused, with bold humanist system type and a single lavender action on the page.

The palette is Catppuccin only (a user steer, not a default). The cuppa-ui kit remains the plumbing: its theme hooks (`ui-flavor`, `ui-accent`, `ui-radius`), `ui.js` and its token layer. This file records the Catppuccin look that sits on top. Hex values in the frontmatter are Mocha with the default lavender accent. Latte, Frappe and Macchiato come from the same `--ctp-*` variables; the sidecar lists the Latte counterparts.

The world now covers all four screens: the Library (`#/`, its sidebar and search), the document page, chat and Settings. They share the same layers, the dot-plus-word status, sentence-case labels, text-labelled navigation and the one-filled-action rule. The Library home is the fullest expression (case, compartments, paper stacks); the other screens use the same parts in plainer arrangements.

**Key Characteristics:**
- Layers go mantle (page), base (cards, app bar, sidebar), surface0 (controls and thumbnails). Depth comes from tone, not shadow.
- One filled lavender button per screen region. State colors (green, yellow, red, blue) appear as small dots with text, never as fills.
- Large soft corners (12 / 20 / 28px) with one deliberate exception, the 4px tab corner on compartments.
- Tabular figures for counts. Sentence-case labels everywhere; no uppercase kickers.
- Status is a dot plus a word on every screen, including service rows and the document page.
- Real page thumbnails, not icons, stand for documents.

## Colors

Catppuccin on three tonal layers, with the lavender accent doing one job.

### Primary
- **Lavender Accent** (`accent-lavender`): the user-switchable accent (default lavender, any of the 12 Catppuccin accents via `ui-accent`; in Settings > Appearance the accent picker sits behind a disclosure that shows the current accent name). Used for focus rings, selected borders, hover borders on compartments and search-match highlight at 35% mix.
- **Solid Accent** (`accent-solid`): the accent as a fill under crust text. Equal to the accent in Macchiato and Mocha. In Latte it is the accent mixed 62% with black, so that crust text on it reaches 4.5:1 for every accent. Used only by filled buttons, solid badges and pressed chips.
- **Accent Ink** (`accent-ink`): the accent as text (plain and tinted buttons, tile-title hover, accent name). Equal to the accent in Mocha and Macchiato, 60% mixed with black in Latte, 50% mixed with text in Frappe. These tokens exist to fix WCAG AA failures.
- **Semantic inks** (`green-ink`, `red-ink`, `yellow-ink`): green, red and yellow as text (service "running" text, warning chips, page squares marked read or hard to read). Equal to the Catppuccin color in Mocha and Macchiato; in Latte each is mixed 55 to 60% with black; in Frappe red is mixed 55% with text and green stays plain (the kit's per-flavor values). Dots and fills use the plain `--ctp-*` color; text uses the ink.

### Neutral
- **Mantle Ground** (`ground-mantle`): the page behind everything.
- **Base Card** (`card-base`): app bar, sidebar, cards, chat dock, compartments (tinted).
- **Surface Control** (`control-surface0`, hover `control-surface1`): secondary buttons, search field, search hits, thumbnail backing.
- **Surface Border** (`border-surface2`): outlines and table rules.
- **Ink** (`ink-text`) and **Muted Ink** (`ink-muted`): body text, and secondary text. `--muted` is subtext0 mixed 25% into text, so secondary text reaches 4.5:1 on mantle, base and surface0 in every flavor. This token is new and fixes a contrast failure.
- **Crust** (`on-accent-crust`): text on solid accent, red and other filled buttons.

### State and compartment colors
- **Done Green**, **Reading Yellow**, **Needs-a-look Red**, **Draft Blue** (plus overlay grey for off and yellow for queued): the 8px status dot before "Translated", "In progress", "Needs a look", "Ready to translate", and on the document page and service rows ("Running", "Stopped"). The dot is always paired with a text word.
- **Compartment colors** (peach, teal, blue, green in turn for the first four top-level folders; mauve for Saved chats; overlay1 grey for Trash): each sets `--c` on a compartment, which gives it a 12% fill, a 45% border and a colored icon.

### Named Rules
**The Catppuccin-Only Rule.** Every color is a `--ctp-*` variable or a mix of them. Never raw hex in components.

**The One Action Rule.** Lavender (the accent) fills one control per region (Scan a letter on the Library home, New scan inside a folder). Everything else beside it is surface0.

**The Dot Plus Word Rule.** Status is a small colored dot with a text label, never color alone and never a tinted or full-color pill. This holds on the Library, the document page (header engine status, translate status) and Settings service rows.

## Typography

**Display font:** Bricolage Grotesque Variable (`--display`), bundled with the app so it works offline, at weight 700 to 800 with tight tracking, for the wordmark, view titles, section labels, scan button, tile titles and counts. **Body and label font:** the platform system sans. The kit decides colour only; type, shape, scale and motion are Local Scan's own.

**Character:** a bold humanist system voice: tight tracking on large titles, 600 to 700 weights for anything that names a thing, 400 only for running text. A user text-size multiplier (`--ts`, Settings > Appearance) scales the kit's px scale, so use rem or the kit's type classes, not fixed px, for new text.

### Hierarchy
- **Display** (700, 1.5rem, 1.1): the Scan a letter button label only.
- **Headline** (700, 1.375rem, tracking -0.015em): app name in the bar and the view title (`h1`, `.lib-title`).
- **Title** (600, 0.875 to 1rem, 1.25): document names on recent items (2-line clamp) and tiles, compartment names.
- **Body** (400, 17px, 1.375): running text. Search snippets are 0.9em at 1.45.
- **Label** (700, 0.9375rem, muted): section headings "Recent scans" and "Your case", the sidebar groups, the Organize and Translate headings on the document page, and the Compare captions (0.8125rem). Sentence case, no uppercase, no letter-spacing.
- **Caption** (700, 0.75rem): status words beside the dot.

### Named Rules
**The Tabular Count Rule.** Any count (folder size, chat count, trash count) uses `font-variant-numeric: tabular-nums` and sits at the trailing edge of its row in muted ink.

## Layout

The Library is a two-column grid: a 260px sidebar (folder tree, tags, phone QR) in a base-colored card, and a main column that scrolls on its own. The screen is capped at 1440px (`--page-max`); other screens cap at 860px. Gaps are 16px for the page, 12px between main-column blocks, 10px between the home actions, 14px between recent items and 20px by 10px in the compartment grid.

The document page is built around the letter: a 124px filmstrip of page thumbnails (number, tick when translated, amber mark when hard to read, and a dashed Add tile at the end), the page itself in the wide middle column, and a 340px right column that says the next step. Two views, Fix scan (Corners, Cleaned) and Read (Translation, Compare), with colour, Auto edges, Whole photo, rotate and delete under the page, and the pager at the bottom. The right column reads top to bottom: Translate (one filled button, progress, helper status only when something is off, Just this page), the PDFs as a result block only when they exist, then Organize (folder and tags). Below 1000px the panels are three tabs (Pages, Page, Translate), the Page tab opens first and a filled action bar under the page offers Translate or Open the PDFs. Sideways phones put the page left and the controls in a scrolling column on the right.

The home view (`All documents`, not searching) reads top to bottom: a content header (view title with count, then the search field, right-aligned, up to 26rem), the action row, "Recent scans", "Your case", then the document grid (`repeat(auto-fill, minmax(280px, 1fr))`, 12px gap). Adaptation from the direction contract: the search field sits in the content header, not the top bar, because it shares that row with the view title and its count and scopes to the open folder or tag.

On desktop the search field lives in the content header beside the view title, not in the top bar. This adapts the direction contract, which put it in the top bar. The top bar carries only the menu button (below 800px), the name, and Chat and Settings as icon plus text label. Search stays scoped to the open view.

Responsive behavior: below 800px the sidebar becomes a drawer opened from the top-bar menu button. Below 600px every bar label (Chat, Settings, and the Library or Back link on other screens) drops to its icon. Below 560px the search field takes its own full-width row, the action row moves above the header, and recent items shrink to 150px by 200px thumbnails. Under `pointer: coarse`, small buttons and icon buttons grow to a 44px hit area.

Document phone layout: below 1000px the panels are tabs. Below 600px the header engine pills hide and reappear, with names and states shown, at the top of the Document tab. Up to 1000px the PDF buttons box is sticky at the bottom of its panel on the base color so the PDFs stay in reach. Below 480px the Page panel's view switch (Crop, Preview, Translated, Compare) keeps all icons but shows only the chosen view's name.

## Elevation & Depth

Tonal layering. Mantle, then base, then surface0 carry all depth. The only shadow in the Library is the kit's soft `--shadow-1` (`0 1px 2px rgb(0 0 0 / 0.14)`) under recent thumbnails, which sit on a "stack" of two tilted surface0 and surface1 sheets (rotated -2.5 and +2 degrees) that suggest a pile of pages. Raised cards, menus and modals use the kit's `--shadow-2` and `--shadow-3`.

### Named Rules
**The Flat-Until-Lifted Rule.** Compartments, buttons and tiles have no shadow at rest. Only thumbnails carry the hairline shadow, and a hover lifts them 3px (transform only).

## Shapes

Paper is sharp, the case is round. Page thumbnails and sheets have a 3px corner (`--r-paper`) and a real drop shadow; buttons and search are pills; compartments, cards and the Scan button are 22px (`--r-card`); sheets and modals 30px. The Scan button carries scanner crop marks in two corners that move apart on hover. Tokens are Local Scan's own and still scale with the radius setting. All three scale with the user's radius setting (`--r-scale`). Badges, chips and dots are fully round.

The signature is the **case tab**: a compartment has a 4px top-left corner and 12px on the others, and a small rounded tab (44% width, 10px high, 8px top radius) rises above its top-left edge, like a folder or the pocket of a briefcase. Tab and body share the same tint and border.

## Components

### Buttons
- **Scan a letter** (`button-scan`): the one filled lavender action. 6.5rem high, 1.5rem 700 label above a 2rem camera icon, flexes widest (3 parts of the row, minimum 18rem).
- **Secondary** (`button-secondary`): Import PDF and Ask your documents. 3.25rem high, surface0, 700 label, flex 1 with a 10rem minimum.
- **Hover:** filled gets `brightness(1.1)`, gray goes surface0 to surface1. Press scales to 0.97. Transitions are transform, background, filter and opacity at 0.15s on `--ease` (`cubic-bezier(0.16, 1, 0.3, 1)`), an exponential ease-out with no overshoot or bounce; the kit's legacy `ease-spring` utility name resolves to the same curve. Reduced motion collapses durations to near zero.
- **Tinted, plain, danger-tinted:** kit variants. Tinted uses the accent at 15% under accent ink. Danger-tinted uses red at 15%.

### Recent scans
A horizontal, snap-scrolling strip of items 180px wide (150px on phones): a 240px page thumbnail (cover, top-aligned) over a 2-line name and a status dot with its word. The thumbnail has the paper-stack effect described in Elevation.

### Compartments (`case-item`)
A 3.5rem row: colored icon, name, and a right-aligned tabular count. Fill is 12% of its color on the base, border is 45%. Hover shows an accent border. Shown for up to four top-level folders, then Saved chats, then Trash.

### Inputs / Fields
The kit `field` (surface0, 12px) with a leading search icon at 1rem in muted ink and a trailing clear button. Focus shows the accent border and a 2px accent ring at 60%. Search results are surface0 rows at card radius; matched words are marked with the accent at 35%.

### Navigation
The app bar is base-colored, sticky, with a bottom 1px surface0 rule, the name at headline weight, and plain-style buttons with an icon and a text label: Chat and Settings on the Library, "Library" or "Back" with a chevron on the document, chat and Settings screens. The sidebar uses the kit `side-item`, with sentence-case group labels. Selection and drag use accent borders.

### Service rows (Settings > Services)
Flat rows divided by a 1px surface0 rule, not nested cards: icon and name, a dot-plus-word state (the word in green ink when running), then Start, Stop and log actions. Logs sit in a crust-colored monospace block at control radius. Loading uses a skeleton of the row height.

### Document page parts
- **Status:** the header engine pills and the translate status show a dot and a word (engine pill: 8px dot, name, state, a Start link in accent ink). Page squares in Translate use a 25% tint of green or yellow with the matching ink and a key beside them.
- **Organize and Translate:** sentence-case headings; one filled button in Translate; PDF buttons (Original, Translated, Side by side) always shown, disabled until done.
- **Compare:** two figures with a muted 0.8125rem 700 caption each.

### Chat empty state
Choosing documents is by picture: the recent-scan items (paper-stack thumbnails, 132px by 168px, centered and wrapping) sit under a 1.375rem 700 title and a large accent icon. Selected documents become chips above the input.

### Document tiles
Cards with a 2px border (accent when selected), a 190px page thumbnail on mantle, a 2-line title, muted meta, and a footer of PDF buttons or one next step. Select boxes appear on hover.

## Do's and Don'ts

### Do:
- **Do** use only `--ctp-*` variables and the kit tokens (`--accent`, `--accent-solid`, `--accent-ink`, `--muted`, `--r-ctl|card|sheet`, `--ease`). The kit's `kit.css` and `palette.css` are copies and are not edited. Put local styles in `app.css`.
- **Do** use `--accent-solid` for fills with crust text and `--accent-ink` for accent-colored text. Never put `--accent` text on a light surface.
- **Do** use `--muted` for all secondary text.
- **Do** show a document as its first-page thumbnail wherever one exists.
- **Do** animate only transform and opacity with the kit's durations and `var(--ease)`, and honor reduced motion.
- **Do** keep the 44px touch target under `pointer: coarse` and keep the search field in the content header on desktop.
- **Do** use `--green-ink`, `--red-ink` and `--yellow-ink` when a semantic color is text, and the plain `--ctp-*` color for dots.
- **Do** give back links and bar buttons a text label with the icon, hiding the label only below 600px.
- **Do** put the accent picker behind a disclosure and show the accent name in its summary.

### Don't:
- **Don't** add a second filled accent button beside Scan a letter.
- **Don't** convey status by color alone; keep the word beside the dot.
- **Don't** add a second theme switcher. Flavor, accent and radius go through the kit's `theme.js` hooks.
- **Don't** use hard offset shadows, uppercase eyebrows above sections or glyph icons. Icons are Lucide.
- **Don't** nest cards inside cards (service rows are flat rows) or use tinted status pills.
- **Don't** use a bounce or overshoot curve; `--ease` is the only curve.
