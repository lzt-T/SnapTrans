---
version: 1
slug: "apps-tauri-app-src-app-tsx"
primary_target: "apps/tauri-app/src/App.tsx"
related_targets: ["apps/tauri-app/src/pages/translate/index.tsx","apps/tauri-app/src/pages/voice/index.tsx","apps/tauri-app/src/pages/history/index.tsx","apps/tauri-app/src/pages/screenshot-popup/index.tsx","apps/tauri-app/src/pages/capture/index.tsx","apps/tauri-app/src/components/SettingsDialog/index.tsx","apps/tauri-app/src/components/UpdateDialog/index.tsx"]
---

# SnapTrans Main Workspace & Companion Surfaces

- Mode: Operate
- Scope: `apps/tauri-app` (词句翻译、实时语音、历史与生词本、桌面截图框选、桌面截图结果浮窗、设置弹窗、更新弹窗，含浅色与深色主题及移动端适配)
- Audience: 面向大众的日常跨语言效率用户

## Direction contract

- THESIS: Monochrome Ink Deck — calm porcelain-and-charcoal unified split workspace replacing generic indigo/pill SaaS templates, elevating bilingual clarity and instant C-end lookup across desktop, floating popup, and mobile.
- OWN-WORLD: Light warm porcelain `#f6f6f4` canvas, pure white `#ffffff` input surface, warm mist `#f9f9f7` translation surface, `#18181b` charcoal primary CTA; Dark deep obsidian `#0b0b0d` canvas, lifted slate `#1c1c22` input surface, calm `#111115` translation surface, `#f4f4f5` ivory primary CTA; bespoke viewfinder-bracket `S` brand mark; subtle `1px` hairlines, warm amber star, muted rose recording/error states.
- STORY: Everyday cross-language users immediately trust the serene workspace, paste or type or trigger screenshot/voice translation in one step, scan structured dictionary output or clean bilingual streams effortlessly, and stay focused across light and dark sessions.
- FIRST VIEWPORT: 52px streamlined top bar (Snap Frame icon + SnapTrans, centered recessed `翻译/语音/记录` pill switcher, sun/moon toggle + settings gear) above one unified `16px`-rounded split deck: left header holds only language selector (`source ⇄ target`) + quiet clear; right header holds `智能/词典/句子` + star/copy + secondary outline `截图 Alt+S`; single high-contrast primary `翻译` button anchored bottom-right of left pane; mobile collapses to uncluttered single column hiding desktop shortcuts.
- FORM: User-pinned Monochrome Ink Deck (C-end refined); `seed: none (pinned)` "你觉得我这个风格如何？ / 先补出修正预览图 / 可以" (approved comps: `.impeccable/mocks/decision/fix-desktop-light.png`, `fix-desktop-dark.png`, `fix-mobile-portrait.png`, `c-end-voice.png`, `c-end-history.png`, `c-end-popup.png`).
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
