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
3. 点“彻底删除”后：对话未打开时，Host 立即删除日志目录并刷新列表；对话正在打开时，插件会先尝试关闭该对话再删除，无法立即关闭则自动登记为待删除，下次启动应用时删除。

限制：

- 删除不可恢复。
- 正在打开且无法立即关闭的对话会登记为待删除，重启应用后自动彻底删除，不会误报为已删除。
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
