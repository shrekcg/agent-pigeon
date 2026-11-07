// Agent 信鸽 — the window's script. Plain DOM, no build step; talks to the engine's same-origin
// API. Inside the app, the native shell sets `window.AP_NATIVE` and offers `webkit.messageHandlers.ap`.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const native = window.webkit?.messageHandlers?.ap ?? null;
if (native) document.body.classList.add("native");

// Logos: brand marks from LobeHub Icons (MIT), magpie (MIT), simple-icons (CC0), Ant Design
// Icons (MIT) and Feishu's own app icon. `mono` ones are single-colour and follow dark mode.
const LOGOS = {
  penguin: { src: "icons/penguin.svg", bleed: true },
  codex: { src: "icons/codex.svg", bleed: true },
  claude: { src: "icons/claude.svg" },
  grok: { src: "icons/grok.svg", mono: true },
  dsh: { src: "icons/dsh.svg" },
  pi: { src: "icons/pi.svg", mono: true },
  feishu: { src: "icons/feishu.png", bleed: true },
  dingtalk: { src: "icons/dingtalk.svg" },
  qq: { src: "icons/qq.svg" },
  wechat: { src: "icons/wechat.svg" },
};

const AGENT_NOTES = {
  penguin: "本地 HTTP API · 网页端的运行也会实时同步",
  codex: "命令行续跑（codex exec resume）",
  claude: "命令行续跑（claude -p --resume）",
  grok: "命令行续跑（grok --resume）",
  dsh: "命令行续跑（dsh headless）",
  pi: "命令行续跑（pi --session）",
};

// Only real per-agent differences become tags. What every agent does (new session, stop,
// attachments, streaming card, conclusion card) is described once, in the overview card.
const CAPS = [
  ["mirrorsOwnSide", "双向实时同步"],
  ["steer", "运行中插话"],
  ["approvals", "远程审批"],
];

const COMMON_CAPS = [
  ["流式过程卡", "思考、工具调用和进度实时更新，结束后收成结论卡"],
  ["新建与接入会话", "在渠道里新建会话，或把已有会话接进来"],
  ["随时停止", "发「停」或点卡片按钮，中断本轮运行"],
  ["排队发言", "会话忙时发言自动排队，轮到再开始"],
  ["图片与文件", "收发图片和文件，Agent 产出的文件回传到渠道"],
  ["会话管理", "改名、下线，按会话或共用一个对话两种隔离方式"],
];

const AUTO_OFFLINE_CHOICES = [[0, "从不"], [7, "7 天"], [14, "14 天"], [30, "30 天"], [60, "60 天"], [90, "90 天"]];

function logo(id, size = "") {
  const l = LOGOS[id];
  if (!l) return `<span class="logo ${size}"></span>`;
  const style = l.bleed ? ' style="background:none"' : "";
  const imgStyle = l.bleed ? ' style="width:100%;height:100%"' : "";
  return `<span class="logo ${size}"${style}><img src="${l.src}" alt=""${imgStyle} class="${l.mono ? "mono" : ""}"></span>`;
}

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-AP-Admin": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}

function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2200);
}

function switchEl(on, attrs = "") {
  return `<button class="switch" role="switch" aria-checked="${on ? "true" : "false"}" ${attrs}></button>`;
}

function ago(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

let data = null;
let view = ["overview", "channels", "agents", "sessions", "settings"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "overview";
let restartPending = false;

const VIEWS = {
  overview: { title: "概览", render: renderOverview },
  channels: { title: "渠道", render: renderChannels },
  agents: { title: "Agent", render: renderAgents },
  sessions: { title: "会话", render: renderSessions },
  settings: { title: "设置", render: renderSettings },
};

function restartBanner() {
  return restartPending
    ? `<div class="banner"><span>改动需要重启引擎才生效。</span><button class="btn" data-act="restart">立即重启</button></div>`
    : "";
}

function renderOverview() {
  const ch = data.channels.find((c) => c.id === "feishu");
  const usable = data.agents.filter((a) => a.ok);
  const running = data.bindings.filter((b) => b.running).length;
  return `
    ${restartBanner()}
    <div class="hero">
      <div class="stat"><b>${data.bindings.length}</b><span>已接入会话</span></div>
      <div class="stat"><b>${usable.length}<span style="font-size:14px;color:var(--muted)"> / ${data.agents.length}</span></b><span>可用 Agent</span></div>
      <div class="stat"><b>${running}</b><span>正在运行</span></div>
    </div>
    <div class="section">
      <h2>工作方式</h2>
      <div class="flow">
        <div class="col">
          <div class="logos">${data.channels.map((c) => logo(c.id)).join("")}</div>
          <div class="hint">消息渠道</div>
        </div>
        <div class="arrow">⇄</div>
        <div class="col mid"><b>Agent 信鸽</b><div class="hint">${ch?.perSession ? "一个会话一个话题" : "所有会话进同一个对话"}</div></div>
        <div class="arrow">⇄</div>
        <div class="col">
          <div class="logos">${data.agents.map((a) => logo(a.id)).join("")}</div>
          <div class="hint">本机 Agent</div>
        </div>
      </div>
    </div>
    <div class="section">
      <h2>所有 Agent 都能做到</h2>
      <div class="list">${COMMON_CAPS.map(([n, d]) => `<div class="row"><div class="who"><div class="name">${n}</div><div class="sub">${d}</div></div></div>`).join("")}</div>
      <p class="hint">只有部分 Agent 才有的能力（双向实时同步、运行中插话、远程审批）在「Agent」页以标签标出。命令行类 Agent 只同步从渠道发起的轮次。</p>
    </div>
    <div class="section">
      <h2>怎么接入</h2>
      <div class="list">
        <div class="row"><div class="who"><div class="name">在任意 Agent 里说「把这个对话接入飞书」</div><div class="sub">检测到的 Agent 会自动装好 Skill（「Agent」页可查看）；话题标题形如 [Codex] 会话标题</div></div></div>
        <div class="row"><div class="who"><div class="name">在飞书里给机器人发 <span class="mono">/ht@codex〈标题〉</span></div><div class="sub">新建会话；<span class="mono">/ht@claude 最近</span> 接入已有会话，<span class="mono">/ht-help</span> 看全部指令</div></div></div>
      </div>
    </div>
    ${data.bindings.length ? `<div class="section"><h2>最近接入</h2><div class="list">${data.bindings.slice(0, 5).map(bindingRow).join("")}</div></div>` : ""}
  `;
}

function renderChannels() {
  const rows = data.channels
    .map((c) => {
      if (!c.implemented) {
        return `<div class="row dim">${logo(c.id)}<div class="who"><div class="name"><span>${esc(c.label)}</span></div><div class="sub">即将支持</div></div><div class="end"><span class="tag">即将支持</span></div></div>`;
      }
      const st = c.status ?? {};
      const state = !c.enabled ? `<span class="tag">已关闭</span>` : st.ok ? `<span class="tag ok">已连接</span>` : `<span class="tag bad">异常</span>`;
      return `
        <div class="row">${logo(c.id)}
          <div class="who"><div class="name"><span>${esc(c.label)}</span>${state}</div><div class="sub">${esc(st.ok ? st.detail ?? "" : st.reason ?? "")}</div></div>
          <div class="end">${switchEl(c.enabled, `data-ch-enabled="${c.id}" aria-label="启用${esc(c.label)}"`)}</div>
        </div>
        ${
          c.enabled
            ? `<div class="row"><span class="logo" style="background:none"></span>
                <div class="who"><div class="name"><span>按会话隔离</span></div><div class="sub">${c.perSession ? "开：每个会话一个飞书话题，标题带 Agent 来源" : "关：所有会话进同一个对话，消息带会话名；回复哪条就发给哪个会话，或用 /ht-use 切换"}</div></div>
                <div class="end">${switchEl(c.perSession, `data-ch-iso="${c.id}" aria-label="按会话隔离"`)}</div>
              </div>`
            : ""
        }`;
    })
    .join("");
  return `
    ${restartBanner()}
    <div class="section"><div class="list">${rows}</div>
    <p class="hint">流式过程卡、工具审批卡、收发图片与文件、结论卡是每个渠道的基础能力，不需要开关。切换隔离方式只影响之后新开的会话。</p></div>`;
}

function renderAgents() {
  const rows = data.agents
    .map((a) => {
      const caps = CAPS.filter(([k]) => a.capabilities?.[k]).map(([, l]) => `<span class="tag">${l}</span>`).join("");
      const state = !a.enabled ? `<span class="tag">已关闭</span>` : a.ok ? `<span class="tag ok">可用</span>` : `<span class="tag warn">不可用</span>`;
      const sub = a.ok ? AGENT_NOTES[a.id] ?? "" : a.reason ?? AGENT_NOTES[a.id] ?? "";
      const skill = a.skill?.installable
        ? a.skill.installed
          ? `<button class="btn ghost" data-skill-un="${a.id}" title="卸载 Skill，之后不会再自动安装">已装 Skill</button>`
          : `<button class="btn" data-skill="${a.id}" title="正常情况下会自动安装；点这里立即安装">安装 Skill</button>`
        : "";
      const isDefault = a.id === data.defaultAgent;
      const def = !a.enabled
        ? ""
        : isDefault
          ? `<span class="tag accent">默认</span>`
          : `<button class="btn ghost" data-default="${a.id}" title="在飞书里发 /ht 新建会话时使用">设为默认</button>`;
      return `
        <div class="row ${a.enabled ? "" : "dim"}">${logo(a.id, "lg")}
          <div class="who">
            <div class="name"><span>${esc(a.label)}</span>${state}</div>
            <div class="sub">${esc(sub)}</div>
            ${caps && a.enabled ? `<div class="caps">${caps}</div>` : ""}
          </div>
          <div class="end">${def}${a.enabled ? skill : ""}${switchEl(a.enabled, `data-agent="${a.id}" aria-label="启用${esc(a.label)}"`)}</div>
        </div>`;
    })
    .join("");
  return `
    ${restartBanner()}
    <div class="section"><div class="list">${rows}</div>
      <p class="hint">检测到本机装了某个 Agent，会自动给它装上「接入飞书」Skill；手动卸载后不会再自动装。之后在那个 Agent 里说「把这个对话接入飞书」即可一行命令接入。</p>
    </div>`;
}

function bindingRow(b) {
  return `
    <div class="row">${logo(b.agent)}
      <div class="who">
        <div class="name"><span>${esc(b.display)}</span>${b.running ? `<span class="dot-run" title="运行中"></span>` : `<span class="tag ok">在线</span>`}</div>
        <div class="sub"><span class="mono">${esc(b.sessionId ?? "首条消息后生成")}</span>${b.cwd ? ` · ${esc(b.cwd.replace(/^\/Users\/[^/]+/, "~"))}` : ""}</div>
      </div>
      <div class="end"><span class="hint">${ago(b.lastActiveAt ?? b.createdAt)}活跃</span><button class="btn ghost danger" data-close="${esc(b.id)}">下线</button></div>
    </div>`;
}

function offlineRow(b) {
  const back = b.reattach ? `<button class="btn ghost" data-restore="${esc(b.id)}" title="为这个会话重新开一个话题；也可以在渠道里发 ${esc(b.reattach)}">接回</button>` : "";
  return `
    <div class="row dim">${logo(b.agent)}
      <div class="who">
        <div class="name"><span>${esc(b.display)}</span><span class="tag">已下线</span></div>
        <div class="sub">${esc(b.offlineReason ?? "")}${b.reattach ? ` · 渠道里发 <span class="mono">${esc(b.reattach)}</span> 也能接回` : ""}</div>
      </div>
      <div class="end"><span class="hint">${ago(b.offlineAt)}下线</span>${back}</div>
    </div>`;
}

function renderSessions() {
  const days = data.autoOfflineDays;
  const live = data.bindings.length
    ? `<div class="section"><h2>在线 · ${data.bindings.length}</h2><div class="list">${data.bindings.map(bindingRow).join("")}</div>
        <p class="hint">下线后渠道里会留一条说明，原 Agent 会话不受影响；要接回，在下方「已下线」里点「接回」。${days ? `闲置 ${days} 天的会话会自动下线（可在设置里调整）。` : "自动下线已关闭（可在设置里开启）。"}</p></div>`
    : `<div class="list"><div class="empty"><b>还没有接入的会话</b>在任一 Agent 里说「把这个对话接入飞书」，或在飞书里给机器人发 /ht。</div></div>`;
  const off = data.offline?.length
    ? `<div class="section"><h2>已下线 · ${data.offline.length}</h2><div class="list">${data.offline.slice(0, 30).map(offlineRow).join("")}</div>
        <p class="hint"><button class="btn ghost" data-offline-clear="1">清除记录</button></p></div>`
    : "";
  return live + off;
}

function renderSettings() {
  return `
    ${restartBanner()}
    <div class="section"><h2>通用</h2><div class="list">
      <div class="row"><div class="who"><div class="name"><span>登录时启动</span></div><div class="sub">开机后在菜单栏常驻，飞书消息随时能送到 Agent</div></div>
        <div class="end">${native ? switchEl(window.AP_NATIVE?.loginItem === true, 'data-native="loginItem"') : `<span class="hint">仅 App 内可用</span>`}</div></div>
      <div class="row"><div class="who"><div class="name"><span>闲置自动下线</span></div><div class="sub">会话超过这么久没有任何活动，就自动下线并在渠道里留说明；不影响原 Agent 会话</div></div>
        <div class="end"><select class="btn" id="autoOffline">${AUTO_OFFLINE_CHOICES.map(([d, l]) => `<option value="${d}" ${d === data.autoOfflineDays ? "selected" : ""}>${l}</option>`).join("")}${AUTO_OFFLINE_CHOICES.some(([d]) => d === data.autoOfflineDays) ? "" : `<option value="${data.autoOfflineDays}" selected>${data.autoOfflineDays} 天</option>`}</select></div></div>
      <div class="row"><div class="who"><div class="name"><span>暂停转发</span></div><div class="sub">暂停期间渠道消息不送进会话，指令仍可用</div></div>
        <div class="end">${switchEl(data.paused, 'data-pause="1"')}</div></div>
    </div></div>
    <div class="section"><h2>引擎</h2><div class="list">
      <div class="row"><div class="who"><div class="name"><span>版本</span></div><div class="sub">v${esc(data.version)} · 启动于 ${esc(new Date(data.startedAt).toLocaleString())}</div></div>
        <div class="end"><button class="btn" data-act="restart">重启引擎</button></div></div>
      ${updateRow()}
      <div class="row"><div class="who"><div class="name"><span>数据目录</span></div><div class="sub mono">${esc(data.dataDir)}</div></div>
        <div class="end">${native ? `<button class="btn" data-native-open="data">在访达中显示</button>` : ""}</div></div>
    </div></div>
    <div class="section"><h2>日志</h2><div class="list"><div class="log" id="log">加载中…</div></div></div>`;
}

function updateRow() {
  const u = data.update ?? {};
  const busy = ["checking", "downloading", "verifying", "installing", "restarting"].includes(u.phase);
  const phaseText = { checking: "正在检查…", downloading: `正在下载 ${u.progress != null ? Math.round(u.progress * 100) + "%" : ""}`, verifying: "正在校验…", installing: "正在安装…", restarting: "正在重启…" }[u.phase];
  let sub;
  let btn;
  if (busy) {
    sub = phaseText;
    btn = `<button class="btn" disabled>${esc(phaseText)}</button>`;
  } else if (u.error) {
    sub = u.error;
    btn = `<button class="btn" data-act="update-check">重新检查</button>`;
  } else if (u.available && u.latest) {
    const notes = u.latest.notes ? ` · ${esc(u.latest.notes.split("\n").find((l) => l.trim()) ?? "")}` : "";
    sub = `有新版本 v${esc(u.latest.version)}${notes}`;
    btn = u.canInstall && u.latest.installable
      ? `<button class="btn primary" data-act="update-install">下载并更新</button>`
      : `<button class="btn" data-native-url="${esc(u.latest.page)}">${u.canInstall ? "到发布页下载" : "查看发布页"}</button>`;
  } else {
    sub = u.checkedAt ? `已是最新版本 · ${ago(u.checkedAt)}检查` : "尚未检查";
    btn = `<button class="btn" data-act="update-check">检查更新</button>`;
  }
  return `<div class="row"><div class="who"><div class="name"><span>软件更新</span></div><div class="sub">当前 v${esc(data.version)} · ${sub}</div></div><div class="end">${btn}</div></div>`;
}

async function loadLogs() {
  const el = $("#log");
  if (!el) return;
  try {
    const { lines } = await api("GET", "/logs");
    const text = lines.slice(-80).join("\n") || "（暂无）";
    if (el.textContent === text) return;
    // Follow new lines only when the reader is already at the bottom.
    const atBottom = el.dataset.loaded !== "1" || el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    el.textContent = text;
    el.dataset.loaded = "1";
    if (atBottom) el.scrollTop = el.scrollHeight;
  } catch (err) {
    el.textContent = err.message;
  }
}

function render() {
  for (const b of document.querySelectorAll("[data-view]")) b.classList.toggle("on", b.dataset.view === view);
  $("#title").textContent = VIEWS[view].title;
  $("#page").innerHTML = VIEWS[view].render();
  const p = $("#pauseBtn");
  p.hidden = false;
  p.textContent = data.paused ? "恢复转发" : "暂停转发";
  if (view === "settings") void loadLogs();
}

function setEngine(state, text) {
  const e = $("#engine");
  e.className = `engine ${state}`;
  e.querySelector("span").textContent = text;
}

let lastJson = "";
let renderedAt = 0;

/**
 * Refreshes the data; the page is rebuilt only when something changed (`force`: after an
 * action of the user's), and never under a control in use — rebuilding swaps an open
 * dropdown for a new element, and the choice made in it would be lost.
 */
async function load(force = false) {
  try {
    const next = await api("GET", "/overview");
    const json = JSON.stringify(next);
    data = next;
    setEngine(data.paused ? "paused" : "ok", data.paused ? "转发已暂停" : `引擎运行中 · v${data.version}`);
    const busy = document.activeElement?.closest?.("#page select, #page input, #page textarea");
    // Unchanged data still re-renders once a minute, so "3 分钟前" keeps up.
    const stale = Date.now() - renderedAt > 60_000;
    if (!force && (busy || (json === lastJson && !stale))) {
      if (view === "settings") void loadLogs();
      return;
    }
    lastJson = json;
    renderedAt = Date.now();
    render();
  } catch {
    lastJson = "";
    setEngine("down", "引擎未运行");
  }
}

async function settings(patch) {
  const r = await api("POST", "/settings", patch);
  if (r.restart) restartPending = true;
  await load(true);
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  try {
    if (t.dataset.view) {
      view = t.dataset.view;
      render();
    } else if (t.dataset.chEnabled) {
      await settings({ channel: { id: t.dataset.chEnabled, enabled: t.getAttribute("aria-checked") !== "true" } });
    } else if (t.dataset.chIso) {
      await settings({ channel: { id: t.dataset.chIso, perSession: t.getAttribute("aria-checked") !== "true" } });
      toast("已保存，之后新开的会话按新方式隔离");
    } else if (t.dataset.agent) {
      await settings({ agent: { id: t.dataset.agent, enabled: t.getAttribute("aria-checked") !== "true" } });
    } else if (t.dataset.default) {
      await settings({ defaultAgent: t.dataset.default });
      toast("已设为默认 Agent");
    } else if (t.dataset.restore) {
      t.disabled = true;
      try {
        const r = await api("POST", "/offline/restore", { id: t.dataset.restore });
        toast(r.already ? `「${r.display}」已经在线` : `已接回「${r.display}」`);
      } catch (err) {
        // The engine explains why it refused (session gone, archived, agent off).
        toast(`接回失败：${err.message}`);
      } finally {
        t.disabled = false;
      }
      await load(true);
    } else if (t.dataset.offlineClear) {
      if (!confirm("清除全部下线记录？清除后就不能在这里接回了。")) return;
      await api("POST", "/offline/clear", {});
      await load(true);
    } else if (t.dataset.act === "update-check") {
      toast("正在检查更新…");
      await api("POST", "/update/check");
      await load(true);
    } else if (t.dataset.act === "update-install") {
      if (!confirm("下载并更新到新版本？更新期间 App 会重启，飞书消息会短暂中断。")) return;
      api("POST", "/update/install").then(load).catch((err) => toast(`更新失败：${err.message}`));
      toast("开始下载更新…");
      setTimeout(load, 800);
    } else if (t.dataset.nativeUrl) {
      native?.postMessage({ action: "openURL", value: t.dataset.nativeUrl });
    } else if (t.dataset.skill) {
      const r = await api("POST", "/skills/install", { agent: t.dataset.skill });
      toast(r.result.some((x) => x.ok) ? "已安装 Skill" : "安装失败");
      await load(true);
    } else if (t.dataset.skillUn) {
      if (!confirm("卸载这个 Agent 里的「接入飞书」Skill？")) return;
      await api("POST", "/skills/uninstall", { agent: t.dataset.skillUn });
      toast("已卸载");
      await load(true);
    } else if (t.dataset.close) {
      const b = data.bindings.find((x) => x.id === t.dataset.close);
      if (!confirm(`下线「${b?.display ?? "会话"}」？渠道里会留一条说明，原会话不受影响。`)) return;
      await api("POST", "/close", { bindingId: t.dataset.close });
      toast("已下线");
      await load(true);
    } else if (t.dataset.pause || t.id === "pauseBtn") {
      await api("POST", data.paused ? "/resume" : "/pause");
      await load(true);
    } else if (t.dataset.act === "restart") {
      await api("POST", "/restart");
      restartPending = false;
      setEngine("down", "正在重启…");
      toast("正在重启引擎…");
      setTimeout(load, 2500);
      setTimeout(load, 5000);
    } else if (t.dataset.native) {
      native?.postMessage({ action: t.dataset.native, value: t.getAttribute("aria-checked") !== "true" });
    } else if (t.dataset.nativeOpen) {
      native?.postMessage({ action: "reveal", value: t.dataset.nativeOpen });
    }
  } catch (err) {
    toast(`失败：${err.message}`);
  }
});

document.addEventListener("change", async (e) => {
  if (e.target.id === "autoOffline") {
    await settings({ autoOfflineDays: Number(e.target.value) });
    toast(Number(e.target.value) ? `闲置 ${e.target.value} 天后自动下线` : "已关闭自动下线");
  }
});

// Drag regions move the window in the app (WKWebView keeps mouse events from the window).
document.addEventListener("mousedown", (e) => {
  if (!native || e.button !== 0 || e.detail > 1) return;
  const zone = e.target.closest("[data-drag]");
  if (!zone || e.target.closest("button, a, input, select, textarea")) return;
  native.postMessage({ action: "drag" });
});

// The native shell calls this after it changed something it owns (login item).
window.apNativeChanged = (state) => {
  window.AP_NATIVE = { ...(window.AP_NATIVE ?? {}), ...state };
  if (data) render();
};

void load();
setInterval(() => {
  if (!document.hidden) void load();
}, 5000);
// While an update downloads the progress should move faster than the 5 s refresh.
setInterval(() => {
  if (data?.update && ["downloading", "verifying", "installing"].includes(data.update.phase) && !document.hidden) void load();
}, 1000);
