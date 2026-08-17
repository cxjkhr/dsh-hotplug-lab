# DSH Hot-Plug Reactor

**A fully isolated, click-to-yank hot-plug lab for [DeepSeek Harness (DSH)](https://www.npmjs.com/package/@deepseek-ai/dsh).** Eject the web server, swap LLM providers, destroy tool fibers — all live, all real, all without touching your existing DSH installation.

![DSH Hot-Plug Reactor control deck](assets/screenshot.png)


**一个完全隔离的 DeepSeek Harness（DSH）热插拔实验台。** 拔掉 Web Server、热切换 LLM Provider、销毁工具 fiber——全部实时、全部真实，且完全不碰你本机原有的 DSH 环境。

> [!NOTE]
> Everything runs inside this folder's `runtime/` directory with its own `DSH_HOME`, its own workspace and its own ports (3091 / 3081). Your real `~/.dsh` and port 3080 are never modified.
>
> 所有实验都运行在本目录的 `runtime/` 中：独立的 `DSH_HOME`、独立工作区、独立端口（3091 / 3081）。你真实的 `~/.dsh` 和 3080 端口永远不会被修改。

---

## Table of Contents · 目录

- [What you can do · 你能做什么](#what-you-can-do--你能做什么)
- [Requirements · 前置要求](#requirements--前置要求)
- [Quick Start · 快速开始](#quick-start--快速开始)
- [Configuration · 配置](#configuration--配置)
- [How it works · 工作原理](#how-it-works--工作原理)
- [Suggested demo flow · 推荐演示顺序](#suggested-demo-flow--推荐演示顺序)
- [Honest boundaries · 准确边界](#honest-boundaries--准确边界)
- [Troubleshooting · 常见问题](#troubleshooting--常见问题)
- [Contributing · 参与贡献](#contributing--参与贡献)
- [License · 许可证](#license--许可证)

## What you can do · 你能做什么

- **Live component ejection** — The controller rewrites the isolated profile's `cordis.patch.yml`. DSH's own config watcher picks it up and Cordis Loader performs a real `mount` / `update` / `dispose` on each fiber. The "EJECT" button is not a mock.
- **Provider cartridge swap** — Two physical-looking chips, `DS` and `QW`, live in the Reactor. Selecting one inserts its route via `llm-pi-ai`, updates `agent-default-model`, fires one tiny real LLM request to verify, and keeps the Host PID unchanged the whole time.
- **Probe Reactor** — A real DSH plugin (`probe-plugin.mjs`) that writes a heartbeat every second, registers two real tools (`hotplug_probe`, `hotplug_sleep`), and records its own dispose events when yanked.
- **Living harness cabinet** — Scans your DSH web profile and shows every built-in component (tools, UI, models, sessions, storage, security) as a chip card. Search, filter, eject, insert, or drag into the motherboard slot.
- **External package bay** — Drag a `.tar.gz` / `.tgz` DSH package onto the bay door: it is hashed (SHA-256), path-checked, size-limited, unpacked, installed with `--ignore-scripts`, and only mounted when you click `INSERT`.
- **Loadout presets** — One-click presets: Minimal, All Tools, Writing Only, and a High-Risk stress build. Save your own loadouts too.

- **实时组件拔插** — 控制器改写隔离 profile 的 `cordis.patch.yml`，DSH 自己的配置监听器读取后由 Cordis Loader 对 fiber 执行真实的 `mount` / `update` / `dispose`。EJECT 按钮不是模拟。
- **Provider 芯片切换** — Reactor 里的 `DS` 与 `QW` 两张实体芯片：选择时会插入 route、更新默认模型、发出一次极短真实请求验证，全程 Host PID 不变。
- **Probe Reactor** — 一个真实的 DSH 插件（`probe-plugin.mjs`），每秒写心跳、注册两个真实工具（`hotplug_probe`、`hotplug_sleep`），被拔出时写入 dispose 记录。
- **活体 Harness 收藏柜** — 扫描 DSH web profile，把每个内建组件展示为芯片卡，可搜索、筛选、插拔或拖入主板插槽。
- **外部包安装舱** — 拖入 `.tar.gz` / `.tgz` DSH 包：先算 SHA-256、检查路径与体积、解压、用 `--ignore-scripts` 安装，只有你点 `INSERT` 才会挂载。
- **装机方案** — 一键加载极简、全工具、纯写作、高危压力测试预设，也能保存自定义方案。

## Requirements · 前置要求

| | |
|---|---|
| OS | Windows (launcher included) / macOS / Linux |
| Node.js | 22 or newer |
| DSH CLI | `npm install -g @deepseek-ai/dsh` |
| Optional | A `DASHSCOPE_API_KEY` credential, if you want to play with the QW (Qwen) chip |

| | |
|---|---|
| 操作系统 | Windows（含启动器）/ macOS / Linux |
| Node.js | 22 或更高 |
| DSH CLI | `npm install -g @deepseek-ai/dsh` |
| 可选 | 如需使用 QW（Qwen）芯片，配置 `DASHSCOPE_API_KEY` 凭据 |

## Quick Start · 快速开始

```bash
# 1. Install DSH globally
npm install -g @deepseek-ai/dsh

# 2. Clone and enter
git clone https://github.com/cxjkhr/dsh-hotplug-lab.git
cd dsh-hotplug-lab
```

**Windows** — double-click `launch-lab.vbs`.

**macOS / Linux**:

```bash
node controller.mjs
```

Then open:

- Control deck: <http://127.0.0.1:3091>
- Lab DSH: <http://127.0.0.1:3081>

The controller auto-starts the isolated DSH instance on launch. First run creates the `runtime/` folder; it is disposable and can be deleted at any time to reset the lab.

**Windows** — 双击 `launch-lab.vbs`。**macOS / Linux** — 运行 `node controller.mjs`。然后打开控制面板 <http://127.0.0.1:3091> 和实验 DSH <http://127.0.0.1:3081>。控制器启动时会自动启动实验 DSH；首次运行会创建 `runtime/` 目录，随时可删掉它来重置实验台。

## Configuration · 配置

All optional; the controller auto-detects Node and a global DSH install, including nvm, Homebrew (Intel & Apple Silicon) and standard npm locations. / 全部可选；控制器会自动探测 Node 与全局安装的 DSH，覆盖 nvm、Homebrew（Intel 与 Apple Silicon）及标准 npm 位置。

| Variable | Default | Purpose |
|---|---|---|
| `DSH_LAB_DSH_BIN` | auto-detect | Full path to `@deepseek-ai/dsh/lib/bin.js` |
| `DSH_LAB_NODE_EXE` | running Node | Node interpreter used to spawn the lab |
| `DSH_LAB_CONTROL_PORT` | `3091` | Control deck port |
| `DSH_LAB_DSH_PORT` | `3081` | Lab DSH port |

| 变量 | 默认值 | 用途 |
|---|---|---|
| `DSH_LAB_DSH_BIN` | 自动探测 | `@deepseek-ai/dsh/lib/bin.js` 完整路径 |
| `DSH_LAB_NODE_EXE` | 当前 Node | 派生实验台所用 Node 解释器 |
| `DSH_LAB_CONTROL_PORT` | `3091` | 控制台端口 |
| `DSH_LAB_DSH_PORT` | `3081` | 实验 DSH 端口 |

API keys live only in the isolated instance's credential store (DSH Settings UI). Never put keys in patches, source, or loadout presets — the UI never reads a stored secret back into the browser.

API 密钥只存在隔离实例的凭据存储中（DSH 设置页）。不要把密钥写进 patch、源码或装机方案——页面永远不会把已存密钥回显到浏览器。

## How it works · 工作原理

```
 you ──click──▶ controller.mjs (port 3091, independent process)
                    │  writes runtime/dsh-home/profiles/web/cordis.patch.yml
                    ▼
               DSH Host (port 3081) config watcher
                    │
                    ▼
               Cordis Loader → fiber mount / update / dispose
```

- The control deck is a **separate process** from the lab DSH. Yank the `Web Server` and 3081 goes dark, but 3091 keeps running and can plug it back in.
- The Probe plugin observes its own lifecycle: generation, heartbeat, mount/dispose counts are direct observations, not UI state.
- Web Server status is verified by real HTTP reachability of port 3081.

控制台与实验 DSH 是**独立进程**：拔掉 `Web Server` 后 3081 不可达，但 3091 仍在线并能把插回去。Probe 的 generation、心跳、mount/dispose 计数都是直接观测；Web Server 状态由 3081 的真实 HTTP 可达性验证。

## Suggested demo flow · 推荐演示顺序

1. Show Probe generation, heartbeat, mount/dispose counters.
2. Eject the Probe — watch the heartbeat go stale and dispose count rise; re-insert and see the generation change.
3. Click "更换 Probe 版本" — ALPHA/BETA swaps with a real fiber replacement.
4. In the Reactor, click `QW → DS → QW` to show ACTIVE/STANDBY switching; then click both `×` chips — with `0 ROUTES` the Host PID stays the same.
5. Finally eject the Web Server: the DSH page drops, the control deck survives, one click restores it.
6. Too lazy to click? `AUTO DEMO` does all of it.

1. 先展示 Probe 的 generation、心跳、mount/dispose 计数。
2. 拔掉 Probe，观察心跳变 stale、dispose 增加，再插回看 generation 改变。
3. 点击"更换 Probe 版本"，展示 ALPHA/BETA 与 generation 同时变化。
4. 在 Reactor 左侧点击 `QW → DS → QW` 展示芯片切换；再依次点两个 `×`，展示 `0 ROUTES` 时 Host PID 仍不变。
5. 最后拔 Web Server：DSH 页面断开，控制台继续在线，一键插回。
6. 想一次拍完可用 `AUTO DEMO`。

## Honest boundaries · 准确边界

- "Eject" here means **runtime disable + fiber dispose**, not uninstalling the npm package or deleting files.
- `PATCH: ENABLED/DISABLED` on a card means the Loader config was committed. Business consequences should still be verified once in the DSH page.
- In-flight model requests and tool calls have their own snapshot/cancellation semantics; a card's state alone does not prove they were force-terminated.
- External packages support safe local scan → unpack → dependency install → host restart → rollback on failure. Version upgrades/downgrades and same-name replacement are intentionally not supported.
- Each fresh lab instance starts with an empty credential store. Provider experiments use only the isolated instance's own credentials.

- 这里的"拔掉"是**运行时禁用并销毁插件 fiber**，不是卸载 npm 包或删除文件。
- 卡片上的 `PATCH: ENABLED/DISABLED` 代表 Loader 配置已提交；业务后果还应在 DSH 页面里再触发一次对应操作验证。
- 执行中的模型请求或工具调用有自己的快照/取消语义，不能只凭卡片状态断言其被强制中止。
- 外部包支持本地安全扫描、解压、依赖安装、Host 重启与失败回滚；版本升级/降级与同名包替换是刻意不开放的。
- 每个新实例的凭据存储都是空的，Provider 实验只用隔离实例自己的凭据。

## Troubleshooting · 常见问题

**"DSH CLI was not found"**
Install it globally (`npm install -g @deepseek-ai/dsh`) or set `DSH_LAB_DSH_BIN` to the full path of `@deepseek-ai/dsh/lib/bin.js`, then restart the lab. / 全局安装 DSH，或把 `DSH_LAB_DSH_BIN` 指向 `@deepseek-ai/dsh/lib/bin.js` 的完整路径后重启。

**Ports 3091 / 3081 already in use**
Set `DSH_LAB_CONTROL_PORT` and `DSH_LAB_DSH_PORT`. / 设置 `DSH_LAB_CONTROL_PORT` 与 `DSH_LAB_DSH_PORT`。

**QW chip refuses to go active**
`DASHSCOPE_API_KEY` is not configured in the isolated instance. Add the credential in the lab DSH Settings UI first. / 先在实验 DSH 的设置页配置 `DASHSCOPE_API_KEY` 凭据。

**Something looks wedged**
Delete the `runtime/` folder and relaunch — the lab rebuilds itself from scratch. / 删除 `runtime/` 目录重新启动，实验台会从零重建。

## Contributing · 参与贡献

Issues and PRs are welcome. Keep secrets out of code, patches and presets. / 欢迎提 Issue 和 PR；请勿把任何密钥写进代码、patch 或装机方案。

## License · 许可证

[MIT](./LICENSE)
