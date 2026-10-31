# 0007 自更新

状态：已采纳（2026-10-31）。机制参照 Magpie 的 `internal/update`。

## 背景

用户装的是 DMG 里的 App，没有别的更新渠道。仓库以后会在 GitHub Releases 发新包，用户应该在 App 里点一下就能更新。

## 决定

发布源是 `https://api.github.com/repos/shrekcg/agent-pigeon/releases/latest`（环境变量 `AP_UPDATE_FEED` 可以换成别的 URL，测试用）。引擎每 6 小时查一次，设置页也能手动查。有更新时，设置页显示新版本号和发布说明首行，按钮是「下载并更新」。

安装步骤（`src/update/update.js`，`installUpdate`）：

1. 选包：名字里带本机 CPU（`arm64`，Intel 是 `x86_64`/`x64`/`amd64`）的 `.zip` 或 `.dmg`，zip 优先。
2. **找不到 SHA-256 就不自动安装**（只提示去发布页手动下载）。校验值来源：资产的 `digest` 字段、Release 说明里的 `<64位十六进制>  <文件名>` 行、`<文件名>.sha256` 附件。
3. 边下载边算 SHA-256，下完比对；不一致丢弃。
4. 解压到 App 所在目录旁的临时目录（同一个卷，之后的改名才是原子的）。检查：Bundle ID 一致、版本比当前新、`codesign --verify --deep --strict` 通过；当前 App 有 Developer ID 签名时，新包的 TeamIdentifier 必须相同。
5. 当前 App 改名为 `.old`，新包改名到位；失败立即换回。
6. 启动一个脱离进程的 shell 脚本（`updates/relaunch.sh`）：等旧 App 退出，`open` 新 App（最多重试 5 次），15 秒后检查新 App 是否在运行；没有就**回滚**（删新包、`.old` 换回、再 `open`）；在运行就删 `.old`。日志在 `updates/relaunch.log`。
7. 引擎以退出码 76 退出，外壳看到 76 就自己退出（75 仍然是「重启引擎」）。

没有写权限的位置（例如别人装在 `/Applications` 且不是管理员）：直接提示去发布页手动下载。Magpie 在这种情况会弹管理员密码，信鸽暂不做。

## 为什么这样

- 校验 SHA-256 而不是只信 HTTPS：发布页被篡改或下载被劫持时，至少不会装上与发布者不一致的包。
- 要求签名者一致：防止「发布源被替换成别人签名的 App」。ad-hoc 构建没有 TeamIdentifier，目前只能退化为 SHA-256 + 签名完整性检查。拿到 Developer ID 后这一步才真正有保护作用。
- 脚本回滚而不是引擎回滚：引擎已经退出了，只有外部进程能判断新版本有没有起来。

## 放弃的方案

- Sparkle：要额外引入框架和 appcast 托管，对「GitHub Releases 就是发布源」的项目偏重。
- 在应用内弹管理员密码：先不做，见上。

## 测试

纯函数（版本比较、选包、校验值提取）有单测 `test/update.test.mjs`。整条链路用本地 HTTP 发布源 + 临时目录里的 0.4.0 App 跑过：检查、下载、校验、替换、调用重启通过；新版没起来时 15 秒后回滚通过；校验值被篡改时拒绝安装。**没有对真实 GitHub 发布验证**，因为仓库还没有 Release。

## 维护者发布时要做的

`scripts/build-app.sh` 出 DMG；再用 `ditto -c -k --keepParent "dist/Agent 信鸽.app" AgentPigeon-<版本>-arm64.zip` 出 zip；Release 说明里加一行 `shasum -a 256` 的结果（`<hex>  AgentPigeon-<版本>-arm64.zip`）。tag 用 `v<版本>`，要与 `src/core/version.js` 一致。发布仍需维护者明确说了才做（见 AGENTS.md）。
