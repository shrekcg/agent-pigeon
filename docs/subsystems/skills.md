# Skill

源码：`src/skills/install.js`、模板 `skill/feishu-topic/SKILL.md`。

## 作用

每个 Agent 里装一个名为 `feishu-topic` 的 Skill。用户在那个 Agent 里说「把这个对话接入飞书」时，Agent 会执行：

```bash
"<App>/Contents/MacOS/agent-pigeon-engine" ht open --agent <id> --session "$<会话ID变量>" --cwd "$PWD" --title "<标题>"
```

渲染模板时填入四样东西：`{{HT}}`（命令前缀）、`{{AGENT}}`、`{{SESSION_EXPR}}`（会话 ID 环境变量），以及 `{{SESSION_NOTE}}`（这个 Agent 的注意事项）。

命令前缀分两种情况：
- 从 App 里运行时，是 App 内二进制的绝对路径加 `ht`；
- 从源码运行时，是 `node <checkout>/src/main.js ht`。

## 安装位置

| Agent | 目录 | 会话 ID |
| --- | --- | --- |
| Claude Code | `~/.claude/skills/feishu-topic/` | `$CLAUDE_CODE_SESSION_ID` |
| Codex | `~/.codex/skills/feishu-topic/` | `$CODEX_THREAD_ID` |
| Grok | `~/.grok/skills/feishu-topic/` | `$GROK_SESSION_ID` |
| DeepSeek Harness | `~/.dsh/skills/feishu-topic/` | `$DSH_SESSION_ID` |
| Pi | `~/.pi/agent/skills/feishu-topic/` | `$PI_SESSION_ID` |
| PenguinHarness | 每个 agent 的 `agent_state/skills/feishu-topic/` | `$PENGUIN_SESSION_ID` |

会话 ID 变量都在 2026-10-29 实测过：让各个 Agent 自己执行 `env | grep`。

只有某个 Agent 的配置根目录存在，才会往那里装。

## 安装标记、备份与升级

- 装进去的文件在 frontmatter 后面带一行标记：`<!-- installed-by: agent-pigeon -->`。以前版本的标记 `agent-bridge`、`feishu-agent-bridge` 也认作自己装的，`OLD_MARKERS` 里列着。
- 目标位置已经有一个**不是自己装的**同名 Skill 时，先备份成 `SKILL.md.bak-before-bridge`，只备份一次。
- 卸载只删带标记的文件；有备份就还原，没有备份就把空目录也删掉。
- **自动升级**：App 每次启动都会调用 `refreshInstalledSkills()`，把内容和当前模板不一致的副本重写一遍。所以 App 升级或改名后，各 Agent 里的命令路径会自动跟着变。
- **自动安装**：`ensureSkills()` 在引擎启动时和之后每 10 分钟运行一次，给「配置根目录存在、没有同名 Skill、没在 App 里关闭」的 Agent 装上。三个例外：
  1. 目标位置已有同名的手写 Skill：不碰（只有用户在控制台点「安装 Skill」才会备份并替换）；
  2. 用户在控制台卸载过：`config.json` 的 `skillOptOut` 记下，不再自动装；再点「安装 Skill」会清除；
  3. Agent 在 App 里被关闭：不装。
  控制台上因此正常情况下看不到「安装 Skill」，只在自动安装没覆盖到时（例如刚装完 Agent、还没到 10 分钟）显示。
- 开发模式（设置了 `AP_HOME`，或者不是从 `.app` 里运行）不会改写已安装的 Skill。

## 改模板时要注意

- frontmatter 必须在文件第一行，各家加载器都依赖这一点，标记行只能插在 frontmatter 后面。
- `description` 决定 Agent 什么时候调用这个 Skill。改它会影响各个 Agent 的触发行为。
- 改完重新安装（控制台「Agent」页，或者 `ht skills install`），然后到对应 Agent 里实际说一次「把这个对话接入飞书」验证。
