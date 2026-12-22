# 追问挂板

在 Codex 当前会话右侧栏挂起重要追问、回答快照和备注。后面的回答再多，也不会把已经挂起的讨论顶走。

![追问挂板图标](plugins/followup-pinboard/assets/icon.svg)

本项目是独立开源项目，与 OpenAI 没有隶属、合作或背书关系。

## 能做什么

- 把整段或选中的问答保存为独立卡片。
- 为每张卡片添加自己的备注，说明它对应什么话题。
- 卡片保存当时的原文快照，不随后续聊天变化。
- 卡片按 Codex 会话隔离，当前挂板不会混入其他会话。
- 支持搜索、编辑、复制、删除，数据只写入本机 SQLite。
- 挂板不会自动进入后续对话上下文，也不会把卡片当作新指令。

## 使用方式

### 通过 Codex 挂起

1. 在聊天中选中回答或提到明确的一段讨论。
2. 对 Codex 说：`使用 $followup-pinboard 把这段挂起，并备注：重点是比较维护成本。`
3. Codex 会把选中的原文片段和备注保存到当前会话。
4. 在右侧栏打开“追问挂板”查看、搜索或修改备注。

### 在挂板中手动新建

1. 打开当前会话右侧的“追问挂板”。
2. 点击“新建”。
3. 粘贴原追问、回答片段和备注后保存。

## Windows 安装

当前首版支持 Codex/ChatGPT Windows 桌面版和本机保存的会话。

```powershell
git clone https://github.com/xiaobaiguanjia/followup-pinboard.git
Set-Location .\followup-pinboard
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

安装后完全退出并重新打开 Codex/ChatGPT。打开一个已保存的本地会话，在右上角的 `Show tabs` / 更多工具中找到并固定“追问挂板”。

也可以把 GitHub 仓库直接添加为 Codex 插件来源：

```powershell
codex plugin marketplace add https://github.com/xiaobaiguanjia/followup-pinboard
codex plugin add followup-pinboard --marketplace followup-pinboard-local
```

## 数据与隐私

Windows 数据文件：

```text
%LOCALAPPDATA%\FollowupPinboard\pins.sqlite3
```

插件不包含遥测，不联网，不会上传卡片内容。它会拒绝把其他会话的卡片返回到当前会话；更新、删除和搜索也都在当前会话范围内执行。

不要把密码、访问令牌或其他敏感凭据保存到挂板。

## 开发

需要 Node.js 24 或更高版本。

```powershell
npm ci
npm run check
```

构建会把 MCP 服务端和右侧栏界面写入 `plugins/followup-pinboard/`。`server.cjs` 与 `panel.html` 是插件运行所需的发布文件，因此保留在仓库中。

主要结构：

```text
plugins/followup-pinboard/
  plugin.json
  mcp.json
  server.cjs
  panel.html
  run.ps1
  skills/followup-pinboard/
src/
  server.mjs
  store.mjs
  scope.mjs
  panel.mjs
  panel.css
  panel.html
tests/
```

## 卸载

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1
```

卸载插件不会删除本地卡片数据库。如需彻底删除数据，请在确认不再需要后手动备份或删除 `%LOCALAPPDATA%\FollowupPinboard`。

## 许可证

[MIT](LICENSE)
