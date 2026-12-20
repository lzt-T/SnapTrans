# Tasks

## 1. Android 权限与安全区原生注入

- [x] 1.1 在 `scripts/inject-android-assets.mjs` 中新增幂等函数 `ensureAudioPermissions(manifestPath)`，向 `AndroidManifest.xml` 的 `<manifest>` 内注入 `android.permission.RECORD_AUDIO`、`android.permission.MODIFY_AUDIO_SETTINGS` 与可选特性 `android.hardware.microphone`（`required="false"`）；使用临时模拟 `AndroidManifest.xml` 连续运行两次校验 XML 合法且无重复节点
- [x] 1.2 新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt`（包名 `com.snaptrans.app`，继承 `TauriActivity`），启用 `enableEdgeToEdge()` 并挂载 `ViewCompat.setOnApplyWindowInsetsListener` 应用 `systemBars() or displayCutout()` 安全区 padding，同时按当前 `uiMode` 设置浅色 `#FAFAFA` / 深色 `#09090B` 根背景色；确认 `inject-android-assets.mjs` 会将其复制到 `gen/android/app/src/main/java/com/snaptrans/app/MainActivity.kt` 并核查 Android Gradle 模板是否自带对应 AndroidX 依赖
- [x] 1.3 在 `apps/tauri-app/mobile/ios/` 或 README/移动端接入说明中补充 iOS 主 App `Info.plist` 需声明 `NSMicrophoneUsageDescription` 的简明说明，并确认文案完整清晰

## 2. 前端平台识别、顶部导航与安全区样式

- [x] 2.1 新增 `apps/tauri-app/src/utils/platform.ts`，导出同步函数 `isMobilePlatform()` 识别 Android / iOS / iPadOS 环境，并确认无首帧闪烁且不引入新依赖
- [x] 2.2 改造 `apps/tauri-app/src/App.tsx`：基于 `isMobilePlatform()` 在移动端隐藏桌面专属「截图翻译」按钮（桌面端保留）；在 `< sm` 窄屏下隐藏 `SnapTrans` 品牌文字仅留 `S` 图标；为三枚导航 Tab 添加 `whitespace-nowrap` 与窄屏紧凑内边距；更新徽章在窄屏保持紧凑；在根容器补齐 `overflow-x-hidden`
- [x] 2.3 更新 `apps/tauri-app/index.html` 在 viewport meta 中追加 `viewport-fit=cover`，并在 `apps/tauri-app/src/index.css` 为 `html, body, #root` 补齐 `overflow-x: hidden` 与 `env(safe-area-inset-*)` 兜底安全边距

## 3. 语音页录音浮岛自适应

- [x] 3.1 调整 `apps/tauri-app/src/pages/voice/index.tsx` 底部录音控制浮岛为 `w-full max-w-sm`（或 `max-w-full`）并收窄窄屏水平内边距/间距，调整 `apps/tauri-app/src/pages/voice/WaveformCanvas.tsx` 宽度为 `min-w-0 flex-1 sm:w-52 sm:flex-none` 并确认动态宽度下 Canvas 正常重绘

## 4. 集成验证与真机回归

- [ ] 4.1 执行前端类型检查与生产构建（与项目包管理器 `pnpm` 一致），确认无 TypeScript 或打包错误
- [x] 4.2 在 360px 移动端视口、380px 桌面最小宽度视口与 >= 640px 宽屏视口下检查导航栏与语音浮岛表现：确认单行不折行、所有按钮完整可见、无横向溢出与滚动，且移动端隐藏截图入口而桌面端保留
- [ ] 4.3 构建并安装 Android APK 到真机（Android 15/16 Edge-to-Edge 环境）：验证首次点击录音弹出系统麦克风权限对话框、允许后声波与双语字幕正常且系统权限设置页可见麦克风开关；验证顶部状态栏与底部手势条不遮挡内容且底色随主题协调，软键盘弹出时翻译页输入区域行为正常

## Workflow follow-up

- 待实现并完成真机回归后，执行归档流程将 `mobile-ui-layout` 与 `realtime-voice-translate` 增量同步至主规格。
