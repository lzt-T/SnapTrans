# Spec Delta

## MODIFIED Requirements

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

### Requirement: 主 App 与划词扩展数据无缝共享
移动端主 App 与划词扩展 SHALL 读写同一份本地数据库，使密钥、默认目标语言、界面语言偏好、朗读引擎与音色偏好、历史记录与生词本实时互通。

#### Scenario: 主 App 配置即时生效
- **WHEN** 用户在主 App 修改访问密钥、默认目标语言、界面语言或朗读方式/音色并保存
- **THEN** 下次触发系统划词或分享翻译时直接读取最新设置生效，无需重复配置

#### Scenario: 划词记录同步回主 App
- **WHEN** 用户在划词浮窗完成一次翻译或收藏生词
- **THEN** 该记录在主 App 的「记录」与「生词本」视图中立即可见

## ADDED Requirements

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
