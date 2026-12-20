# Design

## Context

动机与问题背景见 [proposal.md](proposal.md)（Why 章节），规范行为见 [specs/mobile-selection-translate/spec.md](specs/mobile-selection-translate/spec.md)。

当前项目约束与已核实的事实：

- 本机 `@tauri-apps/cli` 生成的 Android Release `build.gradle.kts` 模板默认启用 R8 优化：
  ```kotlin
  getByName("release") {
      optimization {
          enable = true
      }
      proguardFiles(
          *fileTree(".") {
              include("**/*.pro")
              exclude("build/**")
          }.files.toTypedArray()
      )
  }
  ```
- 录屏真机环境为 HarmonyOS NEXT，Chrome 运行在「出境易」容器，SnapTrans 运行在「卓易通」容器；点击「SNAPTRANS 翻译」后出现短促黑框并掉回桌面，原应用被切走。
- `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 目前仅负责同步 `.so`、UniFFI Kotlin 绑定、`ProcessTextActivity.kt`、透明主题 `styles.xml`、Manifest 片段和 JNA 依赖，未同步任何 `.pro` 规则文件。
- `ProcessTextActivity.kt` 的 `initAndTranslate()` 仅 `catch (e: Exception)`，且未在加载 `settings.defaultTargetLang` 后更新 `Spinner` 选中位置。

## Goals / Non-Goals

**Goals:**

- 通过独立的 ProGuard/R8 规则文件保护 JNA 与 UniFFI 运行时反射结构，零侵入适配 Tauri Release 构建模板。
- 在同一个零 WebView 透明浮窗 `Activity` 中同时支持 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND`（`text/plain`）。
- 消除 `taskAffinity=""` 引起的跨 Task 切换黑窗，并在底层加载或调用异常时展示可读中文报错。
- 同步 `Spinner` 选中态至主 App 配置的 `defaultTargetLang`，避免 UI 与实际翻译目标语言不一致或触发重复请求。

**Non-Goals:**

- 不引入无障碍服务（AccessibilityService）、悬浮球或 Android 截屏翻译（MediaProjection）。
- 不修改 Rust `snaptrans-ffi` 接口签名、共享 SQLite schema 或桌面端/iOS 端代码。
- 不关闭 Android Release 的全局 R8 优化（保留包体与性能收益）。

## Decisions

### 1. 独立 `proguard-snaptrans-ffi.pro` 文件，由 Tauri 自动发现

- **方案**：在 `apps/tauri-app/mobile/android/proguard-snaptrans-ffi.pro` 编写 JNA 与 UniFFI 保留规则，并由 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 幂等复制到 `apps/tauri-app/src-tauri/gen/android/app/proguard-snaptrans-ffi.pro`。
- **规则内容**：
  - 保留 `com.sun.jna.**` 类与成员，并抑制其无害警告（`-dontwarn com.sun.jna.**`）。
  - 保留所有继承 `com.sun.jna.Structure`、实现 `com.sun.jna.Library` / `com.sun.jna.Callback` 的成员。
  - 保留 `@com.sun.jna.*` 注解字段/方法及 `native <methods>`。
  - 保留 `uniffi.**` 包下的全部类与成员。
  - 保留 `*Annotation*,Signature,InnerClasses,EnclosingMethod` 属性以支撑反射与泛型签名解析。
- **理由**：Tauri 模板已经通过 `fileTree(".") { include("**/*.pro") }` 自动加载 `gen/android/app/` 下的所有 `.pro` 文件，不需要正则改写 `build.gradle.kts` 的 `proguardFiles(...)` 区块，维护成本最低、幂等性最好。
- **备选方案**：在 `build.gradle.kts` 中把 `optimization { enable = false }` 关掉。未采纳，因为会增大 APK 体积并掩盖真正的反射规则缺失。

### 2. 单个 `ProcessTextActivity` 复用 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND`

- **方案**：在 `AndroidManifest.process-text.snippet.xml` 中为 `.ProcessTextActivity` 增加第二个 `<intent-filter>`（`android.intent.action.SEND` + `DEFAULT` + `text/plain`）；在 Kotlin 侧通过小型辅助函数 `extractIncomingText(intent)` 按 `intent?.action` 分发：
  - `Intent.ACTION_PROCESS_TEXT` -> `EXTRA_PROCESS_TEXT`
  - `Intent.ACTION_SEND` -> `EXTRA_TEXT`
  - 其他未知 action -> 安全回退检查 `EXTRA_PROCESS_TEXT` 后 `EXTRA_TEXT`
- **理由**：复用同一套零 WebView 原生透明浮窗、设置读取、流式回调、复制与生词本收藏逻辑，避免重复维护两套 Activity 与布局。
- **备选方案**：拆分独立的 `ShareTranslateActivity`。未采纳，当前两入口 UI 与业务完全一致，拆开只增加 Manifest 与重复代码。

### 3. 移除 `android:taskAffinity=""`

- **方案**：从 `AndroidManifest.process-text.snippet.xml` 中移除 `android:taskAffinity=""`，保留 `android:exported="true"`、`android:excludeFromRecents="true"`、`android:noHistory="true"`、`android:windowSoftInputMode="adjustResize"` 与 `@style/Theme.SnapTrans.FloatingPopup`。
- **理由**：默认 `standard` 启动模式在未指定空 `taskAffinity` 时会直接压在调用方 Task 上方，不会拉起 SnapTrans 主 App 界面，也能避免 HarmonyOS NEXT 兼容容器及部分定制 ROM 在空 `taskAffinity` 下强制切走原应用出现黑框。

### 4. `Throwable` 兜底与可诊断错误输出

- **方案**：
  - 将 `initAndTranslate()`、`startStreamingTranslation()` 中的 `catch (e: Exception)` 替换为 `catch (t: Throwable)`（涵盖 `UnsatisfiedLinkError`、`NoSuchFieldError`、`ExceptionInInitializerError` 等 `java.lang.Error`）。
  - 在 `onCreate()` 构建视图后若提取/启动流程发生异常，兜底通过卡片 `resultView` 展示 `${t::class.java.simpleName}: ${t.message ?: "未知错误"}`；若尚未构建视图则弹出短 `Toast` 后 `finish()`。
  - 在 `startStreamingTranslation()` 中保留 `onError` 回调展示，避免重复覆盖更具体的服务端错误文案。
- **理由**：`java.lang.Error` 是 JNA/UniFFI 动态链接或 R8 裁剪失败的典型异常层级，只捕获 `Exception` 会导致静默闪退。

### 5. `Spinner` 默认目标语言同步防重入

- **方案**：将语言 `Spinner` 保存为成员引用 `languageSpinner`；在 `initAndTranslate()` 读取到 `settings.defaultTargetLang` 后，于主线程查表 `languageOptions.indexOfFirst { it.first == targetLangCode }`，若命中且与当前选中索引不同，则通过 `isSyncingSpinner` 标记包裹 `languageSpinner.setSelection(index, false)`，在 `onItemSelected` 中识别并跳过该次程序化回调。
- **理由**：避免用户将默认语言设为英语/日语等后，下拉框仍误显「简体中文」，同时杜绝 `setSelection` 触发二次并发翻译请求。

### 6. 双脚本同步与幂等性

- **方案**：在 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 中同步加入复制 `proguard-snaptrans-ffi.pro` 到 `gen/android/app/` 的逻辑；`inject-android-assets.mjs` 的 `mergeManifestSnippet` 继续基于 `android:name=".ProcessTextActivity"` 判断是否已合并，保证新初始化工程与重复运行均幂等。
- **注意**：若开发者此前本地已跑过旧版 `gen/android`，需重新执行 `tauri android init` 或手动替换 Manifest 片段；CI 每次从全新 `tauri android init --ci` 构建，不受旧片段影响。

## Risks / Trade-offs

- **风险 1**：极少数第三方应用在发起 `ACTION_SEND` 时会附加 `FLAG_ACTIVITY_NEW_TASK`，若此时 SnapTrans 主 App 正在后台，系统可能将其挂入主 App 所属 Task。
  - **缓解**：保留 `android:noHistory="true"` 与 `android:excludeFromRecents="true"`，关闭浮窗后立即出栈销毁；该偶发影响明显小于空 `taskAffinity=""` 在 HarmonyOS 容器中必现的黑框切栈问题。
- **风险 2**：本机未安装 Android SDK/NDK，无法在本地直接编出 Release APK 验证最终 R8 产物。
  - **缓解**：先在本地完成 Node/PowerShell 注入脚本语法检查与 Rust `snaptrans-ffi` 单元测试，合并后通过 CI 构建 Release APK 并在 HarmonyOS NEXT 容器真机上验收选词与分享两套入口。
- **风险 3**：`uniffi.**` 全包保留会略微减少 R8 对该包的裁剪幅度。
  - **缓解**：`uniffi.snaptrans_ffi` 体积很小（仅数个客户端/回调类），对 APK 体积影响可忽略，却能彻底规避版本升级后新增反射类漏保。
