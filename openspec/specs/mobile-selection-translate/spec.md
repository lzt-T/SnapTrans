# mobile-selection-translate Specification

## Purpose

提供 Android 与 iOS 移动端轻量级的系统选中字即译能力，通过原生 FFI 直调纯 Rust 核心并绕开 WebView，实现毫秒级弹出、低内存运行，并与主 App 安全共享设置、历史记录与生词本。

## Requirements

### Requirement: 统一原生 FFI 流式翻译与共享存储接口
核心绑定层 SHALL 向 Android（Kotlin）与 iOS（Swift）导出线程安全的原生客户端接口，支持自动区分词/句模式并流式回调推送译文，完成后写入共享 SQLite 数据库并支持切换收藏状态；同时 SHALL 在共享设置快照中暴露朗读引擎（`tts_engine`）与 AI 音色（`tts_voice`），并提供基于共享设置与内存缓存的语音合成（返回可直接播放的标准 WAV 字节）及面向系统语音的语种检测接口。

#### Scenario: 原生端发起流式词句翻译
- **WHEN** 原生扩展传入选中的文本与目标语言并发起翻译
- **THEN** FFI 层自动识别词典或句子模式，实时通过回调接口推送增量译文片段，完成后返回记录 ID 供收藏操作使用

#### Scenario: 并发共享 SQLite 无锁冲突
- **WHEN** 移动端主 App 与系统划词扩展同时打开并读写同一份本地数据库
- **THEN** 数据库以 WAL 模式与等待超时安全处理并发读写，不导致崩溃或配置丢失

#### Scenario: 原生端读取朗读配置并合成 AI 语音
- **WHEN** 原生扩展读取共享设置快照发现朗读方式为 `ai` 并请求合成指定文本
- **THEN** FFI 层复用共享密钥与音色（命中缓存时直接返回），返回标准 24kHz WAV 音频字节供原生播放器直接播报；若缺少密钥或合成失败则返回本地化错误详情

#### Scenario: 原生端调用轻量语种检测
- **WHEN** 原生扩展在系统语音模式下传入待朗读文本与语种提示（如 `auto`）
- **THEN** FFI 层返回对应的有效 BCP-47 语种标签供系统 `TextToSpeech` 或 `AVSpeechSynthesizer` 选用发音人

### Requirement: Android 系统选词菜单秒弹翻译
Android 端 SHALL 在同一个零 WebView 的轻量透明底部浮窗入口上同时注册 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND`（`text/plain`），入口标签 SHALL 引用多语言字符串资源以随系统语言展示（中文为「SnapTrans 翻译」，英文为「SnapTrans Translate」），不设置空 `taskAffinity=""` 以就地叠加在原应用之上；入口 SHALL 兼容提取 `EXTRA_PROCESS_TEXT` 与 `EXTRA_TEXT`、在加载共享设置后将目标语言下拉框同步至 `defaultTargetLang` 并按共享界面语言 `language` 本地化浮窗文案，同时在原生核心初始化或翻译过程中捕获 `Throwable` 按当前有效界面语言展示可读报错而非静默闪退。

#### Scenario: 选中文字秒弹翻译浮窗
- **WHEN** 用户在浏览器或聊天应用中选中一段文字并在系统菜单点击「SnapTrans 翻译」（英文系统为 `SnapTrans Translate`）
- **THEN** 浮窗以透明遮罩方式在当前页面上方弹出，按当前有效界面语言渲染控件，流式展示译文且不出现在系统最近任务列表中

#### Scenario: 通过系统分享菜单触发翻译浮窗
- **WHEN** 用户在不支持 `ACTION_PROCESS_TEXT` 的应用（如微信、电子书阅读器或定制浏览器）中选中文字并点击系统「分享」选择 SnapTrans 入口
- **THEN** 系统提取 `EXTRA_TEXT` 并在同一透明底部浮窗中流式展示译文，支持复制、收藏与切换目标语言

#### Scenario: 浮窗同步默认目标语言下拉状态
- **WHEN** 主 App 已将默认目标语言设置为非「简体中文」的值并触发划词或分享翻译
- **THEN** 浮窗顶部目标语言下拉框自动选中该默认语言，且不会因程序设置选中项而重复发起第二次翻译请求

#### Scenario: 浮窗内交互与退出
- **WHEN** 用户在浮窗内切换目标语言、点击复制或点亮生词本星标
- **THEN** 系统立即重新翻译、写入系统剪贴板或同步更新收藏状态；点击外部遮罩或返回键立即关闭浮窗回到原应用

#### Scenario: 未配置访问密钥引导
- **WHEN** 用户尚未在主 App 配置有效的翻译访问密钥即触发划词翻译
- **THEN** 浮窗按当前有效界面语言展示清晰提示并提供跳转主 App 设置的按钮（不依赖匹配中文子串）

#### Scenario: 底层原生加载异常时浮窗展示可读报错
- **WHEN** 原生核心初始化或翻译期间抛出 `Error` 或 `Exception`（如 `UnsatisfiedLinkError`、`NoSuchFieldError`）
- **THEN** 浮窗捕获 `Throwable` 并在卡片内按当前有效界面语言展示可读错误说明与异常摘要，而不是静默闪退或直接掉回桌面

### Requirement: Android Release 构建保留 UniFFI 与 JNA 反射符号
Android 资产注入脚本（CI 的 `scripts/inject-android-assets.mjs` 与本地的 `scripts/build-android-ffi.ps1`）SHALL 在注入原生产物时将 `proguard-snaptrans-ffi.pro` 幂等复制至 `gen/android/app/`，确保 Release APK 启用 R8/ProGuard 优化时保留 `com.sun.jna.**`、`uniffi.**`、`Structure`/`Library`/`Callback` 成员、`native` 方法及必要反射元数据。

#### Scenario: Release APK 启用 R8 混淆后划词与分享正常翻译
- **WHEN** 使用默认开启 R8 优化的 Release 配置构建并安装 Android APK，在外部应用通过选词或分享触发「SnapTrans 翻译」
- **THEN** 浮窗成功加载 `libsnaptrans_ffi.so` 并通过 UniFFI/JNA 正常完成流式翻译，不抛出 `UnsatisfiedLinkError`、`NoSuchFieldError` 等反射裁剪异常

#### Scenario: 本地与 CI 注入脚本幂等同步 ProGuard 规则
- **WHEN** 连续多次运行 `scripts/inject-android-assets.mjs` 或 `scripts/build-android-ffi.ps1`
- **THEN** `gen/android/app/proguard-snaptrans-ffi.pro` 始终存在且内容与源规则文件一致，且不重复修改 `build.gradle.kts`

### Requirement: 主 App 与划词扩展数据无缝共享
移动端主 App 与划词扩展 SHALL 读写同一份本地数据库，使密钥、默认目标语言、界面语言偏好、朗读引擎与音色偏好、历史记录与生词本实时互通。

#### Scenario: 主 App 配置即时生效
- **WHEN** 用户在主 App 修改访问密钥、默认目标语言、界面语言或朗读方式/音色并保存
- **THEN** 下次触发系统划词或分享翻译时直接读取最新设置生效，无需重复配置

#### Scenario: 划词记录同步回主 App
- **WHEN** 用户在划词浮窗完成一次翻译或收藏生词
- **THEN** 该记录在主 App 的「记录」与「生词本」视图中立即可见

### Requirement: 移动端零 WebView 原生划词扩展支持朗读
Android 选词/分享浮窗（`ProcessTextActivity`）与 iOS Share Extension（`ShareTranslateView`）SHALL 在不引入 WebView 的前提下，根据共享设置中的朗读引擎提供朗读交互：点击原文区域可朗读原文；底栏朗读按钮统一优先朗读译文内容（使用目标语言提示，词典模式下过滤音标与小标题并剥离词性前缀，仅朗读核心释义；若译文尚未生成为空则兜底朗读原文），确保「外译中」与「中译外」均能听清目标语言发音。系统语音模式下分别使用 Android `TextToSpeech` 与 iOS `AVSpeechSynthesizer`；AI 语音模式下在后台线程调用原生 FFI 语音合成接口并用原生音频播放器播报 WAV。浮窗/扩展关闭或销毁时 SHALL 立即停止播放并释放音频与 TTS 资源。

#### Scenario: Android 浮窗使用系统语音朗读选中词条
- **WHEN** 主 App 朗读方式为系统语音，用户在外部应用触发选词/分享浮窗并点击朗读
- **THEN** 浮窗通过 Android `TextToSpeech` 自动选用匹配语种朗读对应内容，且浮窗关闭时立即释放 TTS 资源

#### Scenario: iOS 共享卡片使用 AI 语音朗读并处理退出清理
- **WHEN** 主 App 朗读方式为 AI 语音且已配置访问密钥，用户在 iOS Share Extension 卡片点击朗读
- **THEN** 卡片在后台线程调用原生 FFI 合成 WAV 并通过 `AVAudioPlayer` 播放；点击关闭或退出扩展时立即停播并释放播放器

#### Scenario: 原生扩展在 AI 语音失败或缺少密钥时显式提示
- **WHEN** 主 App 设为 AI 语音但未配置密钥或网络请求失败，用户在原生浮窗/扩展点击朗读
- **THEN** 界面按当前有效界面语言展示可读错误提示，不静默回退为系统语音

### Requirement: iOS Share Extension 轻量选词卡片与 App Group 共享
iOS 端 SHALL 提供基于原生 SwiftUI 的轻量 Share Extension 源码与构建脚本，通过 App Group 共享数据库路径并直调原生 FFI，不加载 WebView 以严守系统扩展内存上限。

#### Scenario: 选中文本通过共享扩展翻译
- **WHEN** 用户在 iOS 任意应用选中文本并点击「共享」选择 SnapTrans
- **THEN** 扩展卡片直接调用原生 FFI 流式展示译文、支持复制与收藏，并写入 App Group 共享数据库
