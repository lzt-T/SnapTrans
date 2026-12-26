# Tasks

## 1. Android 剪贴板翻译底座

- [x] 1.1 在 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt` 新增内部剪贴板翻译 Action/Extra 常量，在 `onWindowFocusChanged(true)` 中实现一次性读取 `ClipboardManager`（配合 `clipboardConsumed` 标志位防重复触发），并验证空剪贴板/非文本场景不渲染空卡片、弹出本地化 Toast 后立即 `finish()`
- [x] 1.2 在剪贴板读取到非空文本后按原有路径构建 `buildPopupView` 并调用 `initAndTranslate()`，确认 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND` 入口路径不触发任何额外剪贴板读取且现有翻译/收藏/双引擎朗读逻辑完整复用
- [x] 1.3 在 `apps/tauri-app/mobile/android/src/main/res/values/strings.xml` 与 `values-zh/strings.xml` 补齐剪贴板为空、双快捷磁贴标签、悬浮球前台服务通知渠道/标题/正文/关闭按钮及悬浮窗授权提示的中英文字符串资源，核对两端 key 完全一致

## 2. Android 控制中心双快捷磁贴

- [x] 2.1 在 `apps/tauri-app/mobile/android/src/main/res/drawable/` 新增磁贴与悬浮球矢量图标（`ic_tile_translate.xml`、`ic_tile_bubble.xml`、`ic_bubble_logo.xml`），确认单色矢量规范适配系统控制中心磁贴渲染
- [x] 2.2 新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ClipboardTranslateTileService.kt`，点击时收起通知栏并以内部剪贴板 Action 拉起 `ProcessTextActivity`（API 34+ 使用 `PendingIntent` 版 `startActivityAndCollapse`，API 24–33 使用 `Intent` 版），确认无特殊权限要求且不启动常驻服务
- [x] 2.3 新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/FloatingBubbleTileService.kt`，在 `onStartListening()` 与点击后同步 `FloatingBubbleService` 运行状态；已授权时一键启停悬浮球，未授予 `SYSTEM_ALERT_WINDOW` 时按 API 版本兼容分支跳转系统「显示在其他应用上层」设置页并弹出本地化引导 Toast

## 3. Android 贴边悬浮球与退场即毁前台服务

- [x] 3.1 新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/FloatingBubbleService.kt`，实现基于 `WindowManager` 的墨白圆形徽标悬浮球（API 26+ `TYPE_APPLICATION_OVERLAY` 与低版本回退、`FLAG_NOT_FOCUSABLE`、跟随深浅色）、拖动越过 `scaledTouchSlop` 区分单击与拖动、松手平滑左右吸边并记忆位置至 `SharedPreferences("snaptrans_bubble")`、屏幕旋转/尺寸变化坐标钳位，以及静止 2.5 秒自动半透明（触摸即恢复不透明）
- [x] 3.2 在 `FloatingBubbleService.kt` 中实现单击直拉 `ProcessTextActivity` 剪贴板翻译模式（捕获异常防崩溃）、拖动时底部 `×` 关闭靶区与松手热区退出，以及 `IMPORTANCE_LOW` 静音前台通知（「关闭悬浮球」`PendingIntent` 动作），确保 `onDestroy()` 移除全部悬浮 View、取消动画与回调、更新静态运行态并触发 `TileService.requestListeningState` 与 `MainActivity` 状态回调
- [x] 3.3 为前台服务补齐 `SecurityException` / `IllegalStateException` 异常兜底与 Android 13+ 无通知权限时的优雅降级逻辑，验证拒授 `POST_NOTIFICATIONS` 时服务不崩溃且可通过拖动关闭靶区、磁贴或设置页正常关闭

## 4. 主应用设置页开关与原生 JS 桥接

- [x] 4.1 扩展 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt` 的 `SnapTransAndroid` 桥接对象，新增 `hasOverlayPermission`、`openOverlayPermissionSettings`、`isFloatingBubbleRunning`、`setFloatingBubbleEnabled`，并在 `onResume()` 及悬浮球运行状态变更时向 WebView 派发 `snaptrans-android-bubble-state` 自定义事件
- [x] 4.2 更新 `apps/tauri-app/src/utils/platform.ts`，补齐对应桥接类型声明与安全封装（含 `isAndroidPlatform()` 判定、权限检查、启停悬浮球与状态订阅辅助方法），确保桌面端与 iOS 环境调用安全无报错
- [x] 4.3 更新 `apps/tauri-app/src/i18n/locales/zh-CN.ts`、`apps/tauri-app/src/i18n/locales/en.ts` 与 `apps/tauri-app/src/components/SettingsDialog/index.tsx`，仅在 Android 平台渲染即时生效的「跨应用翻译悬浮球」开关与权限引导说明，并监听原生状态事件同步最新权限/运行状态（不改动 SQLite `app_settings` 结构）

## 5. Manifest 片段与双端构建注入脚本幂等同步

- [x] 5.1 更新 `apps/tauri-app/mobile/android/AndroidManifest.process-text.snippet.xml`，新增 `ClipboardTranslateTileService`、`FloatingBubbleTileService` 与 `FloatingBubbleService`（含 `android:foregroundServiceType="specialUse"` 与 `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`）声明，保持 `ProcessTextActivity` 的 `PROCESS_TEXT` / `SEND` 声明完整且不将内部剪贴板 Action 暴露到外部 `<intent-filter>`
- [x] 5.2 升级 `scripts/inject-android-assets.mjs`：将 `mergeManifestSnippet` 改为按各组件 `android:name` 逐项幂等检查合并（兼容已有旧版 `gen/android` 目录），幂等注入 `SYSTEM_ALERT_WINDOW`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_SPECIAL_USE`、`POST_NOTIFICATIONS` 权限，并同步 `res/drawable/` 矢量图标至 `gen/android/app/src/main/res/drawable/`
- [x] 5.3 同步升级 `scripts/build-android-ffi.ps1`：补齐与 `inject-android-assets.mjs` 对齐的 Manifest 逐组件幂等合并、四项权限幂等注入以及 `res/drawable/` 矢量图标同步，并确认 `values/strings-snaptrans.xml` 与 `values-zh/strings-snaptrans.xml` 均被同步

## 6. 集成验证与真机验收

- [x] 6.1 运行 `pnpm --dir apps/tauri-app exec tsc --noEmit` 与 `pnpm --dir apps/tauri-app build`，确认 TypeScript 类型检查与前端构建零错误
- [x] 6.2 使用临时/真实 `gen/android` 样例连续两次执行 `scripts/inject-android-assets.mjs`（以及具备 PowerShell 环境时检查 `scripts/build-android-ffi.ps1`），确认 `AndroidManifest.xml` 中每个组件与权限仅出现一次、`res/drawable/` 与双语 `strings-snaptrans.xml` 内容一致
- [ ] 6.3 编译 Android Release APK（含 R8 混淆）并在真机完成端到端验收：在 X / 微信等屏蔽 `PROCESS_TEXT` 应用中分别验证「译剪贴板」磁贴、空剪贴板轻提示不闪空卡、「翻译悬浮球」磁贴授权与启停、悬浮球拖动吸边/2.5 秒半透明/单击秒译/拖入底部 `×` 与通知栏关闭，以及设置页与磁贴双向状态同步和中文/英文切换展示

## Workflow follow-up

- 真机验收通过后，运行归档流程（`openspec archive`）将本变更合并回 `openspec/specs/`。
