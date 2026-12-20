# Proposal

## Why

SnapTrans 在 Android 真机实测中暴露出两个直接影响可用性的问题，以及相关的移动端适配缺陷：

1. **页面可左右拖动且状态栏遮挡导航栏**：顶部 `<header>`（`apps/tauri-app/src/App.tsx`）单行最小固有宽度约 422px，超出常见手机逻辑视口宽度（360–393px），导致中间 3 个 Tab 被挤成竖排两行、右侧「设置」按钮被推到视口外并触发横向滚动；语音页底部录音浮岛（`apps/tauri-app/src/pages/voice/index.tsx` + `WaveformCanvas.tsx`）在 360px 屏下紧贴边缘存在溢出风险；同时 CI 使用 `android-36` 构建，Android 15/16 默认强制 Edge-to-Edge，因缺乏安全区避让导致系统状态栏直接压在导航栏上。
2. **点击语音录音未弹出麦克风权限请求、直接提示权限被拒绝**：Tauri 2 / Wry 的 `RustWebChromeClient.onPermissionRequest` 收到 `RESOURCE_AUDIO_CAPTURE` 时会自动请求 `RECORD_AUDIO` 与 `MODIFY_AUDIO_SETTINGS` 两个 Android 权限并用 `isGranted.values.all { it }` 校验；但 `tauri android init` 生成的默认清单仅声明 `INTERNET`，`scripts/inject-android-assets.mjs` 未注入上述两个 `<uses-permission>`，Android 系统对未在 Manifest 声明的权限会直接静默回调 `PERMISSION_DENIED` 而不弹窗，导致前端收到 `NotAllowedError` 且系统设置页中也无麦克风开关。

## What Changes

- **Android 打包权限声明**：扩展 `scripts/inject-android-assets.mjs`，幂等向 `gen/android/app/src/main/AndroidManifest.xml` 注入 `RECORD_AUDIO`、`MODIFY_AUDIO_SETTINGS` 权限及可选 `android.hardware.microphone`（`required="false"`）特性声明；同时补充 iOS 打包所需 `NSMicrophoneUsageDescription` 的文档说明。
- **Android/iOS 安全区避让**：新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt`（由 `scripts/inject-android-assets.mjs` 注入），基于 `enableEdgeToEdge()` + `ViewCompat.setOnApplyWindowInsetsListener` 避让状态栏、挖孔区域与底部手势条，并按深浅色主题设置根视图底色；同步在 `apps/tauri-app/index.html` 补充 `viewport-fit=cover` 与 CSS `env(safe-area-inset-*)` 供 iOS 使用。
- **窄屏顶部单行精简与按平台隐藏桌面入口**：新增轻量同步平台判断工具 `apps/tauri-app/src/utils/platform.ts`，在移动端（Android/iOS）隐藏桌面专属「截图翻译」按钮（桌面端含 380px 窄窗仍保留）；在 `< sm` 窄屏下隐藏 `SnapTrans` 品牌文字仅留 `S` 图标、为 Tab 增加 `whitespace-nowrap` 与紧凑内边距、更新徽章在窄屏紧凑展示，使顶部单行总宽控制在约 286px（360px 屏余量充足）。
- **全局防横向溢出与语音浮岛自适应**：为 `html` / `body` / `#root` 与根容器补齐 `overflow-x: hidden` 兜底；将语音页底部录音浮岛改造为 `max-w-full` 自适应容器，声波画布在窄屏下采用 `min-w-0 flex-1` 动态伸缩。

## Capabilities

### New Capabilities
- `mobile-ui-layout`: 移动端与窄屏视口下的响应式布局规范，包含单行精简顶部导航与防横向溢出、按运行平台隐藏桌面专属入口以及系统安全区（Edge-to-Edge / Safe Area）避让。

### Modified Capabilities
- `realtime-voice-translate`: 在「麦克风采集与实时声波反馈」需求中补充 Android 清单双权限前置声明（确保系统正常弹出运行时授权对话框）与窄屏下底部录音控制浮岛自适应不溢出要求。

## Impact

- 构建与原生注入：`scripts/inject-android-assets.mjs`、`apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt`
- 前端入口与全局样式：`apps/tauri-app/index.html`、`apps/tauri-app/src/index.css`
- 平台判断与导航壳：`apps/tauri-app/src/utils/platform.ts`、`apps/tauri-app/src/App.tsx`
- 语音页浮岛：`apps/tauri-app/src/pages/voice/index.tsx`、`apps/tauri-app/src/pages/voice/WaveformCanvas.tsx`
- 无 Rust 后端协议、数据库 schema 或第三方依赖变更；无破坏性变更。
