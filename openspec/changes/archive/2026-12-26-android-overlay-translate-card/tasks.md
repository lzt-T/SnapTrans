# Tasks

## 1. 抽取共享翻译卡片控制器与自绘语言选择器

- [x] 1.1 新建 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/TranslatePopupController.kt`，从 `ProcessTextActivity.kt` 完整迁移 `PopupStrings`、极简墨白深浅色主题、UniFFI 流式翻译、`DictionaryParser` 分层词典渲染、生词收藏、复制译文、双引擎朗读（`TextToSpeech` + Gemini AI WAV `MediaPlayer`）、未配置密钥引导及 `resolveLocalizedStrings` / `readClipboardPlainText` 公共辅助方法，并通过 `PopupHostConfig`（`enableSelectableText`、`onDismiss`、`onOpenMainApp`）解耦宿主差异；确认无任何 Activity 强依赖引用
- [x] 1.2 在 `TranslatePopupController.kt` 中用挂载于卡片根 `FrameLayout` 内的自绘轻量语言下拉层（含点击外部收起拦截层与 `collapseLanguageMenuIfExpanded()` 接口）替换原生 `Spinner`，确认深浅主题同步、选中项高亮、切换语言立即重新发起翻译，且全程不依赖 Activity window token

## 2. 重构 Activity 宿主与加固零权限兜底

- [x] 2.1 精简重构 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt` 为薄 Activity 宿主（复用 `TranslatePopupController`，传入 `enableSelectableText = true`），并在 `onCreate()` 调用 `setContentView` 前显式设置 `window.setFormat(PixelFormat.TRANSLUCENT)`，确认既有 `ACTION_PROCESS_TEXT`、`ACTION_SEND` 及内部剪贴板模式逻辑完整保留且不重复读剪贴板
- [x] 2.2 在 `apps/tauri-app/mobile/android/src/main/res/values/styles.xml` 中为 `Theme.SnapTrans.FloatingPopup` 补齐 `android:colorBackgroundCacheHint="@null"` 与 `android:windowDisablePreview="true"`，并新增无遮罩、无动画的 1×1px 透明主题 `Theme.SnapTrans.ClipboardProxy`；核对主题继承关系与 XML 格式正确

## 3. 实现隐形代理与升级悬浮球原地 Overlay 卡片

- [x] 3.1 新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ClipboardProxyActivity.kt`，设置窗口为 1×1px 全透明且禁用进退场动画；在 `onWindowFocusChanged(true)` 时一次性读取剪贴板纯文本，支持按 `requestId` 回调给 `FloatingBubbleService` 或按 `EXTRA_MODE_DISPATCH_TO_BUBBLE` 直接派发至运行中的悬浮球服务后立即 `finish()`
- [x] 3.2 升级 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/FloatingBubbleService.kt`，将点击悬浮球改为先隐藏气泡、挂载可获焦 `TYPE_APPLICATION_OVERLAY` 探测/卡片容器，实现“Step 1 获焦直读剪贴板 -> Step 2 为空/被拦时移除探测窗口并拉起 `ClipboardProxyActivity`（附 `1500ms` 超时保护）”的混合读取协议；读到非空文本后直接在同一 Overlay 容器内挂载 `TranslatePopupController`（`enableSelectableText = false`）并支持空剪贴板本地化 Toast 轻提示
- [x] 3.3 在 `FloatingBubbleService.kt` 中补齐返回键拦截（`dispatchKeyEvent` 优先收起语言菜单、再关闭卡片）、安全区 Insets 避让（API 30+ `currentWindowMetrics.windowInsets` 与 API 24–29 系统尺寸回退）、`onConfigurationChanged` 卡片布局刷新，以及卡片关闭与服务 `onDestroy()` 时彻底移除视图、取消超时回调、释放 TTS/MediaPlayer/线程并恢复气泡显示

## 4. 对接「译剪贴板」快捷磁贴路由

- [x] 4.1 更新 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ClipboardTranslateTileService.kt`：当 `FloatingBubbleService.isRunning && FloatingBubbleService.hasOverlayPermission(this)` 时，通过 `startActivityAndCollapse`（兼容 API 34+ `PendingIntent` 与低版本 `Intent`）拉起携带 `EXTRA_MODE_DISPATCH_TO_BUBBLE = true` 的 `ClipboardProxyActivity` 复用悬浮窗卡片；否则保持零权限零常驻路径拉起加固后的 `ClipboardPopupActivity`

## 5. 更新 Manifest 片段与双端构建注入脚本

- [x] 5.1 更新 `apps/tauri-app/mobile/android/AndroidManifest.process-text.snippet.xml`：将 `.ClipboardPopupActivity` 的 `android:launchMode` 由 `singleInstance` 改为 `singleTask`（保留独立 `taskAffinity`），并新增 `.ClipboardProxyActivity`（`exported="false"`、`taskAffinity="com.snaptrans.app.clipboard_proxy"`、`launchMode="singleInstance"`、`excludeFromRecents="true"`、`noHistory="true"`、`theme="@style/Theme.SnapTrans.ClipboardProxy"`）声明
- [x] 5.2 升级 `scripts/inject-android-assets.mjs` 的 `mergeManifestSnippet` 与 `scripts/build-android-ffi.ps1` 的 Manifest 合并逻辑，使其在补充缺失组件的同时，对已存在且内容有差异的组件块（按 `android:name` 匹配）执行幂等就地替换更新，保持 XML 格式合法且不产生重复条目

## 6. 集成验证与真机验收

- [x] 6.1 使用含旧版 `singleInstance` `ClipboardPopupActivity` 的测试 `AndroidManifest.xml` 连续两次运行 `scripts/inject-android-assets.mjs`（并在 PowerShell 下校验 `scripts/build-android-ffi.ps1` 同逻辑），确认首次准确原地更新为 `singleTask` 且追加 `ClipboardProxyActivity`，第二次无变更、零重复标签且 XML 合法
- [x] 6.2 在具备 Android SDK/NDK 环境下执行 Kotlin 编译或 Release APK 构建（含 R8 混淆），确认 `TranslatePopupController`、`ClipboardProxyActivity`、`FloatingBubbleService`、`ProcessTextActivity` 与 `ClipboardTranslateTileService` 均零编译错误且无缺失引用
- [x] 6.3 在复现黑屏的手机与平板上完成真机端到端验收：在 X / 微信中点击悬浮球确认原地叠加在真实画面上方（无黑屏、无持久 `◀ X`）、测试卡片内语言下拉切换不崩溃、验证外部遮罩/关闭按钮/返回键关闭并恢复悬浮球、验证拖动关闭靶区与通知栏关闭彻底清理卡片与服务、验证空剪贴板轻提示不闪空卡、验证浏览器 `PROCESS_TEXT` 划词与零权限「译剪贴板」磁贴及悬浮球运行中磁贴联动均正常

## Workflow follow-up

- 真机验收通过后，运行归档流程（`openspec archive`）将本变更合并回 `openspec/specs/mobile-selection-translate/spec.md`。
