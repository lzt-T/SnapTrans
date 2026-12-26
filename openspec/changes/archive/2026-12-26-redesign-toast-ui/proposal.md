# Proposal

## Why

当前 SnapTrans 在主窗口（`apps/tauri-app/src/App.tsx:269`）与截图贴图窗口（`apps/tauri-app/src/pages/screenshot-pin/index.tsx:120,276`）直接裸挂了 Sonner 默认配置 `<Toaster position="top-center" richColors closeButton={false} />`。这在桌面端与移动端同时造成了四个明显违和的视觉与体验问题：

1. **违反「墨白一体台」克制配色规范**：`richColors` 渲染出大面积高饱和染色卡片与厚重默认投影，违背 `DESIGN.md` 中“语义色仅做点缀”和“单层抬升（One-Elevation）”原则。
2. **固定宽度导致留白失衡与小窗溢出**：Sonner 默认固定 `356px` 宽度与 `16px` 内边距，面对项目内常见的 4–8 字短提示（如「已开启翻译悬浮球」「已复制译文」「已保存」）右侧空出大片区域，且在桌面端小尺寸截图贴图窗口中容易溢出。
3. **默认顶部居中位置与核心 UI 冲突**：`top-center` 在桌面端遮挡 52px 分段导航栏，在移动端/平板端直接压在居中「设置 / 更新」弹窗标题上。
4. **缺少统一原语与主题联动**：3 处 `<Toaster>` 分散裸写且未显式同步应用内 `.dark` 主题切换，导致深浅色下视觉不一致。

## What Changes

- 新增统一 Toast 封装原语 `AppToaster`（`apps/tauri-app/src/components/ui/toaster.tsx`），采用**轻盈磨砂瓷白/炭灰胶囊（Porcelain Glass）**视觉风格：浅色模式下为 `rgba(255,255,255,0.94)` + `backdrop-blur(12px)` + 细灰边与极柔投影，深色模式下为 `rgba(28,28,34,0.92)` 磨砂炭灰 + 细边；彻底关闭 `richColors`，语义色仅用于前置状态图标（直接复用 `--color-success` / `--color-danger` / `--color-star` / `--color-ink-secondary`）。
- 将 Toast 容器改为**内容自适应宽度**（`fit-content` 配合视口安全上限 `max-width`）、纤巧 `7px 13px` 内边距与 `12px`（`rounded-xl`）圆角，兼容短单行提示、多行长报错以及内嵌操作按钮（如历史页的「撤销」「导出 CSV」）。
- 按视口宽度与窗口形态实施**定位与尺寸分流**：
  - 宽屏视口（`>= 640px`，含桌面端与平板横屏）置于 `bottom-right`，彻底避开顶部导航栏与居中弹窗标题；
  - 窄屏视口（`< 640px`，含竖屏手机与窄窗桌面）置于 `top-center`，顶部间距 `10px`（仅 iOS 叠加 `env(safe-area-inset-top)`，避免 Android 原生 `WindowInsets` 双倍叠加），避开软键盘、系统手势条及语音页底部录音浮岛；
  - 桌面截图贴图窗口使用 `compact` 紧凑变体（更小字号与 `5px 10px` 内边距、`max-width: calc(100vw - 16px)`），原图贴字态为 `bottom-center`，展开对照卡片态为 `bottom-right`。
- 调整反馈停留节奏：全局默认停留 `2800ms`，为 `useHistory.ts` 中含交互操作按钮的两条 Toast（「已取消收藏 / 撤销」「已导出 Markdown / 导出 CSV」）延长至 `4500ms`。
- 在 `DESIGN.md` 的 Components 章节补充 Toast HUD 设计规范。

## Capabilities

### New Capabilities
- `toast-feedback`: 统一桌面端、移动端与截图贴图窗口的轻量 Toast 提示视觉规范（反色炭墨 HUD、语义图标、自适应宽与 `12px` 圆角）、按端定位避让策略、主题同步与停留时长节奏。

### Modified Capabilities

无（现有 `mobile-ui-layout`、`desktop-tray-and-hotkeys` 等规格未涉及全局 Toast 契约变更）。

## Impact

- **受影响文件（仅前端与设计文档）**：
  - `apps/tauri-app/src/components/ui/toaster.tsx`（新增）
  - `apps/tauri-app/src/index.css`（新增 `.snaptrans-toaster` / `.snaptrans-toaster-compact` 作用域样式）
  - `apps/tauri-app/src/App.tsx`（替换为 `AppToaster`）
  - `apps/tauri-app/src/pages/screenshot-pin/index.tsx`（两处替换为 `AppToaster` 并启用 `compact`）
  - `apps/tauri-app/src/pages/history/useHistory.ts`（两条带操作按钮的 Toast 设置 `duration: 4500`）
  - `DESIGN.md`（补充 Toast HUD 组件规范）
- **无后端/依赖变更**：不修改 Rust/Tauri 后端代码，不新增第三方依赖，完整保留既有 `import { toast } from 'sonner'` 调用方式。
