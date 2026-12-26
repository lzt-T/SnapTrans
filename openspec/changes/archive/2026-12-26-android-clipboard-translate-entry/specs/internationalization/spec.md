# Spec Delta

## MODIFIED Requirements

### Requirement: WebView 全界面与导出内容本地化
系统 SHALL 本地化 WebView 三个窗口（主窗口、截图遮罩窗口、截图结果浮窗）中的全部用户可见文案，包括导航栏、按钮、占位符、表单标签、无障碍标签、提示信息、语言名称、翻译模式标签、模型风格名称与描述、朗读方式与精选音色日常名称、朗读按钮状态与无障碍标签、Android 悬浮球开关标题与说明及权限引导提示、更新状态与提示、以及收藏导出的 Markdown 与 CSV 文件标题、表头和元数据标签。

#### Scenario: 英文界面下主窗口与子窗口全量英文展示
- **WHEN** 当前有效界面语言为 `en`
- **THEN** 主窗口（翻译、语音、记录、设置弹窗、更新弹窗）、截图遮罩与截图结果浮窗的所有静态文案、动态状态提示、语言名称、模式标签、模型风格文案以及朗读引擎/音色与按钮提示均以英文展示

#### Scenario: 英文界面下 Android 设置页悬浮球区块英文展示
- **WHEN** 当前有效界面语言为 `en` 且应用运行在 Android 平台，用户打开设置弹窗
- **THEN** 「跨应用翻译悬浮球」开关标题、功能说明与悬浮窗权限引导文案均以英文展示；在 `zh-CN` 下均以简体中文展示

#### Scenario: 导出收藏遵循当前界面语言
- **WHEN** 当前有效界面语言为 `en` 且用户从记录页导出收藏为 Markdown 或 CSV
- **THEN** 导出的 Markdown 标题、记录统计与元数据标签，以及 CSV 表头、模式与语言名称均以英文输出；在 `zh-CN` 下均以中文输出

### Requirement: 移动端原生扩展多语言支持
移动端原生扩展（Android 选词/分享/剪贴板浮窗、控制中心快捷磁贴、悬浮球前台服务与 iOS Share Extension）SHALL 通过共享设置快照获取 `language` 偏好并按同一解析规则本地化浮窗内全部界面文案、状态徽标、按钮（含朗读与停止朗读按钮）、错误提示（含 AI 语音缺密钥、合成失败及剪贴板为空提示）与语言名称。系统级入口名称（Android 选词/分享菜单标签、控制中心双快捷磁贴标签、悬浮球前台服务通知渠道与内容/关闭按钮、授权引导提示与 iOS Share Extension 展示名）SHALL 通过平台原生多语言资源随操作系统语言自动本地化，且 Android 资产注入脚本（CI 与本地脚本）SHALL 幂等同步多语言字符串资源。

#### Scenario: Android 原生浮窗跟随主 App 界面语言
- **WHEN** 用户在 Android 主 App 中将界面语言设为 `en` 并保存，随后在其他应用通过选词、分享或剪贴板入口触发翻译浮窗
- **THEN** 浮窗标题徽标、按钮（含朗读状态文案）、语言下拉列表、空剪贴板提示及错误引导文案均以英文展示

#### Scenario: iOS Share Extension 跟随主 App 界面语言
- **WHEN** 用户在 iOS 主 App 中将界面语言设为 `en` 并保存，随后通过系统共享菜单打开 Share Extension
- **THEN** 扩展卡片内的状态标签、目标语言选择器、按钮（含朗读状态文案）与提示文案均以英文展示

#### Scenario: 移动端系统菜单入口随系统语言本地化
- **WHEN** Android 或 iOS 操作系统语言为中文或英文
- **THEN** 系统选词/分享菜单中的 SnapTrans 入口标签分别显示中文（`SnapTrans 翻译`）或英文（`SnapTrans Translate`）

#### Scenario: Android 磁贴与悬浮球通知随系统语言本地化
- **WHEN** Android 操作系统语言为中文或英文
- **THEN** 控制中心双快捷磁贴标签、悬浮球前台服务通知标题/正文/关闭按钮及悬浮窗授权提示均分别以简体中文或英文展示

#### Scenario: Android 注入脚本幂等同步多语言资源
- **WHEN** 连续多次运行 `scripts/inject-android-assets.mjs` 或 `scripts/build-android-ffi.ps1`
- **THEN** `gen/android/app/src/main/res/values/strings-snaptrans.xml` 与 `values-zh/strings-snaptrans.xml` 始终存在且内容与源资源一致
