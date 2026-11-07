# 中枢

源码：`src/hub/hub.js`（绑定、路由、动作）、`src/hub/commands.js`（`/ht` 指令的执行）、`src/core/commands.js`（纯函数：指令解析、`/pd`、停止意图、回传路径、会话查找、`idleEdge`）、`src/core/store.js`（持久状态）。

## 职责

中枢上接渠道、下接 Agent，渠道和 Agent 彼此不直接打交道，它负责：

- **管理绑定**：一个绑定把渠道里的一个位置和某个 Agent 的一个会话连起来。
- **路由**：渠道收到的消息转给对应的会话；Agent 产生的事件转给对应绑定的渠道视图。
- **两边共享的记账**：
  - 会话 ID 回写；
  - 标题跟随；
  - 自己注入的文字不当成 Agent 端发言再显示一遍；
  - 记住上一条指令；
  - 遗留卡收尾；
  - 已归档或已删除会话的巡检。

## 绑定

```
{ id, channel, agent, sessionId, cwd, title, createdAt, address }
```

- `id` 由渠道决定，飞书话题模式是 `feishu:<threadId>`，共享模式是 `feishu:m:<anchorMessageId>`。
- `sessionId` 可以是 `null`：命令行类 Agent 新建会话时，要等第一轮跑完，适配器发出 `session_id` 事件，中枢才把 ID 写进来。
- `bind()` 按「渠道 + Agent + 会话」幂等，同一个会话在同一个渠道里只会有一个绑定。

## 入站流程（`Hub.inbound`）

```
去重（seen，最近 500 条）
→ 是 /ht 指令        → commands.js 执行
→ 渠道能定位到绑定    → 暂停？停止意图？否则 send（默认插话，/pd 或媒体排队）
→ 未绑定话题，或共享模式下没有当前会话 → 用这条消息作为首条输入新建会话
→ 主时间线的普通消息  → 回帮助卡
```

- **定位绑定**由渠道自己做（`channel.resolveBinding`）：
  - 话题模式看 thread_id；
  - 共享模式先看引用的是哪条消息，再看当前会话。
- **停止意图**只在这个绑定正在运行时才生效，判断见 `isStopIntent`：只认几个准确的词，或 12 个字以内的短语，所以长句不会误触发。
- **暂停**期间消息不送进会话，60 秒内最多提醒一次。

## 出站事件（`#onAgentEvent`）

- `session_id`：写进绑定。
- `title`：只有当前标题还是占位名（`新会话`、`会话 xxxxxxxx`）时才跟着改，用户手动改过的不动。
- `user_text`：如果和最近注入的某条文字一样（10 分钟内，最多记 80 条），说明这是自己发进去的消息回显，丢掉。
- 其余事件原样交给渠道视图。

## 指令

| 指令 | 种类 | 说明 |
| --- | --- | --- |
| `/ht`、`/ht〈标题〉`、`/ht@<agent>〈标题〉` | `new` | 新建会话，开一个位置。`@agent` 可以用别名，见 `agents/index.js` 的 `ALIASES`。括号里的内容像会话 ID（`looksLikeSessionRef`：十六进制、含数字、至少 6 位）且该 Agent 确有这个会话时，按 `attach` 处理（旧版提示教过用户这样接回） |
| `/ht <ID前缀/最近>`、`/ht@<agent> <…>` | `attach` | 接入已有会话。可以按完整 ID、前缀、8 位短号、唯一的标题片段或「最近」查找。**不加括号**，面向用户的提示统一用 `reattachCommand` 生成（`/ht@claude 1a2b3c4d`） |
| `/ht-list[@agent]` | `list` | 列出某个 Agent 的会话 |
| `/ht-agents` | `agents` | 各 Agent 是否可用 |
| `/ht-cn〈名〉`、`/ht-cn〈ID〉〈名〉` | `rename` | 改名 |
| `/ht-close[〈ID〉]` | `close` | 下线 |
| `/ht-use〈ID〉` | `use` | 共享模式下切换当前会话 |
| `/ht-help` | `help` | 帮助 |

括号可以用 `〈〉`、`《》`、`<>`、`＜＞` 中的任意一种。开头的全角 `／` 也认。

## 下线与巡检

`hub.unbind(id, {reason})` 是所有下线的唯一出口：停掉镜像和视图、调用适配器的 `release(link)`（命令行类 Agent 丢弃排队的消息，正在跑的一轮跑完为止）、冻结还开着的卡片、把绑定写进 `state.offline`（时间 + 原因）、删除绑定、在渠道里留一条说明（带手动接回的指令）。手动（控制台、`/ht-close`）、会话被删、会话归档、闲置自动下线都走它。详见 [决策 0006](../decisions/0006-offline-lifecycle.md)。

`hub.restore(offlineId)` 把一条下线记录接回：用 `getSession` 确认会话还在且没归档，再走 `bind()` 在原渠道开一个新位置（旧话题保持原样），并清掉这条记录。会话还没有 ID、已不存在、已归档、Agent 或渠道未启用时拒绝并说明原因。控制台「已下线」的「接回」按钮调用它。

两个巡检：

| 巡检 | 频率 | 条件 | 原因文字 |
| --- | --- | --- | --- |
| `sweep()` | 启动时 + 每 24 小时（`SESSION_SWEEP_MS`） | 只看 `capabilities.sweep` 为真的 Agent（目前只有 PenguinHarness）；会话被删除或归档 | 会话已被删除 / 会话已归档 |
| `sweepIdle()` | 启动时 + 每小时（`IDLE_SWEEP_MS`） | `cfg.autoOfflineDays > 0`，且距最后活动超过该天数，且当前没有在运行 | N 天无活动 |

最后活动 = 绑定的 `lastActiveAt`（渠道入站、Agent 的 `run_start`/`user_text`/`message` 事件会更新，一分钟内最多写一次），没有就用 `createdAt`。引擎启动时给还没有该字段的旧绑定补上当前时间，避免升级后一次性全部下线。

## 状态（`state.json`）

| 字段 | 内容 |
| --- | --- |
| `bindings` | 绑定 |
| `active` | 共享模式下每个对话的当前会话，键为 `<channel>:<chatKey>` |
| `seen` | 最近 500 条入站消息 ID |
| `sentTexts` | 最近注入的文字（用来过滤回显） |
| `openCards` | 还没收尾的流式卡片（用来在重启后收尾） |
| `offline` | 下线记录：绑定去掉 `address` 后加 `offlineAt`、`offlineReason`，最多保留最近 200 条；重新接入（含「接回」）同一会话时自动清掉对应记录 |

写入方式是先写临时文件再改名，整个文件重写。

## 验证

`test/hub.test.mjs` 用假渠道和假 Agent 覆盖了这些情况：

- 话题模式新建会话、会话 ID 回写、续跑；
- 在未绑定话题里发消息；
- 重复投递的消息；
- `attach` 的幂等；
- 共享模式按引用路由和 `/ht-use`；
- 自己注入的文字不回显；
- 停止和下线；
- 渠道的 Agent 放行名单；
- `/ht〈ID〉` 按接入处理、接回下线记录（含拒绝的情况）、下线时释放适配器的排队、默认 Agent 不在渠道里留副本。

`test/lifecycle.test.mjs`：下线留痕与重新接入后清除、活动时间节流、闲置巡检（超期下线、未超期保留、0 为关闭）、Skill 自动安装。

`test/commands.test.mjs` 覆盖指令解析。
