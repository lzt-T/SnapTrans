# Tasks

## 1. 样式与统一组件实现

- [x] 1.1 在 `apps/tauri-app/src/index.css` 中新增 `.snaptrans-toaster` 与 `.snaptrans-toaster-compact` 作用域样式（含浅色 `#18181b` / 深色 `#23232a` + 细边、`12px` 圆角、`fit-content` 居中与右对齐定位、`pointer-events` 穿透、内嵌操作按钮样式、`@media (max-width: 600px)` 覆写以及 `prefers-reduced-motion: reduce` 动效降级），并通过视觉检查确认短文案无固定 `356px` 留白且不偏移。
- [x] 1.2 新增 `apps/tauri-app/src/components/ui/toaster.tsx` 导出 `AppToaster`：禁用 `richColors`、默认 `duration={2800}`、`gap={8}`、通过 `MutationObserver` 同步 `document.documentElement` 的 `.dark` class 到 Sonner `theme`、通过 Lucide 传入四类亮色语义图标与加载图标、按 `isMobilePlatform()` 与 `max-width: 639px` 动态选择 `top-center` / `bottom-right` 并支持 `position` 与 `compact` 覆盖及顶部 `env(safe-area-inset-top)` 安全区偏移。确认 TypeScript 编译无报错。

## 2. 业务接入与节奏调整

- [x] 2.1 在 `apps/tauri-app/src/App.tsx` 中用 `<AppToaster />` 替换裸写的 `<Toaster position="top-center" richColors closeButton={false} />`，并移除不再使用的 `Toaster` 导入（保留 `toast` 导入）。确认主窗口构建与调用正常。
- [x] 2.2 在 `apps/tauri-app/src/pages/screenshot-pin/index.tsx` 中将原图贴字态替换为 `<AppToaster compact position="bottom-center" />`，展开对照卡片态替换为 `<AppToaster compact position="bottom-right" />`，移除不再使用的 `Toaster` 导入。确认贴图页双态编译无报错。
- [x] 2.3 在 `apps/tauri-app/src/pages/history/useHistory.ts` 中为「已取消收藏（撤销）」与「已导出 Markdown（导出 CSV）」两条带操作按钮的 Toast 显式设置 `duration: 4500`。确认交互操作提示停留时间延长且其余调用保持默认 `2800ms`。

## 3. 设计文档与集成验证

- [x] 3.1 在 `DESIGN.md` 的 Components 章节补充 Toast HUD（反色炭墨底、语义图标、自适应宽与 `12px` 圆角、按端定位分流、紧凑贴图模式）规范，确保与 `specs/toast-feedback/spec.md` 一致。
- [x] 3.2 执行 `pnpm --dir apps/tauri-app build` 验证类型检查与 Vite 打包通过，并逐项验证：浅/深色主题实时切换、桌面端宽屏 `bottom-right`（不遮挡顶栏与居中弹窗）、窄屏/移动端 `top-center` 安全区避让、短提示紧致包裹与多行长报错/带操作按钮排版、外围空白区点击穿透、桌面截图贴图窗口 `compact` 双态无溢出。
