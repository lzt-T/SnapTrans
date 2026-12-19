# mobile-selection-translate Specification

## Purpose

提供 Android 与 iOS 移动端轻量级的系统选中字即译能力，通过原生 FFI 直调纯 Rust 核心并绕开 WebView，实现毫秒级弹出、低内存运行，并与主 App 安全共享设置、历史记录与生词本。

## Requirements

### Requirement: 统一原生 FFI 流式翻译与共享存储接口
核心绑定层 SHALL 向 Android（Kotlin）与 iOS（Swift）导出线程安全的原生客户端接口，支持自动区分词/句模式并流式回调推送译文，完成后写入共享 SQLite 数据库并支持切换收藏状态。

#### Scenario: 原生端发起流式词句翻译
- **WHEN** 原生扩展传入选中的文本与目标语言并发起翻译
- **THEN** FFI 层自动识别词典或句子模式，实时通过回调接口推送增量译文片段，完成后返回记录 ID 供收藏操作使用

#### Scenario: 并发共享 SQLite 无锁冲突
- **WHEN** 移动端主 App 与系统划词扩展同时打开并读写同一份本地数据库
- **THEN** 数据库以 WAL 模式与等待超时安全处理并发读写，不导致崩溃或配置丢失

### Requirement: Android 系统选词菜单秒弹翻译
Android 端 SHALL 注册 `ACTION_PROCESS_TEXT` 入口，在任意应用选中文字并点击「SnapTrans 翻译」时以透明底部圆角浮窗展示译文，且不启动 WebView、不破坏原应用任务栈。

#### Scenario: 选中文字秒弹翻译浮窗
- **WHEN** 用户在浏览器或聊天应用中选中一段文字并在系统菜单点击「SnapTrans 翻译」
- **THEN** 浮窗以透明遮罩方式在当前页面上方弹出，流式展示译文且不出现在系统最近任务列表中

#### Scenario: 浮窗内交互与退出
- **WHEN** 用户在浮窗内切换目标语言、点击复制或点亮生词本星标
- **THEN** 系统立即重新翻译、写入系统剪贴板或同步更新收藏状态；点击外部遮罩或返回键立即关闭浮窗回到原应用

#### Scenario: 未配置访问密钥引导
- **WHEN** 用户尚未在主 App 配置有效的翻译访问密钥即触发划词翻译
- **THEN** 浮窗展示清晰的中文提示并提供「打开 SnapTrans 设置」按钮跳转主 App

### Requirement: 主 App 与划词扩展数据无缝共享
移动端主 App 与划词扩展 SHALL 读写同一份本地数据库，使密钥、默认目标语言、历史记录与生词本实时互通。

#### Scenario: 主 App 配置即时生效
- **WHEN** 用户在主 App 修改访问密钥或默认目标语言并保存
- **THEN** 下次触发系统划词翻译时直接读取最新设置生效，无需重复配置

#### Scenario: 划词记录同步回主 App
- **WHEN** 用户在划词浮窗完成一次翻译或收藏生词
- **THEN** 该记录在主 App 的「记录」与「生词本」视图中立即可见

### Requirement: iOS Share Extension 轻量选词卡片与 App Group 共享
iOS 端 SHALL 提供基于原生 SwiftUI 的轻量 Share Extension 源码与构建脚本，通过 App Group 共享数据库路径并直调原生 FFI，不加载 WebView 以严守系统扩展内存上限。

#### Scenario: 选中文本通过共享扩展翻译
- **WHEN** 用户在 iOS 任意应用选中文本并点击「共享」选择 SnapTrans
- **THEN** 扩展卡片直接调用原生 FFI 流式展示译文、支持复制与收藏，并写入 App Group 共享数据库
