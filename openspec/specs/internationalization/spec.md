# internationalization Specification

## Purpose

为 SnapTrans 全端（WebView 多窗口、桌面系统托盘、Rust 核心与 FFI、Android 与 iOS 原生划词扩展）提供统一的界面语言偏好管理、系统语言解析与本地化展示能力，确保不同语言环境的用户获得一致且无混杂语种的交互体验。

## Requirements

### Requirement: 界面语言设置持久化与系统语言解析
系统 SHALL 在本地设置中持久化界面语言偏好（`language`），首批支持 `system`（跟随系统）、`zh-CN`（简体中文）与 `en`（English），默认值为 `system`。当偏好为 `system` 时，系统 SHALL 按统一规则解析有效语言：语言标识以 `zh` 开头（忽略大小写）时解析为 `zh-CN`，其余情况回退为 `en`。当本地设置尚未保存 `default_target_lang` 时，系统 SHALL 根据当前系统语言推导新用户的默认目标语言（中文系统为 `zh-CN`，非中文系统为 `en`），不得覆盖老用户已保存的配置。

#### Scenario: 默认跟随系统解析为简体中文
- **WHEN** 用户首次启动应用且未手动修改界面语言，系统语言为 `zh-CN`、`zh-Hans` 或 `zh-TW`
- **THEN** 有效界面语言解析为 `zh-CN`，新用户的默认目标语言推导为 `zh-CN`

#### Scenario: 默认跟随系统回退为英文
- **WHEN** 用户首次启动应用且未手动修改界面语言，系统语言为 `en-US`、`ja-JP` 或其他非中文语言
- **THEN** 有效界面语言解析为 `en`，新用户的默认目标语言推导为 `en`

#### Scenario: 老用户已有配置不受影响
- **WHEN** 已有本地数据库中已存在 `default_target_lang` 且缺失 `language` 字段
- **THEN** 系统保留用户原有的 `default_target_lang` 值不变，并将 `language` 视为 `system`

#### Scenario: 手动指定语言后持久化生效
- **WHEN** 用户在设置中选择 `en` 或 `zh-CN` 并保存
- **THEN** 系统将该偏好写入本地设置，重启应用后仍保持该语言，不再随系统语言回退

### Requirement: 设置弹窗语言切换与多窗口同步
系统 SHALL 在设置弹窗内紧邻外观设置提供「界面语言」下拉选择框（包含「跟随系统」、简体中文与 English 选项），不在主窗口顶栏新增语言切换按钮。用户在点击「保存」前切换选项 SHALL 保持草稿态，点击「保存」后统一生效，同步更新当前窗口语言、HTML `lang` 属性、桌面托盘菜单文案及其他已打开窗口。新创建的子窗口（如截图遮罩与结果浮窗）SHALL 在加载时获知当前有效界面语言，避免首帧闪烁错误语种。

#### Scenario: 取消设置不应用草稿语言
- **WHEN** 用户在设置弹窗中将界面语言从简体中文改为 English，随后点击「取消」或关闭弹窗
- **THEN** 当前界面、托盘与其他已打开窗口仍保持简体中文，本地设置不被修改

#### Scenario: 保存后主窗口与已打开浮窗即时同步
- **WHEN** 用户在设置弹窗将界面语言修改为 English 并点击「保存」，且此时截图结果浮窗处于打开状态
- **THEN** 主窗口与结果浮窗均即时切换为 English，文档 `lang` 属性更新为 `en`，桌面托盘菜单同步更新为英文

#### Scenario: 新开结果浮窗无首帧语言闪烁
- **WHEN** 当前有效界面语言为 English，用户触发截图翻译打开新的结果浮窗
- **THEN** 浮窗首帧即以 English 渲染，不先闪现简体中文再切换

### Requirement: WebView 全界面与导出内容本地化
系统 SHALL 本地化 WebView 三个窗口（主窗口、截图遮罩窗口、截图结果浮窗）中的全部用户可见文案，包括导航栏、按钮、占位符、表单标签、无障碍标签、提示信息、语言名称、翻译模式标签、模型风格名称与描述、朗读方式与精选音色日常名称、朗读按钮状态与无障碍标签、更新状态与提示、以及收藏导出的 Markdown 与 CSV 文件标题、表头和元数据标签。

#### Scenario: 英文界面下主窗口与子窗口全量英文展示
- **WHEN** 当前有效界面语言为 `en`
- **THEN** 主窗口（翻译、语音、记录、设置弹窗、更新弹窗）、截图遮罩与截图结果浮窗的所有静态文案、动态状态提示、语言名称、模式标签、模型风格文案以及朗读引擎/音色与按钮提示均以英文展示

#### Scenario: 导出收藏遵循当前界面语言
- **WHEN** 当前有效界面语言为 `en` 且用户从记录页导出收藏为 Markdown 或 CSV
- **THEN** 导出的 Markdown 标题、记录统计与元数据标签，以及 CSV 表头、模式与语言名称均以英文输出；在 `zh-CN` 下均以中文输出

### Requirement: Rust 核心与桌面后端统一本地化输出
核心层、桌面端后端与原生绑定层 SHALL 依据当前有效界面语言统一输出面向用户的错误提示、操作警告与窗口标题（涵盖缺 API Key、输入无效、网络/服务错误、存储错误、快捷键冲突、截屏权限/会话限制、实时语音连接异常与断开原因、文字朗读合成失败/缺密钥/系统语音不可用、软件更新失败与版本号校验错误、桌面窗口标题）。缺 API Key 状态的识别 SHALL 与具体展示文案解耦，避免在非中文语言下误判。LLM 翻译与词典系统提示词 SHALL 继续由目标语言驱动，不受界面语言影响。

#### Scenario: 英文环境下后端错误与提示以英文返回
- **WHEN** 当前有效界面语言为 `en`，且触发未填写 API Key、快捷键冲突、截屏受限、语音朗读合成失败或检查更新失败等错误
- **THEN** 后端返回的面向用户错误与警告文案均为英文，不混杂简体中文提示

#### Scenario: 英文环境下缺 API Key 状态正确引导设置
- **WHEN** 当前有效界面语言为 `en` 且用户未配置 API Key 即触发截图翻译、AI 语音朗读或划词翻译
- **THEN** 结果浮窗、主界面朗读提示与原生划词浮窗仍能准确识别缺密钥状态并展示跳转设置的引导按钮，不依赖匹配中文子串

#### Scenario: 界面语言不影响翻译目标语言输出
- **WHEN** 用户将界面语言设为 `en`，但将目标语言设为 `zh-CN` 并发起词句翻译
- **THEN** 译文与词典解析仍按目标语言 `zh-CN` 生成，界面 chrome 保持为 English

### Requirement: 移动端原生扩展多语言支持
移动端原生扩展（Android 选词/分享浮窗与 iOS Share Extension）SHALL 通过共享设置快照获取 `language` 偏好并按同一解析规则本地化浮窗内全部界面文案、状态徽标、按钮（含朗读与停止朗读按钮）、错误提示（含 AI 语音缺密钥与合成失败提示）与语言名称。系统级入口名称（Android 选词/分享菜单标签与 iOS Share Extension 展示名）SHALL 通过平台原生多语言资源随操作系统语言自动本地化，且 Android 资产注入脚本（CI 与本地脚本）SHALL 幂等同步多语言字符串资源。

#### Scenario: Android 原生浮窗跟随主 App 界面语言
- **WHEN** 用户在 Android 主 App 中将界面语言设为 `en` 并保存，随后在其他应用通过选词或分享触发翻译浮窗
- **THEN** 浮窗标题徽标、按钮（含朗读状态文案）、语言下拉列表及错误引导文案均以英文展示

#### Scenario: iOS Share Extension 跟随主 App 界面语言
- **WHEN** 用户在 iOS 主 App 中将界面语言设为 `en` 并保存，随后通过系统共享菜单打开 Share Extension
- **THEN** 扩展卡片内的状态标签、目标语言选择器、按钮（含朗读状态文案）与提示文案均以英文展示

#### Scenario: 移动端系统菜单入口随系统语言本地化
- **WHEN** Android 或 iOS 操作系统语言为中文或英文
- **THEN** 系统选词/分享菜单中的 SnapTrans 入口标签分别显示中文（`SnapTrans 翻译`）或英文（`SnapTrans Translate`）

#### Scenario: Android 注入脚本幂等同步多语言资源
- **WHEN** 连续多次运行 `scripts/inject-android-assets.mjs` 或 `scripts/build-android-ffi.ps1`
- **THEN** `gen/android/app/src/main/res/values/strings-snaptrans.xml` 与 `values-zh/strings-snaptrans.xml` 始终存在且内容与源资源一致
