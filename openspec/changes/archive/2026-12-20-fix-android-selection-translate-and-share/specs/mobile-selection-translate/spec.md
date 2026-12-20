## ADDED Requirements

### Requirement: Android Release 构建保留 UniFFI 与 JNA 反射符号
Android 资产注入脚本（CI 的 `scripts/inject-android-assets.mjs` 与本地的 `scripts/build-android-ffi.ps1`）SHALL 在注入原生产物时将 `proguard-snaptrans-ffi.pro` 幂等复制至 `gen/android/app/`，确保 Release APK 启用 R8/ProGuard 优化时保留 `com.sun.jna.**`、`uniffi.**`、`Structure`/`Library`/`Callback` 成员、`native` 方法及必要反射元数据。

#### Scenario: Release APK 启用 R8 混淆后划词与分享正常翻译
- **WHEN** 使用默认开启 R8 优化的 Release 配置构建并安装 Android APK，在外部应用通过选词或分享触发「SnapTrans 翻译」
- **THEN** 浮窗成功加载 `libsnaptrans_ffi.so` 并通过 UniFFI/JNA 正常完成流式翻译，不抛出 `UnsatisfiedLinkError`、`NoSuchFieldError` 等反射裁剪异常

#### Scenario: 本地与 CI 注入脚本幂等同步 ProGuard 规则
- **WHEN** 连续多次运行 `scripts/inject-android-assets.mjs` 或 `scripts/build-android-ffi.ps1`
- **THEN** `gen/android/app/proguard-snaptrans-ffi.pro` 始终存在且内容与源规则文件一致，且不重复修改 `build.gradle.kts`

## MODIFIED Requirements

### Requirement: Android 系统选词菜单秒弹翻译
Android 端 SHALL 在同一个零 WebView 的轻量透明底部浮窗入口上同时注册 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND`（`text/plain`），不设置空 `taskAffinity=""` 以就地叠加在原应用之上；入口 SHALL 兼容提取 `EXTRA_PROCESS_TEXT` 与 `EXTRA_TEXT`、在加载共享设置后将目标语言下拉框同步至 `defaultTargetLang`，并在原生核心初始化或翻译过程中捕获 `Throwable` 展示可读中文报错而非静默闪退。

#### Scenario: 选中文字秒弹翻译浮窗
- **WHEN** 用户在浏览器或聊天应用中选中一段文字并在系统菜单点击「SnapTrans 翻译」
- **THEN** 浮窗以透明遮罩方式在当前页面上方弹出，流式展示译文且不出现在系统最近任务列表中

#### Scenario: 通过系统分享菜单触发翻译浮窗
- **WHEN** 用户在不支持 `ACTION_PROCESS_TEXT` 的应用（如微信、电子书阅读器或定制浏览器）中选中文字并点击系统「分享」选择「SnapTrans 翻译」
- **THEN** 系统提取 `EXTRA_TEXT` 并在同一透明底部浮窗中流式展示译文，支持复制、收藏与切换目标语言

#### Scenario: 浮窗同步默认目标语言下拉状态
- **WHEN** 主 App 已将默认目标语言设置为非「简体中文」的值并触发划词或分享翻译
- **THEN** 浮窗顶部目标语言下拉框自动选中该默认语言，且不会因程序设置选中项而重复发起第二次翻译请求

#### Scenario: 浮窗内交互与退出
- **WHEN** 用户在浮窗内切换目标语言、点击复制或点亮生词本星标
- **THEN** 系统立即重新翻译、写入系统剪贴板或同步更新收藏状态；点击外部遮罩或返回键立即关闭浮窗回到原应用

#### Scenario: 未配置访问密钥引导
- **WHEN** 用户尚未在主 App 配置有效的翻译访问密钥即触发划词翻译
- **THEN** 浮窗展示清晰的中文提示并提供「打开 SnapTrans 设置」按钮跳转主 App

#### Scenario: 底层原生加载异常时浮窗展示可读报错
- **WHEN** 原生核心初始化或翻译期间抛出 `Error` 或 `Exception`（如 `UnsatisfiedLinkError`、`NoSuchFieldError`）
- **THEN** 浮窗捕获 `Throwable` 并在卡片内展示可读的中文错误说明与异常摘要，而不是静默闪退或直接掉回桌面
