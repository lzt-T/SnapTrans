# Design

## Context

当前项目在 `apps/tauri-app/src/App.tsx:269` 与 `apps/tauri-app/src/pages/screenshot-pin/index.tsx:120,276` 三处直接挂载了 Sonner v2（`^2.0.7`）的默认 `<Toaster position="top-center" richColors closeButton={false} />`。业务代码通过 `import { toast } from 'sonner'` 触发提示（分布在 `useTranslate.ts`、`useVoiceTranslate.ts`、`useHistory.ts`、`useScreenshotPin.ts`、`useTtsStore.ts`、`SettingsDialog`、`UpdateDialog`、`App.tsx`）。

具体动机与影响范围见 [proposal.md](proposal.md)；行为契约见 [specs/toast-feedback/spec.md](specs/toast-feedback/spec.md)。

检查 `node_modules/sonner/dist/styles.css` 与 `index.d.ts` 确认了以下关键上游行为约束：
- Sonner 默认在 `[data-sonner-toaster]` 与 `[data-sonner-toast]` 上硬编码 `width: var(--width)`（默认 `356px`）。
- 在 `@media (max-width: 600px)` 断点下，Sonner 强制将容器设成 `width: 100%`、单条 toast 设成 `width: calc(100% - var(--mobile-offset-left) * 2)`。
- `[data-sonner-toast]` 为 `position: absolute`；若仅把 `width` 改为 `fit-content` 而不重设水平定位锚点，会导致居中模式向左偏移。
- `useScreenshotPin.ts` 在 `pin:activate` 事件中直接操作 `document.documentElement.classList.toggle('dark', shouldDark)`，不完全依赖 `useSettingsStore`。

## Goals / Non-Goals

**Goals:**
- 通过单一组件 `apps/tauri-app/src/components/ui/toaster.tsx`（`AppToaster`）统一主窗口与截图贴图窗口的 Toast 表现。
- 在不改动 Sonner 依赖及业务层 `toast.*` 调用方式的前提下，实现真正的 `fit-content` 自适应宽度、反色炭墨 HUD 外观、语义图标着色与按端定位避让。
- 保证应用内深浅色切换在主窗口和截图贴图窗口均实时同步到 Toast。

**Non-Goals:**
- 不替换 Sonner 底层库，不自研堆叠/拖拽手势引擎。
- 不修改 Rust/Tauri 后端代码，也不改动现有业务提示文案。
- 不在本变更中重构所有 `toast.*` 调用站点（仅调整 `useHistory.ts` 中 2 处带操作按钮的 Toast 时长）。

## Decisions

### 1. 作用域 CSS 覆写实现真正 `fit-content` 自适应宽度
- **选择**：在 `apps/tauri-app/src/index.css` 中新增 `.snaptrans-toaster` 与 `.snaptrans-toaster-compact` 作用域样式，显式覆写 Sonner 在默认态与 `@media (max-width: 600px)` 下的宽度与定位规则：
  - `[data-x-position='center']`：`ol` 设为 `left: 0; right: 0; transform: none; width: 100%; pointer-events: none;`，`li[data-sonner-toast]` 设为 `left: 0; right: 0; margin-inline: auto; width: fit-content; max-width: min(400px, calc(100vw - 24px)); pointer-events: auto;`。
  - `[data-x-position='right']`：`ol` 设为 `right: var(--offset-right); left: auto; width: min(380px, calc(100vw - 32px)); pointer-events: none;`（`compact` 模式为 `calc(100vw - 16px)`），`li[data-sonner-toast]` 设为 `right: 0; left: auto; width: fit-content; max-width: min(380px, calc(100vw - 32px)); pointer-events: auto;`。
  - `.snaptrans-toaster-compact`：覆盖 `max-width: calc(100vw - 16px)`、`font-size: 12px`、内边距 `6px 10px`、图标 `14px`。
  - 在 `@media (max-width: 600px)` 内再次保持以上 `fit-content` + `pointer-events` 规则，彻底覆盖 Sonner 默认拉满宽度行为。
- **原因**：`[data-sonner-toast]` 是绝对定位元素，使用 `left: 0; right: 0; margin-inline: auto;` 搭配 `width: fit-content;` 是避免居中偏移且不影响 Sonner 垂直堆叠 `transform` 计算的最稳妥方案。
- **替代方案**：使用 `unstyled` 模式完全重写所有样式——需要自行重建堆叠、展开、悬停与滑出关闭的所有定位样式，维护成本远高于精准作用域覆写。

### 2. 轻盈磨砂瓷白/炭灰配色与语义 token 图标
- **选择**：禁用 `richColors`，采用与「墨白一体台」同调的磨砂玻璃胶囊（Porcelain Glass）：
  - 浅色模式下：`background: rgba(255, 255, 255, 0.94)`、`backdrop-filter: blur(12px)`、`color: var(--color-ink, #18181b)`、`border: 1px solid rgba(24, 24, 27, 0.1)`、`box-shadow: 0 4px 16px rgba(24, 24, 27, 0.08), 0 1px 3px rgba(24, 24, 27, 0.05)`。
  - 深色模式下：`background: rgba(28, 28, 34, 0.92)`、`color: #f4f4f5`、`border: 1px solid rgba(255, 255, 255, 0.12)`、`box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42)`。
  - 圆角统一 `12px`（对齐 `DESIGN.md` 的 `--radius-card`），内边距收紧为 `7px 13px`（`compact` 为 `5px 10px`）。
  - 操作按钮（`[data-button]`）：浅色使用 `rgba(24, 24, 27, 0.07)` 轻灰底深字；深色使用 `rgba(255, 255, 255, 0.12)` 半透明轻底浅字。
  - 前置图标：通过 Sonner `icons` prop 传入 Lucide 图标（`CheckCircle2`、`AlertCircle`、`AlertTriangle`、`Info`、`Loader2`），直接使用 CSS 语义 token（`--color-success`、`--color-danger`、`--color-star`、`--color-ink-secondary`、`--color-ink-muted`）随深浅模式自动切换高对比色。
- **原因**：实机验证反色纯黑 `#18181b` 厚块在轻盈瓷白表单与弹窗上反差过强、视觉钝重；磨砂瓷白胶囊借助 `backdrop-blur`、极细描边与柔阴影，既干净通透又清晰分层。
- **替代方案**：纯黑反色 HUD——在平板/手机白色设置弹窗上显得像“黑膏药”，实机观感偏沉。

### 3. 通过 `MutationObserver` 同步根节点 `.dark` 主题
- **选择**：在 `AppToaster` 内部读取 `document.documentElement.classList.contains('dark')` 作为初始状态，并通过 `MutationObserver` 监听 `document.documentElement` 的 `class` 属性变化，将 `'dark' | 'light'` 传给 Sonner 的 `theme` prop。
- **原因**：主窗口通过 `applyTheme` 切换 `.dark`，而截图贴图窗口通过 `useScreenshotPin.ts` 的 `applyThemeClass` 在 `pin:activate` 时直接修改 `.dark`。监听 DOM class 是唯一在两种窗口下都零耦合且绝对准确的来源。
- **替代方案**：仅订阅 `useSettingsStore`——会导致贴图窗口预热激活时主题短暂失步或依赖额外跨窗口状态同步。

### 4. 按视口宽度分流定位与 iOS 专属安全区偏移
- **选择**：
  - `AppToaster` 支持可选 `position` 与 `compact?: boolean` prop。
  - 未显式传入 `position` 时，严格按视口宽度 `window.matchMedia('(max-width: 639px)')`（监听变化）动态决定：`< 640px`（竖屏手机/窄窗桌面）取 `'top-center'`，`>= 640px`（桌面端/平板横屏）取 `'bottom-right'`。
  - `offset` / `mobileOffset` 的 `top` 值在 iOS 平台（`isIosPlatform()`）取 `'calc(env(safe-area-inset-top, 0px) + 10px)'`，其他平台（含 Android）取 `10`——避免与 `MainActivity.kt` 原生已消费的 `WindowInsets` 双倍叠加导致 Toast 砸在弹窗顶边线上。
  - `screenshot-pin/index.tsx` 中原图贴字态传 `compact position="bottom-center"`，展开对照卡片态传 `compact position="bottom-right"`。
- **原因**：平板横屏等宽屏设备与桌面一样有充足右下角空间，强制 `isMobilePlatform()` 锁顶部会让大屏上的提示无故压向居中弹窗；修复 Android 双倍顶部安全区后，竖屏手机的 `top-center` 也稳定停留在顶部留白区域。

### 5. 反馈时长节奏与最小侵入改造
- **选择**：`AppToaster` 默认 `duration={2800}`，并在 `apps/tauri-app/src/pages/history/useHistory.ts` 的两处含操作按钮的 Toast（`common.removedFromFavorites` 的「撤销」、`history.exportedMarkdown` 的「导出 CSV」）显式传入 `duration: 4500`。
- **原因**：普通复制/开关提示更利落不拖沓，含操作按钮的提示保留充足阅读与点击窗口；无需修改其他 30+ 处 `toast.*` 调用点。

## Risks / Trade-offs

- **[Risk] Sonner 内部 DOM 属性或 CSS 变量随版本升级变化** → Mitigation：将所有覆写样式集中收敛在 `.snaptrans-toaster` 作用域内，锁定当前 `sonner: ^2.0.7` 结构选择器，并在升级时重点回归居中与 `fit-content` 表现。
- **[Risk] 多条 Toast 连续弹出时，`fit-content` 宽度不同可能产生轻微视觉错落** → Mitigation：右对齐模式下所有胶囊严格贴右缘对齐，居中模式下严格围绕中轴对齐；配合 `gap={8}` 与简洁圆角保持队列整洁。
- **[Risk] 极窄截图贴图窗口（如宽度 < 120px）下文案仍可能多行换行** → Mitigation：`compact` 模式配合 `max-width: calc(100vw - 16px)` 与 `overflow-wrap: anywhere` 防止横向溢出裁剪。
- **[Risk] `top-center` 在桌面窄窗（< 640px）切换回宽屏时位置跳变** → Mitigation：这是响应式分流的预期行为；窗口尺寸变化很少与 Toast 瞬时弹出同时发生，且 `bottom-right` / `top-center` 均为独立容器定位。
