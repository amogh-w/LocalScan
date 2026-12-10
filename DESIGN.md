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

Local Scan's Library is a case you open to find your latest letters and one very large Scan button. Capture comes first. The compartments (folders, saved chats, trash) sit one step below, and the full document grid follows. It should not read as a timetable, a settings page or a dashboard. It stays calm, soft and large-radiused, with bold humanist system type and a single lavender action on the page.

The palette is Catppuccin only (a user steer, not a default). The cuppa-ui kit remains the plumbing: its theme hooks (`ui-flavor`, `ui-accent`, `ui-radius`), `ui.js` and its token layer. This file records the Catppuccin look that sits on top. Hex values in the frontmatter are Mocha with the default lavender accent. Latte, Frappe and Macchiato come from the same `--ctp-*` variables; the sidecar lists the Latte counterparts.

Only the Library (`#/`, its sidebar and search) has been rebuilt in this world. The document, chat and settings screens still carry the older look and are not yet redone. Treat the Library as the pattern for them, not as a description of them.

**Key Characteristics:**
- Layers go mantle (page), base (cards, app bar, sidebar), surface0 (controls and thumbnails). Depth comes from tone, not shadow.
- One filled lavender button per screen region. State colors (green, yellow, red, blue) appear as small dots with text, never as fills.
- Large soft corners (12 / 20 / 28px) with one deliberate exception, the 4px tab corner on compartments.
- Tabular figures for counts. Sentence-case labels.
- Real page thumbnails, not icons, stand for documents.

## Colors

Catppuccin on three tonal layers, with the lavender accent doing one job.

### Primary
- **Lavender Accent** (`accent-lavender`): the user-switchable accent (default lavender, any of the 12 Catppuccin accents via `ui-accent`). Used for focus rings, selected borders, hover borders on compartments and search-match highlight at 35% mix.
- **Solid Accent** (`accent-solid`): the accent as a fill under crust text. Equal to the accent in Macchiato and Mocha. In Latte it is the accent mixed 62% with black, so that crust text on it reaches 4.5:1 for every accent. Used only by filled buttons, solid badges and pressed chips.
- **Accent Ink** (`accent-ink`): the accent as text (plain and tinted buttons, tile-title hover, accent name). Equal to the accent in Mocha and Macchiato, 60% mixed with black in Latte, 50% mixed with text in Frappe. These two tokens are new and exist to fix WCAG AA failures.

### Neutral
- **Mantle Ground** (`ground-mantle`): the page behind everything.
- **Base Card** (`card-base`): app bar, sidebar, cards, chat dock, compartments (tinted).
- **Surface Control** (`control-surface0`, hover `control-surface1`): secondary buttons, search field, search hits, thumbnail backing.
- **Surface Border** (`border-surface2`): outlines and table rules.
- **Ink** (`ink-text`) and **Muted Ink** (`ink-muted`): body text, and secondary text. `--muted` is subtext0 mixed 25% into text, so secondary text reaches 4.5:1 on mantle, base and surface0 in every flavor. This token is new and fixes a contrast failure.
- **Crust** (`on-accent-crust`): text on solid accent, red and other filled buttons.

### State and compartment colors
- **Done Green**, **Reading Yellow**, **Needs-a-look Red**, **Draft Blue**: the 8px status dot before "Translated", "In progress", "Needs a look" and "Ready to translate". The dot is always paired with a text word.
- **Compartment colors** (peach, teal, blue, green in turn for the first four top-level folders; mauve for Saved chats; overlay1 grey for Trash): each sets `--c` on a compartment, which gives it a 12% fill, a 45% border and a colored icon.

### Named Rules
**The Catppuccin-Only Rule.** Every color is a `--ctp-*` variable or a mix of them. Never raw hex in components.

**The One Action Rule.** Lavender (the accent) fills one control per region (Scan a letter on the Library home, New scan inside a folder). Everything else beside it is surface0.

**The Dot Plus Word Rule.** Status is a small colored dot with a text label, never color alone and never a full-color pill.

## Typography

**Display, Body and Label Font:** the platform system sans (`ui-sans-serif, system-ui, "Segoe UI", sans-serif`). No webfonts, because the app works offline.

**Character:** a bold humanist system voice: tight tracking on large titles, 600 to 700 weights for anything that names a thing, 400 only for running text. A user text-size multiplier (`--ts`, Settings > Appearance) scales the kit's px scale, so use rem or the kit's type classes, not fixed px, for new text.

### Hierarchy
- **Display** (700, 1.5rem, 1.1): the Scan a letter button label only.
- **Headline** (700, 1.375rem, tracking -0.015em): app name in the bar and the view title (`h1`, `.lib-title`).
- **Title** (600, 0.875 to 1rem, 1.25): document names on recent items (2-line clamp) and tiles, compartment names.
- **Body** (400, 17px, 1.375): running text. Search snippets are 0.9em at 1.45.
- **Label** (700, 0.9375rem, muted): section headings "Recent scans" and "Your case". Sentence case, no uppercase, no letter-spacing.
- **Caption** (700, 0.75rem): status words beside the dot.

### Named Rules
**The Tabular Count Rule.** Any count (folder size, chat count, trash count) uses `font-variant-numeric: tabular-nums` and sits at the trailing edge of its row in muted ink.

## Layout

The Library is a two-column grid: a 260px sidebar (folder tree, tags, phone QR) in a base-colored card, and a main column that scrolls on its own. The screen is capped at 1440px (`--page-max`); other screens cap at 860px. Gaps are 16px for the page, 12px between main-column blocks, 10px between the home actions, 14px between recent items and 20px by 10px in the compartment grid.

The home view (`All documents`, not searching) reads top to bottom: a content header (view title with count, then the search field, right-aligned, up to 26rem), the action row, "Recent scans", "Your case", then the document grid (`repeat(auto-fill, minmax(280px, 1fr))`, 12px gap). Adaptation from the direction contract: the search field sits in the content header, not the top bar, because it shares that row with the view title and its count and scopes to the open folder or tag.

On desktop the search field lives in the content header beside the view title, not in the top bar. This adapts the direction contract, which put it in the top bar. The top bar carries only the menu button (below 800px), the name, Chat and Settings. Search stays scoped to the open view.

Responsive behavior: below 800px the sidebar becomes a drawer opened from the top-bar menu button. Below 600px the Chat and Settings labels drop to icons. Below 560px the search field takes its own full-width row, the action row moves above the header, and recent items shrink to 150px by 200px thumbnails. On touch, small buttons and icon buttons grow to a 44px hit area.

## Elevation & Depth

Tonal layering. Mantle, then base, then surface0 carry all depth. The only shadow in the Library is the kit's soft `--shadow-1` (`0 1px 2px rgb(0 0 0 / 0.14)`) under recent thumbnails, which sit on a "stack" of two tilted surface0 and surface1 sheets (rotated -2.5 and +2 degrees) that suggest a pile of pages. Raised cards, menus and modals use the kit's `--shadow-2` and `--shadow-3`.

### Named Rules
**The Flat-Until-Lifted Rule.** Compartments, buttons and tiles have no shadow at rest. Only thumbnails carry the hairline shadow, and a hover lifts them 3px (transform only).

## Shapes

Soft and large. Controls are 12px (`--r-ctl`), cards 20px (`--r-card`), sheets and modals 28px (`--r-sheet`). All three scale with the user's radius setting (`--r-scale`). Badges, chips and dots are fully round.

The signature is the **case tab**: a compartment has a 4px top-left corner and 12px on the others, and a small rounded tab (44% width, 10px high, 8px top radius) rises above its top-left edge, like a folder or the pocket of a briefcase. Tab and body share the same tint and border.

## Components

### Buttons
- **Scan a letter** (`button-scan`): the one filled lavender action. 6.5rem high, 1.5rem 700 label above a 2rem camera icon, flexes widest (3 parts of the row, minimum 18rem).
- **Secondary** (`button-secondary`): Import PDF and Ask your documents. 3.25rem high, surface0, 700 label, flex 1 with a 10rem minimum.
- **Hover:** filled gets `brightness(1.1)`, gray goes surface0 to surface1. Press scales to 0.97. Transitions are transform, background, filter and opacity at 0.15s on `--ease` (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Tinted, plain, danger-tinted:** kit variants. Tinted uses the accent at 15% under accent ink. Danger-tinted uses red at 15%.

### Recent scans
A horizontal, snap-scrolling strip of items 180px wide (150px on phones): a 240px page thumbnail (cover, top-aligned) over a 2-line name and a status dot with its word. The thumbnail has the paper-stack effect described in Elevation.

### Compartments (`case-item`)
A 3.5rem row: colored icon, name, and a right-aligned tabular count. Fill is 12% of its color on the base, border is 45%. Hover shows an accent border. Shown for up to four top-level folders, then Saved chats, then Trash.

### Inputs / Fields
The kit `field` (surface0, 12px) with a leading search icon at 1rem in muted ink and a trailing clear button. Focus shows the accent border and a 2px accent ring at 60%. Search results are surface0 rows at card radius; matched words are marked with the accent at 35%.

### Navigation
The app bar is base-colored, sticky, with a bottom 1px surface0 rule, the name at headline weight, and plain-style Chat and Settings buttons. The sidebar uses the kit `side-item`. Selection and drag use accent borders.

### Document tiles
Cards with a 2px border (accent when selected), a 190px page thumbnail on mantle, a 2-line title, muted meta, and a footer of PDF buttons or one next step. Select boxes appear on hover.

## Do's and Don'ts

### Do:
- **Do** use only `--ctp-*` variables and the kit tokens (`--accent`, `--accent-solid`, `--accent-ink`, `--muted`, `--r-ctl|card|sheet`, `--ease`). The kit's `kit.css` and `palette.css` are copies and are not edited. Put local styles in `app.css`.
- **Do** use `--accent-solid` for fills with crust text and `--accent-ink` for accent-colored text. Never put `--accent` text on a light surface.
- **Do** use `--muted` for all secondary text.
- **Do** show a document as its first-page thumbnail wherever one exists.
- **Do** animate only transform and opacity with the kit's durations and `var(--ease)`, and honor reduced motion.
- **Do** keep the 44px touch target on phones and keep the search field in the content header on desktop.

### Don't:
- **Don't** add a second filled accent button beside Scan a letter.
- **Don't** convey status by color alone; keep the word beside the dot.
- **Don't** add a second theme switcher. Flavor, accent and radius go through the kit's `theme.js` hooks.
- **Don't** use hard offset shadows, uppercase eyebrows above sections or glyph icons. Icons are Lucide.
- **Don't** assume the other screens (document, chat, settings) match this file yet. They still use the earlier look.
