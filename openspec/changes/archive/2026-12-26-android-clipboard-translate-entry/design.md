# Design

## Context

详见 `proposal.md` 的背景与目标。当前 Android 端已具备零 WebView 原生翻译浮窗 `ProcessTextActivity.kt`（通过 UniFFI/JNA 直调 `libsnaptrans_ffi.so`，与主 App 共享 `dataDir/snaptrans.db`），以及 `MainActivity.kt` 中的 `SnapTransAndroid` JS 桥接。但在 X、微信、小红书等定制选词菜单的应用中，`ACTION_PROCESS_TEXT` 与 `ACTION_SEND` 入口会被屏蔽。

此外，在脚本层面，`scripts/inject-android-assets.mjs`（CI 使用）已负责幂等合并 Manifest、权限与资源，而 `scripts/build-android-ffi.ps1`（本地开发使用）目前仅复制源码与资源，未自动合并 Manifest 片段与权限声明。

本设计聚焦于：**零 Rust 核心变更、零 SQLite schema 变更、纯 Android 原生增量组件 + 薄 JS 桥接**。

## Goals / Non-Goals

**Goals:**
- 复用现有零 WebView 的 `ProcessTextActivity` 作为统一的剪贴板翻译展示与交互卡片（流式翻译、词典/句子识别、收藏、双引擎朗读）。
- 提供零特殊权限、零常驻的「译剪贴板」快捷磁贴作为默认兜底入口。
- 提供默认关闭、可随手启停、退场即毁的贴边悬浮球及配对的「翻译悬浮球」开关磁贴，满足高频刷 X / 微信场景的一步秒译。
- 严格遵循 Android 10–16 系统限制（剪贴板前台焦点、API 34+ `TileService` 启动、BAL 豁免、`specialUse` 前台服务与 `POST_NOTIFICATIONS` 优雅降级）。
- 保证 CI 与本地注入脚本对新组件、权限、图标与多语言资源的幂等同步。

**Non-Goals:**
- 不引入 `AccessibilityService` 无障碍监听或 `MediaProjection` 录屏 OCR。
- 不修改 Rust `snaptrans-core`、`snaptrans-ffi` 或 SQLite `app_settings` 表结构。
- 不支持悬浮球开机自启。
- 不覆盖 iOS（iOS 无第三方悬浮球权限，后续在 iOS 联调专项以 `App Intents` + iOS 18 `ControlWidget` 另行设计）。

## Architecture

```text
+-------------------------------+     +---------------------------------+     +-------------------------------+
| ClipboardTranslateTileService |     | FloatingBubbleTileService       |     | SettingsDialog (Android only) |
| (Quick Settings Tile, API 24+)|     | (Toggle Tile, API 24+)          |     | src/components/SettingsDialog |
| Zero special permissions      |     | Checks overlay permission       |     +---------------+---------------+
+---------------+---------------+     +----------------+----------------+                     |
                |                                      |                              SnapTransAndroid JS bridge
                | startActivityAndCollapse             | start/stop/open settings             | (get/set/openOverlay)
                | (API 34+: PendingIntent)             v                                      v
                |                     +----------------+--------------------------------------+---------------+
                |                     |                     FloatingBubbleService                              |
                |                     |   WindowManager bubble + snap-to-edge + idle alpha + bottom X target  |
                |                     |   Foreground service (specialUse, IMPORTANCE_LOW notification)        |
                |                     +--------------------------------+--------------------------------------+
                |                                                      |
                | EXTRA_FROM_CLIPBOARD=true                            | Tap -> startActivity (BAL exempt)
                +------------------------+-----------------------------+
                                         |
                                         v
                    +--------------------+--------------------+
                    |       ProcessTextActivity (existing)    |
                    |  1. Transparent host window launched    |
                    |  2. onWindowFocusChanged(true) -> read  |
                    |     ClipboardManager once               |
                    |  3. Empty -> Toast + finish()           |
                    |  4. Text  -> reuse UniFFI streaming UI  |
                    +-----------------------------------------+
```

## Decisions

### 1. `ProcessTextActivity` 剪贴板读取时机与空态防闪烁
- **决策**：新增 `ClipboardPopupActivity`（继承自 `open class ProcessTextActivity`），在 Manifest 中设置 `exported="false"`、`taskAffinity="com.snaptrans.app.clipboard_popup"`、`launchMode="singleInstance"`、`excludeFromRecents="true"`、`noHistory="true"` 与无切换动画主题 `Theme.SnapTrans.ClipboardPopup`。快捷磁贴与悬浮球统一通过 `createClipboardTranslateIntent()` 拉起该独立入口；以该模式启动时，不在 `onCreate()` 中读取剪贴板，而是在 `onWindowFocusChanged(hasFocus == true)` 且 `!clipboardConsumed` 时执行一次性读取（随即置 `clipboardConsumed = true`）。
- **任务栈隔离原因**：`FloatingBubbleService` 与 `TileService` 必须携带 `FLAG_ACTIVITY_NEW_TASK` 启动 Activity；若直接拉起与 `MainActivity` 共享默认 `taskAffinity` 的 `ProcessTextActivity`，Android 会把整个主 App 任务栈拉回前台，打断用户在 X / 微信等应用中的当前页面。拆出独立 `ClipboardPopupActivity` 既能确保剪贴板浮窗原地叠加、不暴露外部 `intent-filter`，又不影响 `ProcessTextActivity` 原有的选词/分享原地叠加行为。
- **原因**：Android 10+ 禁止未获得前台输入焦点的窗口读取剪贴板，`onCreate()` 阶段调用 `ClipboardManager.primaryClip` 会静默返回 `null`。等待窗口获焦后再读取可稳定命中。
- **防闪烁细节**：在确认剪贴板含有非空纯文本前，不先展示空的翻译卡片视图（仅挂载轻量透明根视图以获取窗口焦点）；若读取为空、非文本或抛异常，先异步或同步读取共享设置语言以决定 Toast 语言（若尚未初始化客户端，则回退系统语言 `Locale.getDefault()` 提示），立即弹出 Toast 并 `finish()`；读取到非空文本后再构建现有 `buildPopupView(isPopupDark)` 并启动 `initAndTranslate()`。
- **备选方案与取舍**：在 `TileService` 或 `FloatingBubbleService` 内直接读取剪贴板再通过 Intent 传入。该方案在 Android 10+ 下因 Service / Tile 不具备应用输入焦点会被系统拦截，因此不可行。
- **注意导出安全**：内部剪贴板模式不通过 Manifest `<intent-filter>` 对外暴露，避免第三方应用任意触发静默读剪贴板。若使用显式 Intent（指定 `ComponentName`），即使 `ProcessTextActivity` 因 `PROCESS_TEXT` 为 `exported="true"`，也仅在显式携带内部 Action 时启用剪贴板模式。

### 2. 双 `TileService` 与 Android 14+ 启动兼容
- **决策**：
  - `ClipboardTranslateTileService`：点击后构造指向 `ProcessTextActivity` 的显式 Intent（携带 `ACTION_TRANSLATE_CLIPBOARD` 与 `FLAG_ACTIVITY_NEW_TASK or FLAG_ACTIVITY_CLEAR_TOP`）。
    - `Build.VERSION.SDK_INT >= 34`：使用 `PendingIntent.getActivity(this, 1001, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)` 调用 `startActivityAndCollapse(pendingIntent)`。
    - API 24–33：调用 `startActivityAndCollapse(intent)`。
  - `FloatingBubbleTileService`：维护与 `FloatingBubbleService.isRunning` 同步的磁贴状态（`Tile.STATE_ACTIVE` / `Tile.STATE_INACTIVE`）。在 `onStartListening()` 与每次点击后主动刷新状态。
    - 若当前运行中 -> 停止 `FloatingBubbleService` 并置为 `STATE_INACTIVE`。
    - 若未运行且已授权 `Settings.canDrawOverlays(this)` -> 启动前台服务 `FloatingBubbleService` 并置为 `STATE_ACTIVE`。
    - 若未授予悬浮窗权限 -> 构造 `Settings.ACTION_MANAGE_OVERLAY_PERMISSION`（带 `package:$packageName` Uri）的 Intent，按相同的 API 34+ `PendingIntent` 分支调用 `startActivityAndCollapse(...)`，并弹 Toast 提示授予权限。
- **原因**：Android 14（API 34）起 `startActivityAndCollapse(Intent)` 已废弃并会抛出 `UnsupportedOperationException`，必须按 SDK 分支。

### 3. `FloatingBubbleService` 交互、吸边与 Android 14+ 前台服务合规
- **决策**：
  - **窗口类型**：API 26+ 使用 `WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY`，API < 26 回退 `TYPE_PHONE`。使用 `FLAG_NOT_FOCUSABLE or FLAG_LAYOUT_IN_SCREEN` 避免抢占 X / 微信等宿主应用的输入法焦点和返回键。
  - **外观与尺寸**：约 46dp 圆形墨白徽标悬浮球（跟随系统深浅色切换背景与描边，展示简洁棱镜/译字矢量图标），带轻微阴影；拖动距离超过 `ViewConfiguration.scaledTouchSlop` 判定为拖动，否则判定为单击。
  - **拖拽吸边与位置记忆**：松手后使用 `ValueAnimator` 平滑吸附至屏幕较近一侧边缘（保留约 4dp 边距），并将相对 Y 比例与左右侧存入专属轻量 `SharedPreferences("snaptrans_bubble")`。`onConfigurationChanged` 或尺寸变化时重新将坐标钳位至安全可见区（避让状态栏与导航栏）。
  - **静止降噪**：吸边结束或初始挂载 2.5 秒无交互后，将 `alpha` 动画降至 `0.45f`；手指按下时立即恢复 `1.0f`。
  - **单击翻译**：由于应用持有 `SYSTEM_ALERT_WINDOW` 权限，系统允许后台启动 Activity（BAL 豁免）。单击直接 `startActivity` 拉起 `ProcessTextActivity`（`ACTION_TRANSLATE_CLIPBOARD`）。若触发异常则捕获并提示，不闪退。
  - **双重彻底退出**：
    1. 开始拖动时在屏幕底部居中淡入一个约 56dp 的圆形 `×` 关闭靶区（带热区放大与红/高对比反馈），松手落在靶区热区内立即执行 `stopSelf()`；
    2. 前台通知提供「关闭悬浮球」`Action`（`PendingIntent.getService` 触发 `ACTION_STOP`），点击后立即 `stopSelf()`。
  - **服务销毁与状态同步**：`onDestroy()` 移除悬浮球与靶区 View、取消动画与延时回调、将进程内静态运行状态 `isRunning` 置为 `false`，并调用 `TileService.requestListeningState(...)` 刷新「翻译悬浮球」磁贴，同时广播/回调通知 `MainActivity` 更新设置页开关。
  - **Android 14+ 前台服务类型**：Manifest 声明 `FOREGROUND_SERVICE` 与 `FOREGROUND_SERVICE_SPECIAL_USE`，服务标签添加 `android:foregroundServiceType="specialUse"` 及 `<property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="..." />`。通知渠道使用 `NotificationManager.IMPORTANCE_LOW`（无声音、无震动、不弹横幅）。启动服务时使用 `try/catch` 兜底 `SecurityException` / `IllegalStateException`，并检查 `POST_NOTIFICATIONS`：未授通知权限时前台通知在 Android 13+ 系统层可能不展示，但服务与拖动关闭靶区仍可正常使用，不强迫弹窗讨要通知权限。

### 4. 状态持久化与前端薄桥接
- **决策**：不把「悬浮球开关」放进 SQLite `app_settings` 或 Rust `FfiSettings`。仅在 Android `MainActivity.kt` 的 `SnapTransAndroid` JS 桥接上增量暴露：
  - `hasOverlayPermission(): Boolean`
  - `openOverlayPermissionSettings(): Unit`
  - `isFloatingBubbleRunning(): Boolean`
  - `setFloatingBubbleEnabled(enabled: Boolean): Boolean`（返回启动后的实际运行态；若未授权返回 `false` 并自动跳转系统授权页）
  - 原生状态变更事件：`MainActivity` 在 `onResume()` 以及收到悬浮球状态变更通知（如进程内监听器）时，向 WebView 派发 `window.dispatchEvent(new CustomEvent('snaptrans-android-bubble-state', { detail: { hasPermission, running } }))`。
- **原因**：悬浮球是纯 Android 本机运行时开关（桌面端与 iOS 无对应概念），且依赖系统 `canDrawOverlays()` 实时权限状态；直接走轻量 JS 桥接可避免跨 Rust/FFI/SQLite 扩散无效字段，并确保用户点击开关即刻生效、从系统设置返回自动刷新。
- **前端平台判断**：`src/utils/platform.ts` 增加 `isAndroidPlatform()`（或检查 `window.SnapTransAndroid?.isFloatingBubbleRunning` 能力探测 + UA），确保 `SettingsDialog` 仅在 Android 端渲染悬浮球区块，并复用现有 `Switch` 组件即时响应。

### 5. Manifest 合并与双脚本幂等同步
- **决策**：
  - 将 `ProcessTextActivity`、`ClipboardTranslateTileService`、`FloatingBubbleTileService`、`FloatingBubbleService` 统一维护在 `apps/tauri-app/mobile/android/AndroidManifest.process-text.snippet.xml` 中，或拆分为清晰的按组件标记块，注入脚本按各个 `android:name` 标记独立幂等合并（避免未来只存在 `ProcessTextActivity` 的旧 `gen/android` 目录跳过新组件合并！）。
  - **关键点**：旧版 `mergeManifestSnippet` 一旦检测到 `.ProcessTextActivity` 就会整段跳过。本次必须升级为**按单个组件名（`.ProcessTextActivity` / `.ClipboardTranslateTileService` / `.FloatingBubbleTileService` / `.FloatingBubbleService`）幂等检查与补充**，否则已有 `gen/android` 工程重跑脚本时不会注入新组件。
  - 权限声明（`SYSTEM_ALERT_WINDOW`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_SPECIAL_USE`、`POST_NOTIFICATIONS`）同样按各自权限名幂等检查插入。
  - 为 `scripts/build-android-ffi.ps1` 补齐与 `scripts/inject-android-assets.mjs` 一致的 Manifest 组件、权限与 `res/drawable` 矢量图标同步逻辑（并确保 `res/values` 与 `res/values-zh` 双语 `strings-snaptrans.xml` 均同步）。
  - 图标资源放在 `apps/tauri-app/mobile/android/src/main/res/drawable/`（如 `ic_tile_translate.xml`、`ic_tile_bubble.xml`、`ic_bubble_logo.xml`），两个注入脚本统一递归复制至 `gen/android/app/src/main/res/drawable/`。

## Risks / Trade-offs

- **[Android 12+ 读取剪贴板系统提示]** → Android 12+ 读取其他应用写入的剪贴板时会弹出「SnapTrans 粘贴自 X」系统轻提示。这是系统隐私机制，仅在用户主动点击磁贴/悬浮球时触发，体验透明且无需规避。
- **[国产 ROM 后台限制 / 悬浮窗额外开关]** → 部分国产系统（MIUI/HyperOS、ColorOS、OriginOS）除标准 `SYSTEM_ALERT_WINDOW` 外可能对「后台弹出界面」或前台服务有额外限制 → 通过标准 `ACTION_MANAGE_OVERLAY_PERMISSION` 引导授权，并在悬浮球拉起浮窗失败时捕获异常给出可读提示。
- **[Android 13+ 拒绝通知权限时前台通知不可见]** → 用户在系统层禁止通知时，通知栏的「关闭悬浮球」按钮不可见 → 保留拖动至底部 `×` 关闭靶区以及主 App 设置页/控制中心磁贴两种独立关闭路径，确保随时可退出。
- **[R8/ProGuard 混淆影响]** → `TileService`、`Service`、`Activity` 均在 Manifest 中声明，Android 默认保留组件类及其无参构造函数；不引入额外反射库，零额外混淆风险。
- **[既有 `gen/android` 目录增量注入漏合新组件]** → 升级 `mergeManifestSnippet` 为按组件逐项幂等检查合并，并在 `tasks.md` 中验证连续运行两次注入脚本的结果一致且无重复标签。

## Migration Plan

- 本变更为纯增量功能，无数据库迁移、无 FFI 接口破坏性变更。
- 已有用户升级 APK 后，悬浮球默认关闭，不弹出任何新权限请求；用户可按需添加控制中心快捷磁贴，或在设置页/磁贴中主动开启悬浮球并完成授权。
- 若需回滚，仅需回退对应 Android 原生文件、注入脚本及前端设置项即可，不影响主应用既有数据。
