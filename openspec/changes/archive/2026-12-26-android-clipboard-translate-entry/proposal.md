# Proposal

## Why

Android 端现有的 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND` 入口依赖宿主应用保留系统选词或分享菜单，但 X（Twitter）、微信、小红书等主流应用会定制或清空 `ActionMode` 工具栏（例如 X 仅保留「复制 / 全选 / 问 GROK / 隐藏」），导致用户无法在这些高频阅读场景中唤起划词翻译。为在不引入高危无障碍权限（`AccessibilityService`）或常驻录屏（`MediaProjection`）的前提下打通所有屏蔽选词菜单的应用，本变更新增围绕现有零 WebView 原生浮窗 `ProcessTextActivity` 的剪贴板触发底座，并提供「系统控制中心双快捷磁贴 + 默认关闭的按需贴边悬浮球」两档入口。

## What Changes

- **Android 剪贴板翻译底座**：扩展 `ProcessTextActivity.kt`，支持内部剪贴板翻译模式（例如 `ACTION_TRANSLATE_CLIPBOARD` / `EXTRA_FROM_CLIPBOARD`）；在窗口获得前台焦点（`onWindowFocusChanged(true)`）时一次性读取系统剪贴板纯文本（规避 Android 10+ 后台或未聚焦静默读空限制）。有文本时直接复用现有 UniFFI 流式翻译、收藏与双引擎朗读卡片；剪贴板为空或非文本时弹出本地化 Toast 提示并立即关闭，不展示空卡片。既有 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND` 行为保持不变。
- **Android 控制中心双快捷磁贴（`TileService`，API 24+）**：
  - **「译剪贴板」磁贴（`ClipboardTranslateTileService`）**：零特殊权限、零后台常驻、零耗电；点击收起通知栏并直接拉起剪贴板翻译浮窗，兼容 Android 14+ `startActivityAndCollapse(PendingIntent)` 与低版本 `startActivityAndCollapse(Intent)`。
  - **「翻译悬浮球」磁贴（`FloatingBubbleTileService`）**：开关型磁贴，同步展示悬浮球运行状态；点击一键启停悬浮球，若尚未授予悬浮窗权限（`SYSTEM_ALERT_WINDOW`），自动收起通知栏并跳转系统「显示在其他应用上层」授权页。
- **Android 按需贴边悬浮球（`FloatingBubbleService`，默认关闭）**：纯原生 `WindowManager` 墨白徽标悬浮球（零 WebView），默认关闭且不开机自启；支持自由拖动、松手左右吸边、位置记忆以及静止 2.5 秒后自动半透明减打扰；单击直接拉起剪贴板翻译浮窗；拖到底部 `×` 关闭靶区或点击前台通知的「关闭悬浮球」动作即可立即退出并销毁前台服务（Android 14+ 按 `specialUse` 前台服务合规声明，无通知权限时优雅降级不崩溃）。
- **Android 设置页开关与原生桥接**：`MainActivity.kt` 扩展 `SnapTransAndroid` JS 桥接接口（查询/启停悬浮球、检查与跳转悬浮窗授权），并在 `onResume` 及外部状态变化时回传事件实时刷新界面状态；`SettingsDialog` 仅在 Android 端展示即时生效的「跨应用翻译悬浮球」开关与权限引导说明，不污染桌面端/iOS 设置项，也不修改 SQLite 表结构。
- **Manifest 片段、多语言资源与注入脚本同步**：
  - 扩展 `AndroidManifest.process-text.snippet.xml` 与原生权限声明（`SYSTEM_ALERT_WINDOW`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_SPECIAL_USE`、`POST_NOTIFICATIONS`）；
  - 补充 Android 原生双语字符串（`values/strings.xml`、`values-zh/strings.xml`）及前端双语词典（`zh-CN.ts`、`en.ts`）；
  - 同步更新 CI 注入脚本 `scripts/inject-android-assets.mjs` 与本地脚本 `scripts/build-android-ffi.ps1`，补齐本地脚本的 Manifest 幂等合并与权限注入能力，确保新增 Kotlin 组件、矢量图标、权限声明与字符串资源在双脚本下均幂等同步。
- **明确非目标（Out of Scope）**：
  - 不引入 `AccessibilityService` 无障碍监听或 `MediaProjection` 录屏 OCR；
  - 不改动 Rust 核心（`snaptrans-core` / `snaptrans-ffi`）与 SQLite 数据库 schema；
  - 不包含开机自启悬浮球；
  - 本期不覆盖 iOS（iOS 沙盒禁止第三方应用绘制全局悬浮球，其等价方案 `App Intents` + iOS 18 `ControlWidget` 留待后续 iOS 打包与真机联调专项处理）。

## Capabilities

### New Capabilities

（无新建顶级能力，全部增量归入既有移动端划词与国际化规格。）

### Modified Capabilities

- `mobile-selection-translate`: 新增 Android 浮窗剪贴板聚焦触发翻译、控制中心双快捷磁贴（译剪贴板 / 翻译悬浮球）、按需贴边悬浮球与退场即毁前台服务、Android 设置页悬浮球控制与构建注入脚本幂等同步要求。
- `internationalization`: 扩展 WebView 本地化范围以覆盖 Android 设置页悬浮球开关与权限引导文案，并扩展 Android 原生多语言资源范围以覆盖双快捷磁贴标签、悬浮球前台通知与关闭操作、空剪贴板提示与授权引导提示。

## Impact

- **Android 原生层（`apps/tauri-app/mobile/android/`）**：
  - 修改：`src/main/java/com/snaptrans/app/ProcessTextActivity.kt`、`src/main/java/com/snaptrans/app/MainActivity.kt`、`AndroidManifest.process-text.snippet.xml`、`src/main/res/values/strings.xml`、`src/main/res/values-zh/strings.xml`
  - 新增：`ClipboardTranslateTileService.kt`、`FloatingBubbleTileService.kt`、`FloatingBubbleService.kt` 以及磁贴/悬浮球所需的矢量图标资源
- **构建与注入脚本（`scripts/`）**：
  - 修改：`scripts/inject-android-assets.mjs`、`scripts/build-android-ffi.ps1`
- **前端设置与桥接层（`apps/tauri-app/src/`）**：
  - 修改：`src/utils/platform.ts`、`src/components/SettingsDialog/index.tsx`、`src/i18n/locales/zh-CN.ts`、`src/i18n/locales/en.ts`
- **核心与兼容性**：
  - 零 Rust 代码变更、零 SQLite 表结构变更、零新增第三方依赖；
  - 对桌面端（Windows / macOS / Linux）与 iOS 行为完全无影响。
