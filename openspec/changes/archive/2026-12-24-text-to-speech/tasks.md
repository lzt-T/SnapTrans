# Tasks

## 1. 核心层与设置存储 (`crates/snaptrans-core`)

- [x] 1.1 在 `crates/snaptrans-core/src/types.rs` 中新增 `DEFAULT_TTS_ENGINE`（`"system"`）、`DEFAULT_TTS_VOICE`（`"Kore"`）、`SUPPORTED_TTS_VOICES`、`TtsEngine`、`TtsRequest`、`TtsStreamEvent`（含与文案解耦的错误码），并为 `AppSettings` 增量添加带 `#[serde(default)]` 的 `tts_engine` 与 `tts_voice` 字段；在 `crates/snaptrans-core/src/storage/mod.rs` 读写 `tts_engine` / `tts_voice` 并补充单元测试验证缺省回退与老配置兼容（运行 `cargo test -p snaptrans-core storage` 通过）。
- [x] 1.2 在 `crates/snaptrans-core/src/i18n.rs` 新增中英文双语 TTS 错误与提示文案（缺密钥、空文本、合成失败、不支持的音色/系统语音不可用等），验证 `cargo test -p snaptrans-core` 通过且英文环境下无中文混杂。
- [x] 1.3 新增 `crates/snaptrans-core/src/tts/lang_detect.rs` 实现面向系统语音 `auto` 语种的轻量规则检测（覆盖 `zh-CN`、`ja`、`ko`、`fr`、`de`、`es` 与默认兜底 `en`），并编写覆盖 7 个语种与混合文本的单元测试（运行 `cargo test -p snaptrans-core lang_detect` 通过）。
- [x] 1.4 新增 `crates/snaptrans-core/src/tts/cache.rs` 实现线程安全内存 LRU 缓存（键为 `(voice, normalized_text)`，上限 24 条且总 PCM 不超过 8 MB，超限淘汰、超单条上限跳过缓存），并编写淘汰与命中单元测试（运行 `cargo test -p snaptrans-core cache` 通过）。
- [x] 1.5 新增 `crates/snaptrans-core/src/tts/mod.rs`（`TtsSynthesizer` trait、`DEFAULT_TTS_MODEL = "gemini-3.8-flash-lite-tts"`、`pcm24k_to_wav` 44 字节 RIFF/WAV 头封装与模块导出）及 `crates/snaptrans-core/src/tts/gemini.rs`（复用 `v1beta/interactions?alt=sse` 与 `Api-Revision: 2026-05-20`，解析 `step.delta` 音频 chunk 并接入 LRU 缓存），在 `crates/snaptrans-core/src/lib.rs` 导出公共接口；编写 SSE 解析与 WAV 头格式单元测试（运行 `cargo test -p snaptrans-core tts` 通过）。

## 2. 原生 FFI 层 (`crates/snaptrans-ffi`)

- [x] 2.1 在 `crates/snaptrans-ffi/src/lib.rs` 中为 `FfiSettings` 增量导出 `tts_engine` 与 `tts_voice`，并在 `SnapTransClient` 中新增 `synthesize_speech(text: String) -> Result<Vec<u8>, FfiError>`（读取共享密钥与音色、复用核心 LRU 缓存并返回 24kHz WAV 字节）与 `detect_speech_language(text: String, lang_hint: String) -> String`；运行 `cargo check -p snaptrans-ffi` 与 `cargo test -p snaptrans-ffi` 验证编译与导出契约无误。
- [x] 2.2 按仓库现有脚本重新生成 UniFFI Kotlin/Swift 绑定声明（核对 `FfiSettings`、`synthesizeSpeech`、`detectSpeechLanguage` 签名完整同步，且无破坏已有 `translateSelection` 调用）。

## 3. 桌面端 Tauri 后端 (`apps/tauri-app/src-tauri`)

- [x] 3.1 在 `apps/tauri-app/src-tauri/Cargo.toml` 桌面端 target 依赖下引入轻量 `tts` crate，新增 `apps/tauri-app/src-tauri/src/tts.rs`：实现独立后台线程托管的桌面系统 TTS 控制器（`tts_speak_system`、`tts_stop_system`，播完通过事件通知前端，懒初始化避免启动耗时，失败返回本地化错误）以及可瞬时取消的 AI 语音流式任务（`tts_speak_ai_stream`、`tts_stop`）。
- [x] 3.2 在 `apps/tauri-app/src-tauri/src/lib.rs` 中将 TTS 状态挂载至 `AppState`，注册上述 Tauri 命令，在 `save_settings` 后广播 `settings:tts-changed` 事件实现多窗口同步，并在 `prepare_for_quit` / 关窗清理路径停止当前朗读；运行 `cargo check --manifest-path apps/tauri-app/src-tauri/Cargo.toml` 验证通过。

## 4. 前端共用播放器、状态管理与国际化 (`apps/tauri-app/src`)

- [x] 4.1 从 `apps/tauri-app/src/pages/voice/audioEngine.ts` 抽离 `PcmAudioPlayer` 至 `apps/tauri-app/src/utils/pcmAudioPlayer.ts`（补充 `onIdle` 播放结束回调），更新 `audioEngine.ts` 复用该模块，确认 `pnpm --dir apps/tauri-app build` 通过且实时语音播报逻辑无回归。
- [x] 4.2 更新 `apps/tauri-app/src/types/translate.ts`、`apps/tauri-app/src/constants/languages.ts`（新增 `TTS_ENGINE_CODES` 与 5 档 `TTS_VOICE_IDS` 选项辅助函数）、`apps/tauri-app/src/stores/useSettingsStore.ts`（默认 `ttsEngine: 'system'`、`ttsVoice: 'Kore'`）与 `apps/tauri-app/src/utils/platform.ts`（补充 Android 原生系统 TTS JS 桥接调用封装）。
- [x] 4.3 在 `apps/tauri-app/src/i18n/locales/zh-CN.ts` 与 `en.ts` 中同步补齐「朗读语音」设置项、朗读方式标签、5 档日常语言音色名称与描述、朗读/停止/加载无障碍标签及错误/缺密钥提示文案（确保两份词典键结构完全一致，运行 `pnpm --dir apps/tauri-app exec tsc --noEmit` 通过）。
- [x] 4.4 新增 `apps/tauri-app/src/services/ttsService.ts` 与 `apps/tauri-app/src/stores/useTtsStore.ts`：实现全局单路互斥状态机（`activeId`、`status`、递增 `sessionSeq` 防串音、监听 `settings:tts-changed` 同步设置、缺密钥/合成失败显式提示不静默降级）。

## 5. 前端设置弹窗与四大入口 UI 集成

- [x] 5.1 在 `apps/tauri-app/src/components/SettingsDialog/index.tsx` 新增「朗读语音」区块（朗读方式下拉：系统语音 / AI 语音；仅选 AI 语音时露出 5 档精选音色下拉及未配置密钥提示；遵循草稿-保存生效模式），核验取消不生效、保存即时同步。
- [x] 5.2 在 `apps/tauri-app/src/pages/translate/index.tsx` 与 `components/DictionaryResult/index.tsx` 接入朗读按钮：原文非空时提供原文朗读；句子/纯文本回退态在右顶栏提供译文朗读；词典模式在词头/音标行旁朗读原文词条、在每条双语例句旁朗读例句原文（不展示整段混读译文按钮）。
- [x] 5.3 在 `apps/tauri-app/src/pages/history/index.tsx` 每条记录卡片操作区新增朗读原文按钮（`stopPropagation()` 不误触回填），区分空闲/加载/播放图标状态。
- [x] 5.4 在 `apps/tauri-app/src/pages/screenshot-pin/index.tsx` 展开态的每个译文段落块复制图标旁新增朗读按钮（保持纯 1:1 无边框贴图态零常驻按钮），并在 `useScreenshotPin.ts` 关闭贴图前停播属于该贴图的朗读。
- [x] 5.5 在 `apps/tauri-app/src/App.tsx` 主导航切换时调用 `useTtsStore.getState().stop()`，在 `apps/tauri-app/src/pages/voice/useVoiceTranslate.ts` 开始录音前调用 `stop()`，防止页面切换与语音录音串音；运行 `pnpm --dir apps/tauri-app exec tsc --noEmit && pnpm --dir apps/tauri-app build` 验证通过。

## 6. 移动端原生桥接与零 WebView 划词扩展

- [x] 6.1 在 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt` 的 `SnapTransAndroidBridge` 懒初始化 `android.speech.tts.TextToSpeech`，导出 `speakSystemText(text, lang)` / `stopSystemSpeech()` 并在 `onDestroy` 调用 `shutdown()`，完成播放后通知前端复位。
- [x] 6.2 在 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt` 接入共享设置驱动的朗读按钮（词典模式读原文词条、句子模式读译文并支持点按原文朗读原文）：系统语音走 `TextToSpeech`，AI 语音后台调用 `synthesizeSpeech` 并通过固定临时 WAV 文件 `MediaPlayer`（或 `AudioTrack`）播放，显式展示缺密钥/失败文案，浮窗退出时立即停止并释放资源；同步补齐中英双语 `PopupStrings`。
- [x] 6.3 在 `apps/tauri-app/mobile/ios/ShareExtension/ShareTranslateView.swift` 接入共享设置驱动的朗读按钮（规则同 Android）：系统语音走 `AVSpeechSynthesizer`，AI 语音后台调用 `synthesizeSpeech` 并通过 `AVAudioPlayer(data:)` 播放，显式展示缺密钥/失败文案，并在 `onDisappear`/关闭时释放播放器；同步补齐中英双语 `ShareStrings`。

## 7. 集成验证与收尾检查

- [x] 7.1 运行完整 Rust 与前端检查：`cargo test --workspace`（或相关 crate）与 `pnpm --dir apps/tauri-app exec tsc --noEmit && pnpm --dir apps/tauri-app build`，确认全部测试与构建通过且无新增警告回归。
- [ ] 7.2 桌面端手测验证：默认系统语音（无 Key 可发声、自动检测中/日/英选对发音人）、切换 AI 语音（流式播报、重复点读命中缓存、缺 Key 明确引导、错误不静默降级）、词典拆读、历史卡片不误回填、截图纯贴图态无常驻按钮/展开卡片可逐段朗读、单路互斥打断与切页/关窗/开录音自动停播，以及中英文界面切换。
- [ ] 7.3 移动端联调验收记录：在 Android（主 App 与 Release R8 划词/分享浮窗）验证系统语音与 AI 语音播放及退出释放；记录 iOS Share Extension 与 WKWebView `AVSpeechSynthesizer` 在静音开关场景下的真机验证结果。

## Workflow follow-up

- 待所有实现与验证任务完成并通过评审后，执行归档流程将 `text-to-speech` 增量规格合入 `openspec/specs/`。
