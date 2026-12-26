/**
 * 跨平台 Android CI 资产注入脚本（幂等）：
 * 1. 复制 libsnaptrans_ffi.so 至 jniLibs/arm64-v8a
 * 2. 复制 UniFFI Kotlin 绑定、ProcessTextActivity 与 MainActivity（Edge-to-Edge 安全区适配）源码
 * 3. 复制透明浮窗主题样式 styles-snaptrans-popup.xml、多语言字符串资源 strings-snaptrans.xml 与 res/drawable 矢量图标
 * 4. 复制 UniFFI/JNA Release ProGuard 规则 proguard-snaptrans-ffi.pro 至 gen/android/app/
 * 5. 按组件 android:name 逐项幂等合并 AndroidManifest.process-text.snippet.xml（浮窗、双快捷磁贴与悬浮球服务）
 * 6. 幂等声明录音与音频设置权限、可选麦克风硬件特性及悬浮窗/前台服务/通知权限
 * 7. 同步 src-tauri/icons/android 图标资源至 res/ 并清理 Tauri 默认矢量图标
 * 8. 若提供 ANDROID_KEYSTORE_PATH 环境变量，为 build.gradle.kts 写入 release 签名配置
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const genAndroidDir = path.join(repoRoot, 'apps', 'tauri-app', 'src-tauri', 'gen', 'android');
const genAndroidMain = path.join(genAndroidDir, 'app', 'src', 'main');

/** 递归复制目录（覆盖已存在文件） */
function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/** 从片段 XML 中提取顶层组件块（activity / service） */
function extractManifestComponents(snippetRaw) {
  const cleaned = snippetRaw.replace(/<!--[\s\S]*?-->/g, '').trim();
  const blockRegex = /<(activity|service)\b[^>]*>[\s\S]*?<\/\1>/g;
  const blocks = [];
  let match;
  while ((match = blockRegex.exec(cleaned)) !== null) {
    const tag = match[1];
    const xml = match[0].trim();
    const nameMatch = /android:name="([^"]+)"/.exec(xml);
    if (!nameMatch) continue;
    blocks.push({ tag, name: nameMatch[1], xml });
  }
  return blocks;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function indentComponentXml(xml) {
  return xml
    .split('\n')
    .map((line) => (line.trim() ? `        ${line}` : ''))
    .join('\n');
}

function normalizeXmlWhitespace(xml) {
  return xml.replace(/\s+/g, ' ').trim();
}

/** 按各组件 android:name 逐项幂等合并或就地更新 AndroidManifest.process-text.snippet.xml 至 AndroidManifest.xml */
export function mergeManifestSnippet(manifestPath, snippetPath) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const snippetRaw = fs.readFileSync(snippetPath, 'utf8');
  const components = extractManifestComponents(snippetRaw);
  const updatedNames = [];
  const missing = [];

  for (const comp of components) {
    const escapedName = escapeRegExp(comp.name);
    const existingRegex = new RegExp(
      `[ \\t]*<${comp.tag}\\b[^>]*\\bandroid:name="${escapedName}"[^>]*(?:\\/>|>[\\s\\S]*?<\\/${comp.tag}>)`,
    );
    const existingMatch = existingRegex.exec(manifest);
    const formatted = indentComponentXml(comp.xml);
    if (existingMatch) {
      if (normalizeXmlWhitespace(existingMatch[0]) !== normalizeXmlWhitespace(comp.xml)) {
        manifest =
          manifest.slice(0, existingMatch.index) +
          formatted +
          manifest.slice(existingMatch.index + existingMatch[0].length);
        updatedNames.push(comp.name);
      }
    } else {
      missing.push({ ...comp, formatted });
    }
  }

  if (missing.length > 0) {
    const closingTag = '</application>';
    const idx = manifest.lastIndexOf(closingTag);
    if (idx === -1) {
      throw new Error(`未在 ${manifestPath} 中找到 ${closingTag}`);
    }
    const indentedBlock = missing.map((comp) => comp.formatted).join('\n\n');
    manifest = `${manifest.slice(0, idx)}${indentedBlock}\n    ${manifest.slice(idx)}`;
  }

  if (updatedNames.length === 0 && missing.length === 0) {
    console.log('[SnapTrans] AndroidManifest.xml 全部原生组件均已是最新，跳过合并');
    return;
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  if (updatedNames.length > 0) {
    console.log(
      `[SnapTrans] 已就地更新 AndroidManifest.xml 组件：${updatedNames.join(', ')}`,
    );
  }
  if (missing.length > 0) {
    console.log(
      `[SnapTrans] 已向 AndroidManifest.xml 新增组件：${missing.map((c) => c.name).join(', ')}`,
    );
  }
}

/** 幂等为 AndroidManifest.xml 注入音频采集双权限及可选麦克风特性声明 */
export function ensureAudioPermissions(manifestPath) {
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  const entries = [
    {
      marker: 'android.permission.RECORD_AUDIO',
      xml: '    <uses-permission android:name="android.permission.RECORD_AUDIO" />',
    },
    {
      marker: 'android.permission.MODIFY_AUDIO_SETTINGS',
      xml: '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    },
    {
      marker: 'android.hardware.microphone',
      xml: '    <uses-feature android:name="android.hardware.microphone" android:required="false" />',
    },
  ];

  const missing = entries.filter((entry) => !manifest.includes(entry.marker));
  if (missing.length === 0) {
    console.log('[SnapTrans] AndroidManifest.xml 已包含音频权限与麦克风特性声明，跳过注入');
    return;
  }

  const appTagMatch = /[ \t]*<application\b/.exec(manifest);
  if (!appTagMatch) {
    throw new Error(`未在 ${manifestPath} 中找到 <application 标签`);
  }

  const insertBlock = `${missing.map((entry) => entry.xml).join('\n')}\n\n`;
  const updated =
    manifest.slice(0, appTagMatch.index) + insertBlock + manifest.slice(appTagMatch.index);
  fs.writeFileSync(manifestPath, updated, 'utf8');
  console.log(
    `[SnapTrans] 已向 AndroidManifest.xml 注入：${missing.map((e) => e.marker).join(', ')}`,
  );
}

/** 幂等为 AndroidManifest.xml 注入悬浮窗、specialUse 前台服务与通知权限声明 */
export function ensureOverlayAndBubblePermissions(manifestPath) {
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  const entries = [
    {
      marker: 'android.permission.SYSTEM_ALERT_WINDOW',
      xml: '    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />',
    },
    {
      marker: 'android.permission.FOREGROUND_SERVICE"',
      xml: '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    },
    {
      marker: 'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
      xml: '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />',
    },
    {
      marker: 'android.permission.POST_NOTIFICATIONS',
      xml: '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    },
  ];

  const missing = entries.filter((entry) => !manifest.includes(entry.marker));
  if (missing.length === 0) {
    console.log('[SnapTrans] AndroidManifest.xml 已包含悬浮球与前台服务权限声明，跳过注入');
    return;
  }

  const appTagMatch = /[ \t]*<application\b/.exec(manifest);
  if (!appTagMatch) {
    throw new Error(`未在 ${manifestPath} 中找到 <application 标签`);
  }

  const insertBlock = `${missing.map((entry) => entry.xml).join('\n')}\n\n`;
  const updated =
    manifest.slice(0, appTagMatch.index) + insertBlock + manifest.slice(appTagMatch.index);
  fs.writeFileSync(manifestPath, updated, 'utf8');
  console.log(
    `[SnapTrans] 已向 AndroidManifest.xml 注入：${missing.map((e) => e.marker.replace(/"$/, '')).join(', ')}`,
  );
}

/** 幂等为 AndroidManifest.xml 注入 Android 11+ 系统 TTS 引擎包可见性 <queries> 声明 */
export function ensureTtsServiceQuery(manifestPath) {
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  if (manifest.includes('android.intent.action.TTS_SERVICE')) {
    console.log('[SnapTrans] AndroidManifest.xml 已包含 TTS_SERVICE <queries> 声明，跳过注入');
    return;
  }

  const intentXml = `        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>`;
  let updated;
  const queriesCloseIdx = manifest.lastIndexOf('</queries>');
  if (queriesCloseIdx !== -1) {
    updated = `${manifest.slice(0, queriesCloseIdx)}${intentXml}\n    ${manifest.slice(queriesCloseIdx)}`;
  } else {
    const appTagMatch = /[ \t]*<application\b/.exec(manifest);
    if (!appTagMatch) {
      throw new Error(`未在 ${manifestPath} 中找到 <application 标签`);
    }
    const queriesBlock = `    <queries>\n${intentXml}\n    </queries>\n\n`;
    updated =
      manifest.slice(0, appTagMatch.index) + queriesBlock + manifest.slice(appTagMatch.index);
  }

  fs.writeFileSync(manifestPath, updated, 'utf8');
  console.log('[SnapTrans] 已向 AndroidManifest.xml 注入 TTS_SERVICE <queries> 声明');
}

/** 幂等为 build.gradle.kts 注入 UniFFI Kotlin 运行时所需的 JNA 依赖 */
function ensureJnaDependency(gradlePath) {
  let content = fs.readFileSync(gradlePath, 'utf8');
  if (content.includes('net.java.dev.jna:jna')) {
    console.log('[SnapTrans] build.gradle.kts 已包含 JNA 依赖，跳过注入');
    return;
  }

  const depsRegex = /(^[ \t]*dependencies\s*\{)/m;
  if (!depsRegex.test(content)) {
    throw new Error(`未在 ${gradlePath} 中找到 dependencies 区块`);
  }
  content = content.replace(
    depsRegex,
    '$1\n    implementation("net.java.dev.jna:jna:5.15.0@aar")',
  );
  fs.writeFileSync(gradlePath, content, 'utf8');
  console.log('[SnapTrans] 已为 build.gradle.kts 注入 JNA 依赖');
}

/** 幂等同步 Android 应用图标资源，并清理 tauri android init 遗留的默认矢量图标 */
export function syncAndroidIcons(iconsAndroidDir, genAndroidResDir) {
  if (!fs.existsSync(iconsAndroidDir)) {
    throw new Error(`未找到 Android 图标源目录：${iconsAndroidDir}`);
  }

  copyDirRecursive(iconsAndroidDir, genAndroidResDir);

  // 删除 Tauri 默认模板生成的矢量图标，避免与 mipmap 位图及 color 背景冲突
  const legacyVectors = [
    path.join(genAndroidResDir, 'drawable', 'ic_launcher_background.xml'),
    path.join(genAndroidResDir, 'drawable-v24', 'ic_launcher_foreground.xml'),
  ];
  for (const filePath of legacyVectors) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  console.log('[SnapTrans] 已同步 Android 应用图标资源至 res/');
}

/** 幂等为 build.gradle.kts 配置 release 签名（仅在 CI 提供 keystore 路径时生效） */
function configureReleaseSigning(gradlePath) {
  const keystorePath = process.env.ANDROID_KEYSTORE_PATH;
  if (!keystorePath) {
    console.log('[SnapTrans] 未设置 ANDROID_KEYSTORE_PATH，跳过 release 签名注入');
    return;
  }

  const storePassword = process.env.ANDROID_KEYSTORE_PASSWORD ?? '';
  const keyAlias = process.env.ANDROID_KEY_ALIAS ?? '';
  const keyPassword = process.env.ANDROID_KEY_PASSWORD ?? '';
  if (!storePassword || !keyAlias || !keyPassword) {
    throw new Error('缺少 ANDROID_KEYSTORE_PASSWORD / ANDROID_KEY_ALIAS / ANDROID_KEY_PASSWORD');
  }

  let content = fs.readFileSync(gradlePath, 'utf8');
  if (content.includes('signingConfigs.getByName("release")')) {
    console.log('[SnapTrans] build.gradle.kts 已包含 release 签名配置，跳过注入');
    return;
  }

  const normalizedKeystorePath = keystorePath.replace(/\\/g, '/');
  const signingBlock = `
    signingConfigs {
        create("release") {
            storeFile = file("${normalizedKeystorePath}")
            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("ANDROID_KEY_ALIAS")
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
        }
    }
`;

  // 将 signingConfigs 插入 buildTypes { 之前（兼容任意缩进）
  const buildTypesRegex = /(^[ \t]*buildTypes\s*\{)/m;
  if (!buildTypesRegex.test(content)) {
    throw new Error(`未在 ${gradlePath} 中找到 buildTypes 区块`);
  }
  content = content.replace(buildTypesRegex, `${signingBlock}\n$1`);

  // 为 release buildType 绑定 signingConfig
  const releaseBlockRegex = /(getByName\("release"\)\s*\{|release\s*\{)/;
  if (!releaseBlockRegex.test(content)) {
    throw new Error(`未在 ${gradlePath} 中找到 release buildType`);
  }
  content = content.replace(
    releaseBlockRegex,
    '$1\n            signingConfig = signingConfigs.getByName("release")',
  );

  fs.writeFileSync(gradlePath, content, 'utf8');
  console.log('[SnapTrans] 已为 build.gradle.kts 注入 release 签名配置');
}

function main() {
  if (!fs.existsSync(genAndroidMain)) {
    throw new Error(`未检测到 ${genAndroidMain}，请先运行 tauri android init`);
  }

  const soPath = path.join(
    repoRoot,
    'target',
    'aarch64-linux-android',
    'release',
    'libsnaptrans_ffi.so',
  );
  const kotlinOut = path.join(repoRoot, 'target', 'uniffi-bindings', 'kotlin');
  const mobileAndroidDir = path.join(repoRoot, 'apps', 'tauri-app', 'mobile', 'android');
  const javaSrcDir = path.join(mobileAndroidDir, 'src', 'main', 'java');
  const stylesSrcPath = path.join(mobileAndroidDir, 'src', 'main', 'res', 'values', 'styles.xml');
  const stringsEnSrcPath = path.join(mobileAndroidDir, 'src', 'main', 'res', 'values', 'strings.xml');
  const stringsZhSrcPath = path.join(mobileAndroidDir, 'src', 'main', 'res', 'values-zh', 'strings.xml');
  const drawableSrcDir = path.join(mobileAndroidDir, 'src', 'main', 'res', 'drawable');
  const proguardSrcPath = path.join(mobileAndroidDir, 'proguard-snaptrans-ffi.pro');
  const manifestSnippetPath = path.join(mobileAndroidDir, 'AndroidManifest.process-text.snippet.xml');
  const genAndroidAppDir = path.join(genAndroidDir, 'app');

  if (!fs.existsSync(soPath)) {
    throw new Error(`未找到构建产物：${soPath}`);
  }

  const jniDir = path.join(genAndroidMain, 'jniLibs', 'arm64-v8a');
  const javaDir = path.join(genAndroidMain, 'java');
  const resDir = path.join(genAndroidMain, 'res', 'values');
  const resZhDir = path.join(genAndroidMain, 'res', 'values-zh');
  const genAndroidResDir = path.join(genAndroidMain, 'res');
  const iconsAndroidDir = path.join(repoRoot, 'apps', 'tauri-app', 'src-tauri', 'icons', 'android');

  fs.mkdirSync(jniDir, { recursive: true });
  fs.mkdirSync(javaDir, { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });
  fs.mkdirSync(resZhDir, { recursive: true });

  fs.copyFileSync(soPath, path.join(jniDir, 'libsnaptrans_ffi.so'));
  if (fs.existsSync(kotlinOut)) {
    copyDirRecursive(kotlinOut, javaDir);
  }
  if (fs.existsSync(javaSrcDir)) {
    copyDirRecursive(javaSrcDir, javaDir);
  }
  if (fs.existsSync(stylesSrcPath)) {
    fs.copyFileSync(stylesSrcPath, path.join(resDir, 'styles-snaptrans-popup.xml'));
  }
  if (fs.existsSync(stringsEnSrcPath)) {
    fs.copyFileSync(stringsEnSrcPath, path.join(resDir, 'strings-snaptrans.xml'));
  }
  if (fs.existsSync(stringsZhSrcPath)) {
    fs.copyFileSync(stringsZhSrcPath, path.join(resZhDir, 'strings-snaptrans.xml'));
  }
  syncAndroidIcons(iconsAndroidDir, genAndroidResDir);
  if (fs.existsSync(drawableSrcDir)) {
    copyDirRecursive(drawableSrcDir, path.join(genAndroidResDir, 'drawable'));
    console.log('[SnapTrans] 已同步磁贴与悬浮球矢量图标至 res/drawable/');
  }
  if (fs.existsSync(proguardSrcPath)) {
    fs.copyFileSync(proguardSrcPath, path.join(genAndroidAppDir, 'proguard-snaptrans-ffi.pro'));
    console.log('[SnapTrans] 已同步 proguard-snaptrans-ffi.pro');
  }

  const manifestPath = path.join(genAndroidMain, 'AndroidManifest.xml');
  mergeManifestSnippet(manifestPath, manifestSnippetPath);
  ensureAudioPermissions(manifestPath);
  ensureOverlayAndBubblePermissions(manifestPath);
  ensureTtsServiceQuery(manifestPath);

  const gradlePath = path.join(genAndroidDir, 'app', 'build.gradle.kts');
  ensureJnaDependency(gradlePath);
  configureReleaseSigning(gradlePath);

  console.log('[SnapTrans] Android 资产注入完成');
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main();
}
