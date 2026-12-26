---
name: SnapTrans
description: Calm monochrome porcelain-and-charcoal split workspace for everyday cross-language translation across desktop and mobile.
colors:
  ink-charcoal: "#18181b"
  ink-charcoal-hover: "#27272a"
  ink-ivory: "#f4f4f5"
  canvas-porcelain: "#f6f6f4"
  surface-white: "#ffffff"
  surface-warm-mist: "#f9f9f7"
  surface-recessed: "#efefe9"
  border-hairline: "#e5e5e0"
  border-strong: "#d4d4ce"
  text-secondary: "#52525b"
  text-muted: "#6b6b72"
  obsidian-canvas: "#0b0b0d"
  obsidian-slate: "#1c1c22"
  obsidian-deep: "#111115"
  obsidian-recessed: "#23232a"
  amber-star: "#d97706"
  amber-tint: "#fef3c7"
  rose-signal: "#e11d48"
  rose-tint: "#fff1f2"
  emerald-ready: "#059669"
  emerald-tint: "#ecfdf5"
typography:
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.625
    letterSpacing: "0em"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  deck: "16px"
  card: "12px"
  control: "8px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-primary:
    backgroundColor: "{colors.ink-charcoal}"
    textColor: "{colors.surface-white}"
    rounded: "{rounded.control}"
    padding: "6px 16px"
  button-primary-hover:
    backgroundColor: "{colors.ink-charcoal-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.control}"
    padding: "4px 10px"
  button-disabled:
    backgroundColor: "{colors.surface-recessed}"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.control}"
    padding: "6px 16px"
  nav-segment-active:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.pill}"
    padding: "4px 14px"
  deck-container:
    backgroundColor: "{colors.surface-white}"
    rounded: "{rounded.deck}"
    padding: "0px"
---

# Design System: SnapTrans

## Overview

**Creative North Star: "The Monochrome Ink Desk"**

SnapTrans removes the visual noise of typical SaaS translators—no purple gradients, no floating card clutter, no developer status badges competing for attention. Every view sits inside a single unified split workspace anchored on calm porcelain-and-charcoal surfaces so words, translations, and real-time captions stay in effortless focus across long daily sessions.

Both light and dark themes share the same architectural calm. Light mode pairs a luminous warm-porcelain canvas with a pure-white input plane and a subtly warmer mist translation plane; dark mode flips polarity into a deep obsidian canvas with a lifted matte-slate input plane and a visibly deeper charcoal translation plane, inverting the single primary action from charcoal ink to crisp ivory.

**Key Characteristics:**
- Monochrome porcelain/charcoal foundation reserving color strictly for semantic state (bookmark amber, live/error rose, success emerald).
- One unified split workspace deck per task view instead of scattered floating boxes.
- Exactly one high-contrast primary action per screen; screenshot capture and secondary utilities sit cleanly in restrained outline chrome.
- Bespoke **Optical Lens** brand mark: two overlapping translucent frosted porcelain-white and smoked obsidian glass plates catching a restrained warm amber-gold refraction glint at their intersection, paired with the desktop screenshot capture viewfinder overlay.
- Everyday consumer copy throughout, with platform-aware shortcuts (`⌘↩` / `Ctrl+Enter`) hidden automatically on touch devices.

## Colors

A strictly restrained monochrome palette tuned for all-day reading contrast, paired with three quiet semantic accents.

### Primary
- **Charcoal Ink** (`ink-charcoal`): Primary brand anchor, viewfinder icon fill, active `翻译` CTA, active screenshot pin, toggle track, and update progress bar in light mode.
- **Charcoal Hover** (`ink-charcoal-hover`): Subtle lift on primary button hover in light mode.
- **Ivory Ink** (`ink-ivory`): Inverted primary CTA fill, primary text, and active viewfinder mark in dark mode.

### Neutral
- **Porcelain Canvas** (`canvas-porcelain`): Outer application backdrop in light mode (`--color-canvas`).
- **Pure White Surface** (`surface-white`): Active input plane, elevated segmented pill, and container fill in light mode (`--color-surface`).
- **Warm Mist Surface** (`surface-warm-mist`): Right-side translation plane, subtle hover row tint, and secondary panel backing in light mode (`--color-surface-subtle`).
- **Recessed Surface** (`surface-recessed`): Segmented tab tracks, disabled button fill, keyboard keycaps, and neutral mode/POS pills (`--color-surface-muted`).
- **Hairline Border** (`border-hairline`) & **Strong Border** (`border-strong`): `1px` structural seams separating deck headers, panes, list rows, and outline controls.
- **Secondary Text** (`text-secondary`) & **Muted Text** (`text-muted`): Accessible metadata, timestamps, placeholders, and character/shortcut counters calibrated above 4.5:1 on white.
- **Obsidian Canvas / Slate / Deep / Recessed** (`obsidian-canvas`, `obsidian-slate`, `obsidian-deep`, `obsidian-recessed`): Low-glare dark-mode layer stack giving unmistakable tonal separation between input (`#1c1c22`) and output (`#111115`).

### Semantic
- **Amber Star** (`amber-star` / `amber-tint`): Bookmark star state for vocabulary entries and permission warning callouts.
- **Rose Signal** (`rose-signal` / `rose-tint`): Active recording pulse dot, stop-recording button, destructive hover tint, and inline error recovery messages.
- **Emerald Ready** (`emerald-ready` / `emerald-tint`): Update-available indicator dot and up-to-date confirmation banner.

### Named Rules
**The Single Ink Anchor Rule.** Never place two solid high-contrast primary buttons side by side in the same viewport. Only the active `翻译` button (or modal confirm action) receives solid `var(--color-accent)` fill; `截图` remains a refined bordered secondary control with a subtle `<kbd>` badge.

**The Semantic-Only Color Rule.** Hue never appears for decoration, section headers, or loading beams. Amber means favorited/warning, rose means recording/error/delete, and emerald means ready/up-to-date.

## Typography

**Display Font:** System UI Sans stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`)
**Body Font:** Same System UI Sans stack
**Label/Mono Font:** Same UI Sans with `tabular-nums` for counters, timers, download sizes, and timestamps

**Character:** Native, crisp CJK-Latin harmony with zero web-font flash and instant cross-platform rendering across Windows, macOS, Linux, and mobile WebViews.

### Hierarchy
- **Headline** (`600`, `1.25rem`, `1.3`, `-0.02em`): Dictionary headword inside structured lookup output.
- **Title** (`600`, `0.9375rem`, `1.4`, `-0.015em`): App wordmark and dialog headers.
- **Body** (`400`, `1rem`, `1.625`, `max 70ch`): Source textarea, translated sentences, and bilingual stream prose.
- **Label** (`500`, `0.75rem`, `1.4`): Navigation tabs, mode toggles, metadata rows, shortcut hints, and POS tags.

### Named Rules
**The Tabular Measurement Rule.** Character counters, recording timers (`01:24`), history timestamps, and download progress metrics always apply `tabular-nums` so numbers never shift horizontally during live updates.

## Layout

- **Top Shell:** Single centered `52px` (`h-13`) bar (`max-w-5xl`, `px-3 sm:px-6`) holding the brand mark left, recessed segmented navigation (`翻译 / 语音 / 记录`) centered, and theme toggle + settings icons right. Optional update badge sits quietly beside the theme toggle.
- **Unified Split Deck (Translate):** Single `max-w-5xl` container switching from stacked `grid-cols-1` on mobile to balanced `md:grid-cols-2` on desktop (`>=768px`). Left deck header (`h-12`) holds **only** the language selector + quiet `清空` so long language pairs (`西班牙语 ⇄ 简体中文`) never collide at the default `920px` window width; mode tabs (`智能 / 词典 / 句子`) live cleanly on the right header on desktop and in a dedicated slim strip on mobile.
- **Companion Views:** Voice and History use `max-w-4xl` unified decks filling the remaining viewport height with internal scrolling and fixed toolbars.
- **Mobile Streamlining:** Touch/mobile environments hide desktop keyboard shortcut hints, the desktop `截图` button, the left `最近翻译` block, and the right starter-phrase cards so the first viewport remains uncluttered and thumb-friendly.
- **Screenshot Popup:** Independent compact window topped by an ultra-thin `36px` (`h-9`) draggable frosted toolbar over either full-bleed canvas overlay or stacked `rounded-xl` comparison cards.

## Elevation & Depth

SnapTrans is flat-by-default with crisp hairline layering. Most containers declare elevation once via a `1px` `var(--color-border)` border rather than combining wide soft shadows with borders.

### Shadow Vocabulary
- **Floating Control Island** (`shadow-md` light / `0 10px 28px rgba(0,0,0,0.45)` dark): Reserved for the floating voice recording pill so it detaches clearly above the caption sheet without a hard outer border.
- **Active Segment Pill** (`shadow-xs`): Subtle tactile lift for the selected tab inside recessed `var(--color-surface-muted)` tracks.

### Named Rules
**The One-Elevation Rule.** Never stack a wide drop shadow over a `1px` border on the same card. Use hairline borders for resting decks/cards and tonal contrast (`#ffffff` vs `#f9f9f7`; `#1c1c22` vs `#111115`) to express hierarchy.

## Shapes

- **Unified Deck:** Gently curved architectural container (`16px` / `rounded-2xl`).
- **Inner Cards, Dialog Content & Example Blocks:** Balanced `12px` (`rounded-xl`).
- **Buttons, Selects & Keycap Badges:** Crisp `8px` (`rounded-lg`) and `6px` (`rounded-md`).
- **Small Controls & Nav Tracks:** Full pills (`9999px` / `rounded-full`) reserved strictly for segmented switchers, search inputs, circular icon buttons, and the voice control island.
- **Viewfinder Motif:** Four L-shaped `stroke-linecap="round"` corner brackets retained specifically for the desktop screenshot capture overlay, paired with the **Optical Lens** app icon and `BrandMark`.

## Components

Interactive primitives are built on **shadcn/ui** (`radix-ui` + `class-variance-authority` under `apps/tauri-app/src/components/ui/`) themed directly through the Monochrome Ink CSS custom properties.

### Buttons
- **Source:** `src/components/ui/button.tsx` (`Button` / `buttonVariants` with `default`, `outline`, `subtle`, `ghost` variants and `default`, `sm`, `xs`, `icon`, `icon-sm` sizes).
- **Shape:** Gently crisp (`8px` radius) for action buttons; circular (`9999px`) for compact icon buttons.
- **Primary (`default`):** Solid `var(--color-accent)` fill with inverted `var(--color-accent-foreground)` text, `px-4 py-1.5` (`6px 16px`).
- **Secondary (`outline` / `subtle`):** `var(--color-surface)` fill with `1px var(--color-border-strong)` or `var(--color-border)` stroke, used for `截图` (`<kbd>` inside), `粘贴并翻译`, and retry/check-update actions.
- **Disabled:** Legible recessed fill (`var(--color-surface-muted)`) with `1px var(--color-border-strong)` outline and `var(--color-ink-muted)` text.
- **Hover / Focus:** `150ms` snappy color transition, subtle `active:scale-[0.98]`, and visible `focus-visible:ring-2`.

### Select Dropdown
- **Source:** `src/components/ui/select.tsx` (Radix `Select` with `Portal` popup).
- **Trigger:** Compact monochrome button with rotating `ChevronDown` icon (`150ms`); borderless inside grouped language-pair capsules, bordered on standalone popup and settings rows.
- **Menu Surface:** `12px` (`rounded-xl`) `var(--color-surface)` container with `1px solid var(--color-border)`, keyboard navigation, highlighted item tint (`var(--color-surface-muted)`), and right-aligned `Check` indicator for the active locale. Mounted via Portal so it never clips inside the unified deck or `36px` screenshot popup.

### Dialog & Switch
- **Dialog (`src/components/ui/dialog.tsx`):** Radix `Dialog` with `bg-black/35 backdrop-blur-xs` (`dark:bg-black/60`) overlay, centered `16px` (`rounded-2xl`) `var(--color-surface)` container (`inset-0 m-auto h-fit` so `modal-enter` scale/translate animation never conflicts with centering), native focus trapping, and `Esc` dismissal.
- **Switch (`src/components/ui/switch.tsx`):** Radix `Switch` (`h-5 w-9 rounded-full`) shifting from `var(--color-border-strong)` to `var(--color-accent)` with inverted thumb contrast.

### Segmented Navigation & Mode Tracks
- **Style:** Recessed `var(--color-surface-muted)` pill container with `4px` (`p-1`) or `2px` (`p-0.5`) padding.
- **State:** Active tab elevates with `var(--color-surface)` fill, `var(--color-ink)` text, and subtle `shadow-xs`.

### Unified Split Deck
- **Corner Style:** `16px` (`rounded-2xl`) with `overflow-hidden`.
- **Border:** Single `1px solid var(--color-border)` outer and internal hairline dividers.
- **Background:** Input pane `var(--color-surface)`; output pane `var(--color-surface-subtle)`.

### Dictionary Result
- Structured automatically from word-mode stream output: bold headword + muted `tabular-nums` IPA, soft neutral POS pill (`n.`, `v.`, `adj.`, `n.f.`), and a softly inset `rounded-xl` bilingual example card. Falls back cleanly to readable `max-w-[70ch]` prose when unstructured.

### Voice Control Island
- Floating pill pairing `tabular-nums` timer, `44px` circular mic/stop control (solid ink when idle, rose `#e11d48` with subtle ping ring while recording), and a live monochrome `WaveformCanvas` (`#18181b` light / `#e4e4e7` dark).

### Screenshot Popup Toolbar & Scan Beam
- `36px` frosted translucent bar with `backdrop-blur-md`, compact target-language selector, `原图 / 对照` switch, and quiet peek/copy/star/pin/close buttons. Loading state sweeps a neutral silver-white beam rather than colored neon.

### Toast HUD Feedback
- **Source:** `src/components/ui/toaster.tsx` (`AppToaster`, styled via `.snaptrans-toaster` / `.snaptrans-toaster-compact` in `src/index.css`).
- **Surface & Semantics:** Porcelain Glass frosted pill with `richColors` disabled — `rgba(255,255,255,0.94)` with `backdrop-blur(12px)`, hairline `rgba(24,24,27,0.1)` border, and soft diffused shadow in light mode; frosted `rgba(28,28,34,0.92)` with `rgba(255,255,255,0.12)` hairline border in dark mode. Semantic color appears strictly on the leading status icon via CSS custom properties (`--color-success`, `--color-danger`, `--color-star`, `--color-ink-secondary`).
- **Sizing & Corners:** Content-adaptive `fit-content` width clamped to viewport limits (no fixed `356px` empty gap), slim `7px 13px` padding, `12px` radius (`rounded-xl`), and subtle tonal action buttons (`rgba(24,24,27,0.07)` light / `rgba(255,255,255,0.12)` dark) for interactive prompts (`撤销`, `导出 CSV`).
- **Placement & Rhythm:** Split strictly by viewport width: wide viewports (`>=640px`, desktop and landscape tablet) anchor at `bottom-right` to clear the `52px` top bar and centered dialogs; narrow viewports (`<640px`, portrait phone and narrow desktop) anchor at `top-center` with `10px` top clearance (`env(safe-area-inset-top) + 10px` on iOS only, since Android consumes native WindowInsets). Screenshot pin windows use the `compact` variant (`bottom-center` in overlay mode, `bottom-right` in expanded card mode). Default duration is `2800ms`, extended to `4500ms` for action-bearing toasts.

## Do's and Don'ts

### Do:
- **Do** keep the left translate header dedicated to the language selector and quiet clear action so long language names remain spacious at `920px`.
- **Do** maintain semantic-only color usage: amber for favorites/warnings, rose for active recording/errors/deletion, emerald for ready/up-to-date.
- **Do** keep transition timings crisp (`150ms–200ms` with `cubic-bezier(0.2, 0.8, 0.2, 1)`) and honor `prefers-reduced-motion`.
- **Do** hide desktop keyboard shortcuts, screenshot trigger, and heavy empty-state card stacks on mobile screens.
- **Do** theme browser defaults (`::selection`, `caret-color`, scrollbars, `tabular-nums`) from the palette tokens.

### Don't:
- **Don't** reintroduce purple, indigo, or decorative multi-color gradients anywhere in controls, scan beams, or active states.
- **Don't** place a developer model ID or permanent status badge in the main top bar; keep everyday Chinese style names inside Settings.
- **Don't** use one-sided colored vertical bars on rounded cards; denote live voice items with a leading pulsing dot and inline label.
- **Don't** stack wide drop shadows on top of `1px` borders on resting cards.
- **Don't** expose internal model codes or technical parameter names in user-facing UI copy.
