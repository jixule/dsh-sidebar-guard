# dsh-sidebar-guard

给 DeepSeek Harness 左侧栏加两道防误删保护：

1. **工作区保险锁**：右键工作区 → 锁定/解锁。锁定后工作区图标右侧显示黄色锁标，删除工作区入口变灰不可点，悬停提示“工作区已上锁，如需删除请先解锁”。
2. **会话彻底删除**：右键对话记录 → 彻底删除。弹出二次确认后，从本机磁盘永久删除该对话的日志目录，并从侧栏列表移除。

A DeepSeek Harness sidebar guardrail: lock workspaces to prevent accidental deletion, and permanently delete a conversation behind a confirmation dialog.

## 界面预览

| 工作区 · 未锁定 | 工作区 · 已锁定 | 对话 · 彻底删除 |
| --- | --- | --- |
| ![工作区未锁定：删除工作区可用](docs/images/workspace-unlocked-menu.png) | ![工作区已锁定：删除工作区变灰](docs/images/workspace-locked-menu.png) | ![对话右键菜单中的彻底删除](docs/images/session-delete-menu.png) |

## 功能

- 工作区锁定状态保存在本机浏览器 `localStorage`，不修改工作区和项目文件。
- 锁定后仅拦截“删除工作区”入口，不影响打开、切换、重命名等工作区操作。
- 会话删除带二次确认，可取消、按 Esc 或点击遮罩关闭。
- 删除正在打开的会话时，优先关闭其 Agent 后再删除；无法立即关闭时自动登记为待删除，下次启动应用时删除。
- 删除接口只接受本机回环、同源请求，且只删除目标对话自己的日志目录，不触碰其他会话。

## 安装

本插件面向 DeepSeek Harness 桌面版（desktop profile）。当前推荐从源码目录安装：

```bash
git clone https://github.com/jixule/dsh-sidebar-guard.git
cd dsh-sidebar-guard
dsh plugin install . --profile desktop
```

也可以在 DeepSeek Harness 的 **插件 → 添加插件** 中选择本目录安装。

> 本插件只安装到桌面版（desktop profile）。npm 包尚未发布，发布后才可使用 `dsh plugin install dsh-sidebar-guard --profile desktop`。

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
3. 点“彻底删除”后：
   - 对话未打开：Host 立即删除日志目录并刷新列表。
   - 对话正在打开：插件先尝试关闭该对话再删除；无法立即关闭时自动登记为待删除，下次启动应用时删除。

删除正在打开的会话时：

- 插件加载后新打开或恢复的会话，会先关闭 Agent，再执行删除。
- 插件加载前已存在于内存中的会话无法安全关闭，会提示“已登记为待删除”；重启应用后自动彻底删除。

限制：

- 删除不可恢复。
- 正在打开且无法立即关闭的对话会登记为待删除，重启应用后自动彻底删除，不会误报为已删除。
- 删除接口只接受本机回环同源请求，并只删除目标对话自己的目录。

## 数据与文件

- 工作区锁状态：浏览器 `localStorage` 键 `dsh.workspace-lock.v1`。
- 待删除会话：`$DSH_HOME/sidebar-guard/pending-deletes.json`（`DSH_HOME` 未设置时为 `~/.dsh`）。
- 删除路由：`POST /api/sidebar-guard/delete`。

## 开发

```
client.js   # 浏览器半：右键菜单、锁标、确认弹窗
index.js    # Host 半：删除路由、AgentHandle 跟踪、待删除队列
cordis.patch.yml
locale/     # 插件显示名与说明
docs/DETAIL.md
```

要求：Node.js >= 22.19.0，DeepSeek Harness 桌面版。

## 常见问题

**为什么有些对话要重启后才删除？**

DSH 会把本次运行打开过的会话 Agent 常驻内存，没有公开接口可以关闭任意已存在 Agent。插件会尽力捕获新打开会话的 AgentHandle 并立即关闭；拿不到 handle 的旧会话只能登记为待删除，等应用重启、会话变冷后删除。

**删除后能恢复吗？**

不能。日志目录会被永久删除，请确认后再操作。

**支持 Web 版吗？**

仅支持桌面版（desktop profile）。

## 更新日志

### 1.0.1

- 删除正在打开的会话时，先尝试通过 `AgentHandle` 关闭 Agent，再删除日志目录。
- 无法立即关闭的会话自动登记为待删除，重启应用后删除。
- 修复 Host 删除路由在重启后可能未注册导致的 HTTP 404。
- 修复会话 ID 校验正则，避免正常 ID 被误判为 400。
- 修复 AgentHandle 跟踪失败时可能残留部分补丁的问题。

### 1.0.0

- 工作区锁定/解锁、黄色锁标与删除保护。
- 会话“彻底删除”右键菜单与二次确认弹窗。

## License

MIT © jixule
