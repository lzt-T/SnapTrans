# Spec Delta

## MODIFIED Requirements

### Requirement: 系统托盘常驻与菜单操作
桌面端应用 SHALL 在启动后注册系统托盘图标，并提供包含「打开主窗口」「截图翻译」「检查更新」「退出」语义的 4 个菜单项；全部菜单项文案与动态新版本提示 SHALL 按当前有效界面语言展示（如中文为「打开主窗口 / 截图翻译 / 检查更新 / 退出」及「发现新版本 vX.Y.Z」，英文为「Open Main Window / Screenshot Translate / Check for Updates / Quit」及「New Version vX.Y.Z Available」）。当用户在设置中保存新的界面语言时，系统 SHALL 即时刷新全部托盘菜单项文案。

#### Scenario: 从托盘打开主窗口
- **WHEN** 主窗口当前未打开且用户点击托盘菜单「打开主窗口」（英文为 `Open Main Window`）或双击托盘图标
- **THEN** 系统创建并聚焦主窗口

#### Scenario: 从托盘触发截图翻译
- **WHEN** 用户点击托盘菜单「截图翻译」（英文为 `Screenshot Translate`）
- **THEN** 系统立即开始捕获鼠标所在显示器并进入框选流程

#### Scenario: 从托盘触发检查更新或查看新版本
- **WHEN** 用户点击托盘菜单「检查更新」或新版本提示项（英文为 `Check for Updates` 或 `New Version vX.Y.Z Available`）
- **THEN** 系统打开并聚焦主窗口，若已有可用新版本则展示更新详情弹窗，否则立即发起一次手动检查更新

#### Scenario: 后台检测到新版本更新托盘文案
- **WHEN** 后台更新检查发现高于当前版本且未被忽略的新版本 `vX.Y.Z`
- **THEN** 托盘菜单中的更新项文案按当前有效界面语言自动更新为「发现新版本 vX.Y.Z」或 `New Version vX.Y.Z Available`

#### Scenario: 保存新界面语言后即时刷新托盘菜单
- **WHEN** 用户在设置弹窗中切换界面语言并点击保存
- **THEN** 系统无需重启应用即刻将全部托盘菜单项（含当前可用新版本动态项）刷新为新语言

#### Scenario: 从托盘显式退出
- **WHEN** 用户点击托盘菜单「退出」（英文为 `Quit`）
- **THEN** 系统注销全局快捷键并彻底退出应用进程

#### Scenario: 更新安装允许正常退出
- **WHEN** 用户确认桌面端更新且安装流程准备启动安装器
- **THEN** 系统停止活跃语音会话、注销全局快捷键并解除低内存驻留的退出拦截，允许进程正常退出完成安装与重启
