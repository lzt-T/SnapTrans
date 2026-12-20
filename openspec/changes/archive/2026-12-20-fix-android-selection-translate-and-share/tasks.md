# Tasks

## 1. ProGuard / R8 保护规则与注入脚本

- [x] 1.1 新增 `apps/tauri-app/mobile/android/proguard-snaptrans-ffi.pro`，包含 `com.sun.jna.**`、`uniffi.**`、`Structure`/`Library`/`Callback` 成员、`@com.sun.jna.*`、`native <methods>` 及 `*Annotation*,Signature,InnerClasses,EnclosingMethod` 保留规则，并确认文件内容完整无语法拼写错误
- [x] 1.2 更新 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1`，在资产注入阶段将 `proguard-snaptrans-ffi.pro` 幂等复制至 `apps/tauri-app/src-tauri/gen/android/app/proguard-snaptrans-ffi.pro`，并通过 `node --check scripts/inject-android-assets.mjs` 与 PowerShell 语法解析验证无误

## 2. Android Manifest 与双入口浮窗改造

- [x] 2.1 更新 `apps/tauri-app/mobile/android/AndroidManifest.process-text.snippet.xml`，移除 `android:taskAffinity=""`，并新增 `android.intent.action.SEND`（`CATEGORY_DEFAULT`、`text/plain`）`<intent-filter>`，确认 XML 结构合法且保留 `exported`、`excludeFromRecents`、`noHistory` 与透明主题属性
- [x] 2.2 更新 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt`：新增 `extractIncomingText(intent)` 兼容提取 `EXTRA_PROCESS_TEXT` 与 `EXTRA_TEXT`；在 `onCreate` 关键路径、`initAndTranslate()` 与 `startStreamingTranslation()` 改用 `Throwable` 兜底展示可读中文报错与异常摘要；加载共享设置后通过防重入标记同步顶部语言 `Spinner` 至 `settings.defaultTargetLang`

## 3. 验证与检查

- [x] 3.1 运行 `node --check scripts/inject-android-assets.mjs`、PowerShell 脚本解析校验及 `cargo test -p snaptrans-ffi`，确认脚本语法无误且 Rust FFI 共享数据库与错误回调回归测试全部通过
- [ ] 3.2 验证 Release APK 流水线注入与真机表现：确认 CI 构建产物包含 `gen/android/app/proguard-snaptrans-ffi.pro` 与 `ACTION_SEND` Manifest 合并结果；安装新版 Release APK 后在 Chrome（划词 `ACTION_PROCESS_TEXT`）与支持分享的应用（`ACTION_SEND`）验证浮窗就地弹出无黑框闪退、流式译文正常展示、默认目标语言下拉框同步正确

## Workflow follow-up

- 待真机验证通过后，按项目规范归档该变更并同步至 `openspec/specs/mobile-selection-translate/spec.md`。
