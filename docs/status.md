# 项目状态

> 更新于 2026-11-07，对应 v0.4.0（未发布）。每次合并改变下面任何一项的改动，都要同步更新本文。
>
> 2026-11-07 这一轮（修 issue #1 和一批代码审查发现的问题）：维护者在本机跑了 `npm test`，48 项全过（含新增 8 项）。控制台已截图并做了交互验证，飞书里的卡片和指令也在真实飞书里逐项实测过（见下表）。

## 阶段

**开发预览**。代码已推到公开仓库 [shrekcg/agent-pigeon](https://github.com/shrekcg/agent-pigeon)，按维护者要求**还没有发 Release、没有打 tag**。下一步是需求精修，再做第一个公开版本。

## 已经能用的

下表是 2026-10-29 到 2026-10-30 在真实飞书里逐项实测的结果：用户身份往机器人单聊发消息，再读回话题里实际显示的内容。

| 能力 | 状态 | 怎么验证的 |
| --- | --- | --- |
| Mac App 安装、启动、菜单栏、登录项 | 可用 | 从 DMG 安装到 `/Applications`，引擎由外壳拉起，崩溃后自动重启 |
| 窗口拖动（标题区、侧栏顶部、页头） | 可用 | 2026-11-01 维护者用真实鼠标确认三个位置都能拖动；此前 `AP_DRAG_SELFTEST=1` 自检过标题区的命中测试 |
| 旧版数据迁移（v1 中继、「Agent 桥」） | 可用 | 迁移前后都是 6 个绑定；有单测 `test/migrate-home.test.mjs` |
| 单会话：`/ht@codex` 新建，在话题里对话 | 可用 | Codex 建好会话、写了文件，过程卡和结论卡按顺序出现 |
| 多会话并行：Claude、DeepSeek 两个话题同时跑 | 可用 | 两边各自记住自己的暗号，没有串台 |
| 插话（PenguinHarness） | 可用 | 24 秒的长任务进行中插话，最终总结里回应了插话 |
| 排队（命令行类 Agent，`/pd`） | 可用 | Claude 运行中排队的消息，在上一轮结束后执行，卡片顺序正确 |
| 不隔离模式：回复路由、`/ht-use` | 可用 | 两个会话共用一个对话，回复哪条就发给哪个会话 |
| 从 Agent 侧一句话接入（Skill） | 可用 | Codex 和 Claude 实测：说「把这个对话接入飞书」后，飞书里出现了 `[Codex] …` / `[Claude] …` 话题 |
| 回传文件（含路径带空格、markdown 链接） | 可用 | Codex 产出的 `hello.md` 被识别为本轮文件 |
| 卡片无 emoji，使用飞书官方图标 | 可用 | 图标 token 取自飞书官方图标库 |
| 下线留痕（手动、`/ht-close`、巡检、闲置自动下线） | 可用 | 沙箱引擎实测：下线后在线列表少一条、「已下线」列表多一条并带原因；有单测 `test/lifecycle.test.mjs`。飞书话题里的下线说明沿用旧链路，本轮未重测 |
| 闲置 N 天自动下线（设置页，默认 30 天，0 为从不） | 可用 | 沙箱引擎实测：把天数改成 20 后立即巡检，闲置 29 天的会话被下线并写明「20 天无活动」 |
| 默认 Agent 放在 Agent 列表行内 | 可用 | 浏览器截图 + 接口实测 |
| 检测到 Agent 就自动装 Skill | 可用 | 单测覆盖：缺失时装、手动卸载后不再装、同名手写 Skill 不覆盖；真机的 `~/.claude`、`~/.codex` 已有 Skill，未重复验证「从无到有」 |
| 一键更新（GitHub Releases，SHA-256 校验，失败回滚） | **用本地发布源实测通过，未对真实 GitHub 发布验证** | 本地 HTTP 发布源 + 0.4.0 引擎：检查 → 下载 → 校验 → 替换 → 重启脚本都跑通；新版没起来时 15 秒后自动回滚；校验值被篡改时拒绝安装且原包不动。仓库还没有 Release，真实流程要等第一个 Release |
| CI（单测 + Swift 外壳编译） | 通过 | GitHub Actions，macOS runner |
| 命令行类 Agent 排队不双开（[issue #1](https://github.com/shrekcg/agent-pigeon/issues/1)） | 已修，单测通过 | `test/cli-queue.test.mjs`：真实子进程，交接瞬间来消息不双开；真机上的 Codex/Claude 未重测 |
| 一键接回下线的会话 | 可用 | `test/hub.test.mjs`；沙箱引擎 + 无头 Chrome：「已下线」每行有「接回」，没有会话 ID 的行没有；渠道未启用时提示引擎给的原因。真实飞书：`POST /api/offline/restore` 开了新话题，卡片显示同一个会话「已接入」，下线记录自动清除 |
| `/ht〈ID〉` 按接入处理；接回提示改为不带括号 | 可用 | 真实飞书逐项看回：帮助卡「`/ht@codex 1a2b3c4d` …（ID 前缀不加括号，加括号是新建）」、列表卡「加上面的 ID（不加括号）」、下线说明「在主对话发 `/ht@claude 932d882d`」。实发 `/ht@claude〈932d882d〉`：接上了原会话（标题还是原名，没新建），旧的下线记录被清掉 |
| 改默认 Agent 立即生效 | 已修，单测通过 | `test/hub.test.mjs` |
| 控制台刷新不再冲掉下拉框和日志位置 | 可用 | 沙箱引擎 + 无头 Chrome：设置页的下拉框被选中并聚焦后，经过两轮 5 秒刷新仍是同一个节点，焦点和选中值都在；日志上翻到顶后 11 秒仍停在顶部 |

## Agent 接入情况（本机，2026-10-31）

| Agent | 状态 | 备注 |
| --- | --- | --- |
| PenguinHarness | 可用 | 唯一一个双向实时同步的 Agent，也支持插话和审批 |
| Claude Code | 可用 | 子进程必须用干净环境启动，否则嵌套运行时会被拒绝登录 |
| Codex | 可用 | |
| Grok | 可用 | |
| DeepSeek Harness | 可用 | headless 模式不逐字推送，文字按步骤提交 |
| Pi | 适配器可用，**本机凭据失效** | Pi 的模型提供方返回 401，需要在 Pi 里重新登录 |
| Hermes、GrokBot | **已移除** | Hermes 本机运行时已不在；GrokBot 跑在云端没有本机接口。代码和图标已删，要找回看 git 历史（`src/agents/hermes.js`） |

## 已知问题与限制

- **只有 arm64 构建**。Intel 版用 `ARCH=x64` 理论上能打出来，但没验证过。
- **没有 Developer ID 签名和公证**。别人第一次打开要右键 →「打开」。自更新对没有 TeamIdentifier 的 ad-hoc 构建只校验 SHA-256 与 `codesign --verify`，不比较签名者；有 Developer ID 后会同时比较 TeamIdentifier。自更新下载的文件没有隔离属性，不会再触发「未验证的开发者」提示。`scripts/build-app.sh` 已经支持签名和公证，只差证书。
- **命令行类 Agent 只同步渠道发起的轮次**：用户在 Agent 自己窗口里打的字不会出现在飞书。两边同时对同一个会话说话会出问题。
- **命令行类 Agent 运行中被下线**：排队的消息会丢弃，但正在跑的那一轮会跑完（可能还在写文件），输出不再送到任何地方。要中断先发「停」再下线。
- **回传文件不在卡片队列里**：文件可能比结论卡先出现在话题里。改动要在真实飞书里验证，这轮没动。
- **飞书凭据没有配置界面**：没装 PenguinHarness 的用户只能手写 `config.json`。
- **钉钉、QQ、微信只是占位**。
- **发布流程约定**：自更新要求 Release 带 `AgentPigeon-<版本>-arm64.zip` 和它的 SHA-256（Release 说明里写 `<64位十六进制>  <文件名>`，或附 `<文件名>.sha256`，或用 GitHub 自动生成的 digest）。缺校验值时 App 只提示去发布页手动下载。详见 [决策 0007](decisions/0007-self-update.md)。
- **闲置自动下线的「活动」**：渠道里发消息、Agent 开始一轮、有新消息三种算活动；运行中的会话不会被下线。升级前就存在的绑定从引擎首次启动那一刻开始计时。
- **发生过一次 App 自行退出**：系统日志记为正常退出，原因没查到。之后一直正常。
- **截图只能离屏渲染**：这个环境没有屏幕录制和辅助功能权限，界面验证用离屏 WKWebView 截图，交互验证靠自检。
- **同一个 bundle id 不能留两份**：`dist/` 里的 `.app` 和 `/Applications` 里那份同时启动时，第二个引擎会被单例拒掉，界面显示「引擎反复退出」，看着像引擎坏了。2026-11-01 因此出过一次「App 打不开」，处理办法见 [LESSONS 11](../LESSONS.md)。

## 待办（按优先级）

| 优先级 | 事项 |
| --- | --- |
| P0 | 需求精修（维护者下一步要做的） |
| P1 | 在 App 里配置飞书凭据（appId、appSecret、chatId），引导完成飞书开放平台的设置 |
| P1 | Developer ID 签名、公证，第一个 Release（发 Release 后，用真实 GitHub 源再验证一次自更新） |
| P1 | 实测 Pi（凭据恢复之后） |
| P2 | 命令行类 Agent 也能同步它自己窗口里的轮次（读会话文件增量） |
| P2 | 钉钉渠道 |
| P3 | QQ、微信渠道；Intel 构建 |

## 本机部署（维护者这台 Mac）

| 项 | 位置 |
| --- | --- |
| 安装的 App | `/Applications/Agent 信鸽.app`（bundle id `io.github.shrekcg.agentpigeon`） |
| 数据目录 | `~/Library/Application Support/AgentPigeon` |
| 旧版数据（只读备份） | `~/Library/Application Support/AgentBridge`、`~/Library/Application Support/FeishuTopicRelay` |
| 旧版 launchd | `~/Library/LaunchAgents/com.wcg.feishu-ht-relay.plist.retired`（已停用） |
| 开发历史（不进仓库） | `~/Library/Application Support/AgentPigeon/dev-history/`：v1 交接文档和旧源码 |
| 本地完整 git 历史 | 本地分支 `local-history`，不推送（早期提交里有本机数据） |
| 当前绑定 | 4 个 Penguin 话题，2 个 Claude 话题（其中「[Claude] Agent 信鸽 开发」就是这个项目的开发会话） |
| 本机已装版本 | v0.4.0（2026-11-01 装入：旧版经访达移入废纸篓，新版 `ditto` 拷入 `/Applications`）。启动后核对：6 个绑定全部保留，旧绑定的活动时间已补上，6 个 Agent 的 Skill 状态均为已装，默认 Agent 仍是 penguin，闲置自动下线 30 天，向真实 GitHub 查询更新返回「暂无 Release」且无报错。2026-11-07 重新打包换装（含 issue #1 和「接回」的修复）：旧版同样经访达移入废纸篓；启动后核对 6 个绑定、默认 penguin、30 天、端口 47821，界面脚本里确有新的「接回」逻辑 |
| 唯一副本 | 2026-11-01 把 `dist/Agent 信鸽.app` 移入废纸篓，并用 `lsregister -u` 清掉 `~/.Trash` 和旧目录 `飞书Agent桥/dist` 的残留注册，现在 LaunchServices 里只有 `/Applications/Agent 信鸽.app` 一条。`dist/` 只留与已装版本一致的 DMG；0.3.0 的旧包和自更新测试造的 0.5.0 包已移入废纸篓（0.5.0 不是真版本，装上去就是降级） |
