# Design

## Context

动机与问题背景详见 [proposal.md](./proposal.md)。当前 Android 原生端实现存在以下约束：
- `ProcessTextActivity.kt`（1,428 行）同时耦合了 Activity 生命周期与全部翻译卡片 UI、UniFFI 流式调用、`DictionaryParser` 渲染、双引擎 TTS 及语言 `Spinner`。
- `ClipboardPopupActivity` 继承 `ProcessTextActivity`，在 Manifest 中声明了 `taskAffinity="com.snaptrans.app.clipboard_popup"` 与 `launchMode="singleInstance"`。在严格定制 ROM 上，`FloatingBubbleService` 携带 `FLAG_ACTIVITY_NEW_TASK` 跨任务栈拉起它会被识别为跨应用切换，导致顶部出现 `◀ X` 且背景变成纯黑（而浏览器同任务栈 `ACTION_PROCESS_TEXT` 拉起的 `ProcessTextActivity` 保持透明不黑屏）。
- Android 10+（尤其 Android 14/15 及国产定制 ROM）会限制非 Activity 的 `TYPE_APPLICATION_OVERLAY` 窗口读取剪贴板，调用 `ClipboardManager.primaryClip` 可能静默返回 `null`，代码上无法区分“系统拦截”与“剪贴板确实为空”。
- Android 14+ 的 `TileService` 移除了无 Activity 的收起通知栏 API，必须通过 `startActivityAndCollapse(PendingIntent)` 合法收起。
- `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 目前仅在 `android:name` 不存在时追加 Manifest 组件块；如果既有组件属性需要变更（例如 `ClipboardPopupActivity` 从 `singleInstance` 改为 `singleTask`），旧版 `gen/android` 工程会被跳过而无法更新。

## Goals / Non-Goals

**Goals:**
- 悬浮球点击后在任意 Android ROM 上均直接以 `WindowManager`（`TYPE_APPLICATION_OVERLAY`）在当前应用真实画面上方展示翻译卡片，彻底消除黑底与持久 `◀ X`。
- 采用“获焦悬浮窗直读优先 + 1×1px 隐形代理 Activity 兜底”的混合剪贴板策略，既在允许直读的系统上保持 0 次 Activity 跳转，又在严格 ROM 上确保 100% 能读到剪贴板。
- 抽取 `TranslatePopupController` 实现单一 UI/业务源码，并用卡片内自绘语言下拉替代 `Spinner`，消除 Service Overlay 中的 `BadTokenException`。
- 加固零权限「译剪贴板」磁贴兜底链路，并在悬浮球已运行场景下复用悬浮窗卡片。
- 双端注入脚本支持按 `android:name` 就地幂等更新已存在的 Manifest 组件声明。

**Non-Goals:**
- 不修改 Rust `snaptrans-core`、`snaptrans-ffi`、SQLite 表结构、前端 TypeScript/React、iOS 或桌面端。
- 不引入 `AccessibilityService`、`MediaProjection` 或任何新权限。
- 不尝试在 Overlay 宿主内强行开启 `TextView.setTextIsSelectable(true)`（保留「复制译文」按钮）。

## Architecture

```text
+----------------------------------+     +---------------------------------------+
| ProcessText / Share / Zero-perm  |     | FloatingBubbleService (has overlay)   |
| QS Tile (when bubble stopped)    |     |  - Bubble View (TYPE_APPLICATION_     |
+----------------+-----------------+     |    OVERLAY, FLAG_NOT_FOCUSABLE)       |
                 |                       |  - Tap -> hide bubble, attach         |
                 v                       |    focusable Overlay container        |
+----------------+-----------------+     |    Step 1: direct Clipboard read on   |
| ProcessTextActivity              |     |            onWindowFocusChanged(true) |
| ClipboardPopupActivity (hardened)|     |    Step 2: if empty/null -> launch    |
|  - Thin Activity host            |     |            ClipboardProxyActivity     |
|  - enableSelectableText = true   |     +-------------------+-------------------+
+----------------+-----------------+                         |
                 |                         +-----------------+-----------------+
                 |                         | ClipboardProxyActivity (1x1px,    |
                 |                         | no dim, no anim, singleInstance)  |
                 |                         |  - reads clipboard once on focus  |
                 |                         |  - invokes callback & finish()    |
                 |                         +-----------------+-----------------+
                 |                                           |
                 |                                           v (text or empty)
                 |                         +-----------------+-----------------+
                 |                         | Overlay Host in Bubble Service    |
                 |                         |  - enableSelectableText = false   |
                 |                         |  - handles KEYCODE_BACK dismiss   |
                 |                         |  - currentWindowMetrics insets    |
                 |                         +-----------------+-----------------+
                 |                                           |
                 +---------------------+---------------------+
                                       v
                 +---------------------+---------------------+
                 |         TranslatePopupController          |
                 |  - Shared ink-white card UI (light/dark)  |
                 |  - Custom in-card language dropdown menu  |
                 |  - UniFFI streaming + DictionaryParser    |
                 |  - System TTS / Gemini AI WAV MediaPlayer |
                 |  - Favorite toggle / Copy / Setup guide   |
                 +-------------------------------------------+

  QS Tile (ClipboardTranslateTileService) routing:
  - FloatingBubbleService.isRunning && hasOverlayPermission
      --> startActivityAndCollapse(PendingIntent -> ClipboardProxyActivity)
          (collapses shade legally on API 34+, reads clipboard, dispatches
           result to running FloatingBubbleService to show Overlay card)
  - Otherwise (zero-permission / zero-daemon default)
      --> startActivityAndCollapse(ClipboardPopupActivity)
```

## Decisions

### 1. 卡片逻辑抽离为 `TranslatePopupController` 并替换 `Spinner`
- **决策**：新建 `TranslatePopupController.kt`，持有视图引用、线程池（`Executors.newSingleThreadExecutor()`）、`SnapTransClient`、双引擎朗读（`TextToSpeech` + `MediaPlayer`）、主题与多语言状态以及 `PopupStrings`。通过轻量宿主回调契约解耦宿主差异：
  ```kotlin
  data class PopupHostConfig(
      val enableSelectableText: Boolean,
      val onDismiss: () -> Unit,
      val onOpenMainApp: () -> Unit,
  )
  ```
  `TranslatePopupController` 暴露 `buildView(): View`、`startWithText(text: String)`、`updateSafeAreaInsets(left: Int, top: Int, right: Int, bottom: Int)`、`destroy()`，并保留 `resolveLocalizedStrings(context, onResolved)` 静态辅助方法用于空剪贴板时异步读取共享语言设置后弹 Toast。
- **自绘语言下拉菜单**：将顶部 `Spinner` 替换为极简墨白触发按钮（显示当前语言 + 小三角图标）和挂载在浮窗根 `FrameLayout` 顶层的圆角下拉列表（带半透明透明点击拦截层，点菜单外收起菜单而非关闭整张卡片）。这样完全不依赖 Activity window token，避免 `Service` Overlay 展开下拉时崩溃，也让深浅色外观与卡片风格一致。
- **选词策略**：Activity 宿主传 `enableSelectableText = true` 保留原有长按选词体验；Overlay 宿主传 `enableSelectableText = false`，防止无 Activity token 的 `TextView` 长按弹系统 `ActionMode` 工具栏导致异常或位置错乱，仍保留底栏「复制译文」按钮。
- **备选方案与取舍**：在 `FloatingBubbleService` 内复制一份简化卡片代码。双份代码必然导致词典排版、TTS、双语与主题逻辑很快分叉，维护成本更高。

### 2. 混合剪贴板读取协议（Overlay 直读 + `ClipboardProxyActivity` 瞬时兜底）
- **决策**：
  - **Step 1（零跳转直读）**：点击悬浮球后，先隐藏 `bubbleView`（`View.GONE`），挂载一个全屏透明、可获焦的 `FrameLayout` 探测视图（`FLAG_LAYOUT_IN_SCREEN`，不带 `FLAG_NOT_FOCUSABLE`）。在其 `onWindowFocusChanged(true)` 回调中执行一次 `readClipboardPlainText(context)`（加 `directReadAttempted` 防抖）。若读到非空文本，立刻在同一窗口容器内填充 `TranslatePopupController.buildView()` 并调用 `startWithText(text)`，全程 0 次 Activity 跳转。
  - **Step 2（隐形代理兜底）**：若 Step 1 返回空字符串（无法区分“真为空”还是“系统静默拦截”），**先移除探测窗口**（避免遮挡代理 Activity 拿焦点），登记一个带单调递增 `requestId`（`AtomicLong`）的进程内回调，并立即 `startActivity` 拉起 `ClipboardProxyActivity`。同时挂一个 `1500ms` 超时保护（`mainHandler.postDelayed`）：若代理 Activity 因极端 ROM 限制未回调，则清理状态、恢复悬浮球显示并弹轻提示。
  - **`ClipboardProxyActivity` 实现**：
    - Manifest 声明：`exported="false"`、`taskAffinity="com.snaptrans.app.clipboard_proxy"`、`launchMode="singleInstance"`、`excludeFromRecents="true"`、`noHistory="true"`、`theme="@style/Theme.SnapTrans.ClipboardProxy"`。
    - 主题 `Theme.SnapTrans.ClipboardProxy`：基于 `@android:style/Theme.Translucent.NoTitleBar`，设置 `windowIsTranslucent=true`、`windowIsFloating=true`、`windowBackground=@android:color/transparent`、`colorBackgroundCacheHint=@null`、`backgroundDimEnabled=false`、`windowDisablePreview=true`、`windowAnimationStyle=@null`。
    - `onCreate()` 中将窗口尺寸设为 `1×1px`、`window.setFormat(PixelFormat.TRANSLUCENT)`、`overrideActivityTransition`/`overridePendingTransition(0, 0)`；在 `onWindowFocusChanged(true)` 且 `!consumed` 时一次性读取剪贴板，通过 `ClipboardProxyActivity.deliverResult(requestId, text)` 派发给 `FloatingBubbleService`，随即调用 `finish()` 并禁用退出动画。
    - 收到结果后，`FloatingBubbleService` 在主线程校验 `requestId` 并取消超时回调：若文本非空则挂载 Overlay 翻译卡片；若仍为空则恢复悬浮球显示并按共享语言设置弹出 `clipboardEmpty` Toast。
- **关键边界：磁贴联动路由**：当 `FloatingBubbleService.isRunning && hasOverlayPermission(this)` 时，`ClipboardTranslateTileService` 通过 `startActivityAndCollapse(PendingIntent)`（API 34+）或 `startActivityAndCollapse(Intent)` 拉起携带 `EXTRA_MODE_DISPATCH_TO_BUBBLE = true` 的 `ClipboardProxyActivity`。这既满足 Android 14+ 收起通知栏的强制要求，又合法取得焦点读取剪贴板，并在代理销毁后直接调用 `FloatingBubbleService.showOverlayWithText(text)`（若文本为空则同样弹本地化 Toast 不亮空卡）。
- **备选方案与取舍**：
  - 仅使用 Overlay 直读：在 Android 14/15 及部分国产 ROM 上会稳定返回 `null`，直接破坏可用性。
  - 每次都走代理 Activity：在平板和允许直读的系统上多了一次无谓的 Activity 生命周期与潜在闪烁。混合策略兼顾两端最优体验。

### 3. Overlay 卡片的焦点、返回键、安全区与生命周期协调
- **窗口参数**：使用 `WindowManager.LayoutParams.MATCH_PARENT × MATCH_PARENT`、`TYPE_APPLICATION_OVERLAY`（API 26+，低版本回退 `TYPE_PHONE`）、`PixelFormat.TRANSLUCENT`、flags 为 `FLAG_LAYOUT_IN_SCREEN`（**移除 `FLAG_NOT_FOCUSABLE`** 以接收窗口焦点、外部遮罩点击和返回键）。
- **返回键与语言菜单层级**：外层自定义 `FrameLayout` 覆写 `dispatchKeyEvent(event)`：当 `event.keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP` 时，若当前语言下拉菜单处于展开态则先收起下拉菜单，否则调用 `dismissOverlayCard()`。
- **安全区 Insets 避让**：API 30+ 通过 `windowManager.currentWindowMetrics.windowInsets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())` 计算边距并传给 `controller.updateSafeAreaInsets(...)`；同时挂载 `ViewCompat.setOnApplyWindowInsetsListener` 以适配动态旋转与导航栏模式切换；API 24–29 回退系统 `status_bar_height` / `navigation_bar_height` 资源值。
- **气泡显隐与彻底销毁**：
  - 打开卡片/探测窗口前将 `bubbleView?.visibility = View.GONE` 并取消 `idleDimRunnable`；
  - 关闭卡片后移除 Overlay 容器、调用 `controller.destroy()`、恢复 `bubbleView?.visibility = View.VISIBLE`（及 `alpha = 1f`），并重新调度 `scheduleIdleDim()`；
  - `FloatingBubbleService.onDestroy()` 中同时清理进行中的代理回调、超时任务、Overlay 窗口与 `controller.destroy()`，确保无窗口泄漏与残留 TTS 音频。
- **配置变更**：`onConfigurationChanged` 除调整悬浮球吸边位置外，若当前 Overlay 卡片正在展示，则刷新安全区 Insets 与卡片宽度钳位。

### 4. `ClipboardPopupActivity` 零权限兜底加固
- 保持独立 `taskAffinity="com.snaptrans.app.clipboard_popup"`（防止拉起主 App 任务栈），将 `launchMode` 从 `singleInstance` 改为 `singleTask`，降低部分 ROM 对 `singleInstance` 透明根任务栈的强制黑底概率。
- 在 `Theme.SnapTrans.FloatingPopup` 中补充 `<item name="android:colorBackgroundCacheHint">@null</item>` 与 `<item name="android:windowDisablePreview">true</item>`，并在 `ProcessTextActivity.onCreate()` 调 `setContentView` 前显式调用 `window.setFormat(PixelFormat.TRANSLUCENT)`。
- 这些改进同样惠及浏览器内触发的 `ProcessTextActivity` 与零权限「译剪贴板」磁贴兜底路径。

### 5. 双端注入脚本幂等就地更新 Manifest 组件
- 升级 `scripts/inject-android-assets.mjs` 的 `mergeManifestSnippet` 与 `scripts/build-android-ffi.ps1` 的对应 PowerShell 逻辑：
  - 遍历 `AndroidManifest.process-text.snippet.xml` 中提取的每个顶层 `<activity|service ...>...</activity|service>` 组件块及 `android:name`。
  - 若目标 `AndroidManifest.xml` 中已存在匹配的 `android:name="..."`：用正则定位该组件块并比较标准化空白后的内容；若不一致则**原地替换**为最新片段内容，一致则跳过；
  - 若不存在：按原有方式插入 `</application>` 之前。
- 验证标准：将含旧版 `singleInstance` 的 `ClipboardPopupActivity` 的 Manifest 连续运行两次注入脚本，第一次自动更新为 `singleTask` 且追加 `ClipboardProxyActivity`，第二次报告全部无变更且组件无重复。

## Risks / Trade-offs

- **[严格 ROM 走 Step 2 隐形代理时仍有短暂切换闪烁]** → 代理 Activity 尺寸 1×1px、无遮罩、无动画并在获焦瞬间 `finish()`（约 30–80ms），远优于常驻黑屏 + `◀ X`；在允许直读的平板/系统上则完全为 0ms。
- **[极端 ROM 拦截后台/服务拉起 `ClipboardProxyActivity`]** → 为回调挂载 `1500ms` 超时保护，超时后自动释放状态、恢复悬浮球并弹可读错误提示，不会卡死界面或丢失悬浮球。
- **[Overlay 卡片中无法自由长按划选译文片段]** → 这是规避无 Activity window token 触发系统选词条崩溃的必要权衡；底栏保留一键「复制译文」按钮覆盖主要复用场景，Activity 宿主仍保留自由选词。
- **[Manifest 正则原地替换误伤格式]** → 仅匹配带明确 `android:name="<compName>"` 且成对闭合的 `<activity|service ...>...</activity|service>` 顶层块（或自闭合块），并保留缩进规范；在双脚本验证步骤中检查最终 `AndroidManifest.xml` XML 合法性与唯一性。

## Migration Plan

- 本次变更为纯 Android 原生增量优化与内部重构，无 Rust/数据库/前端迁移需求，用户升级 APK 后直接生效。
- 如在特定机型上发现极端兼容性回归，可直接回退对应 Android 原生提交及 Manifest 片段，无持久数据影响。
