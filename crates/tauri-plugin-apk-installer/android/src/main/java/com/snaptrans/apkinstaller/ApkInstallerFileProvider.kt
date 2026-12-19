package com.snaptrans.apkinstaller

import androidx.core.content.FileProvider

/** 独立 FileProvider 子类，避免与宿主 Tauri 应用默认 FileProvider 发生 Manifest 合并冲突 */
class ApkInstallerFileProvider : FileProvider()
