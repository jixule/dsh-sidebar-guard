# dsh-sidebar-guard

给 DeepSeek Harness 左侧栏加两道防误删保护：

1. **工作区保险锁**：右键工作区 → 锁定/解锁。锁定后工作区图标右侧显示黄色锁标，删除工作区入口变灰不可点，悬停提示“工作区已上锁，如需删除请先解锁”。
2. **会话彻底删除**：右键对话记录 → 彻底删除。弹出二次确认后，从本机磁盘永久删除该对话的日志目录，并从侧栏列表移除。

A DeepSeek Harness sidebar guardrail: lock workspaces to prevent accidental deletion, and permanently delete a conversation behind a confirmation dialog.

## 界面预览

| 工作区 · 未锁定 | 工作区 · 已锁定 | 对话 · 彻底删除 |
| --- | --- | --- |
| ![工作区未锁定：删除工作区可用](docs/images/workspace-unlocked-menu.png) | ![工作区已锁定：删除工作区变灰](docs/images/workspace-locked-menu.png) | ![对话右键菜单中的彻底删除](docs/images/session-delete-menu.png) |

## 安装

在 DeepSeek Harness 的 **插件 → 添加插件** 中安装本包（或本地目录）。也可通过插件管理器安装 npm 包：

```bash
dsh plugin install dsh-sidebar-guard --profile desktop
```

> 本插件只安装到桌面版（desktop profile）。

## 使用

### 工作区保险锁

1. 左侧工作区名称上右键 → “锁定工作区”。
2. 工作区图标右侧出现黄色锁标。
3. 锁定后右键菜单“删除工作区”变灰，鼠标悬停显示解锁提示。
4. 右键 → “解锁工作区”恢复。

锁状态保存在本机浏览器 `localStorage`（键 `dsh.workspace-lock.v1`），不修改工作区本身。

### 会话彻底删除

1. 左侧对话记录上右键 → 最下方“彻底删除”。
2. 在确认窗口中核对对话名称。
3. 点“彻底删除”后，Host 删除该对话在本机的日志目录，列表立即刷新。

限制：

- 删除不可恢复。
- 正在打开（使用中）的对话不会被删除，会提示先切换到其他对话。
- 删除接口只接受本机回环同源请求，并只删除目标对话自己的目录。

## 开发

```
client.js   # 浏览器半：右键菜单、锁标、确认弹窗
index.js    # Host 半：/api/sidebar-guard/delete 删除路由
cordis.patch.yml
locale/     # 插件显示名与说明
docs/DETAIL.md
```

## License

MIT © jixule
