# Codex Mobile Bridge

**用手机远程控制本机 ChatGPT / Codex 桌面端的开源桥接工具。**

Codex Mobile Bridge 不是另一个 Agent，也不是云端 Codex。它在你的 Windows 电脑上启动一个只监听回环地址的控制服务，通过你的 VPS 和 SSH 反向隧道，把手机浏览器连接到本机 `codex app-server`。

因此，Codex 仍然在你的电脑上运行，项目文件、终端、审批、插件和聊天线程都留在本机；手机只是多了一个随时可用的控制入口。

[![License](https://img.shields.io/github/license/tysxl/codex-mobile-bridge)](LICENSE)
[![Stars](https://img.shields.io/github/stars/tysxl/codex-mobile-bridge)](https://github.com/tysxl/codex-mobile-bridge/stargazers)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-3c873a)](package.json)
[![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4)](DEPLOYMENT.md)

> 本项目基于 [Ike-li/codex-mobile](https://github.com/Ike-li/codex-mobile)（MIT）进行 Windows、桌面启动器、第三方网关与远程部署适配。上游版权和许可证完整保留，详见 [UPSTREAM.md](UPSTREAM.md)。

---

## 项目目的

官方 ChatGPT / Codex 远程控制适合特定账号和网络环境，但当本机 Codex 使用自定义 `base_url`、DeepSeek 或其他第三方网关时，手机远程控制往往不能直接使用。

这个项目解决的是：

**人在外面，仍然能通过手机继续操作家里或办公室那台已经配置好的 Windows 电脑上的 Codex。**

它提供的是“本地 Agent 的手机控制面”，而不是新增一个替代 Agent：

- 真正执行任务的是本机 Codex
- 真正操作的是本机项目目录
- 真正保存历史的是 `%USERPROFILE%\.codex` 原生线程库
- 手机与本机 Codex 桌面端 / CLI 可以继续同一批历史会话
- 可以新开聊天、切换项目、查看 Diff、处理审批、发送文件和图片

---

## 解决的问题

| 问题 | Codex Mobile Bridge 的处理方式 |
|---|---|
| 人不在电脑前，任务无法继续 | 手机浏览器随时连接本机 Codex |
| 官方远程控制不适用于自定义 `base_url` | 直接驱动本机 `codex app-server`，继承本机 DeepSeek / API Key / ChatGPT 登录 |
| 手机端和电脑端聊天记录不互通 | 共用本机 Codex 原生 thread，历史会话可以接着聊 |
| 云端 Agent 看不到本地项目 | 所有文件、命令和审批都在本机执行 |
| 不想把 3001 或 Codex app-server 暴露到公网 | Bridge 只监听 `127.0.0.1`，通过 VPS 上的 HTTPS + SSH 反向隧道转发 |
| 与 OpenClaw 等日常助理混在一起 | 独立项目、独立端口、独立配置和独立设备授权 |
| Windows 上不想记两条长命令 | 提供 Electron 桌面控制面板和桌面快捷方式 |

---

## 典型使用场景

- 出门后想查看本机 Codex 正在处理的长任务
- 用手机继续电脑上已经打开的项目线程
- 让 Codex 在本机项目中修改代码、运行测试、生成文档
- 不在电脑前时需要批准或拒绝某个命令
- 同时管理多个工作区，例如个人项目、家庭项目和研究项目
- 使用 DeepSeek API 或其他兼容 OpenAI 的第三方网关
- 华为 / Android / iOS 手机通过浏览器或 PWA 使用，不依赖 Google Play

---

## 核心功能

- **原生会话**：列表、新建、恢复、继续、重命名、归档、删除、分叉、回滚、压缩
- **多项目工作区**：只允许配置过的绝对路径，支持项目切换和目录浏览
- **审批与沙箱**：透传 Codex 的 `on-request`、`workspace-write` 等策略
- **流式输出**：手机实时显示模型回复、工具调用、命令执行和文件改动
- **文件能力**：文件预览、全文搜索、Diff 摘要、图片和文件附件
- **离线队列**：PWA / Service Worker 断线排队，重连后补发
- **消息通知**：支持 Web Push（需要 VAPID 配置）
- **设备安全**：访问口令、设备配对、设备专属凭证、会话 Cookie、失败限流、审计日志
- **Windows 桌面控制面板**：查看状态、启动 / 停止 Bridge 与 SSH 隧道、管理工作区、查看日志
- **命令行与可选自启**：保留纯命令行方式，以及可选的任务计划程序自启脚本

---

## 桌面端展示

![Codex Mobile Bridge 桌面控制面板](docs/preview-desktop.png)

桌面面板只负责管理和启动，不重做手机聊天界面，保持轻量和专注。

手机端提供完整 PWA：

- 会话列表与项目切换
- 继续本机历史线程或新开聊天
- 流式回复、工具调用、命令卡片和 Diff
- 审批确认和“需要你”汇总
- 文件、图片、`@` 提及和 `/` 命令
- 断线重连与离线消息队列

---

## 工作方式

```text
华为 / Android / iOS 手机浏览器
  │ HTTPS / WebSocket
  ▼
VPS：Caddy 公网入口
  │ SSH 反向隧道
  ▼
Windows 本机：127.0.0.1:3001
Codex Mobile Bridge
  │ stdio / JSON-RPC
  ▼
本机 codex app-server
  │
  ▼
Codex + 本地项目 + %USERPROFILE%\.codex + DeepSeek / 自定义网关
```

VPS 只负责 HTTPS 入口和转发，不运行 Codex，也不保存聊天线程。Windows 电脑需要开机、联网并保持用户登录。

---

## 需要什么

| 需要 | 说明 |
|---|---|
| Windows 10 / 11 | 当前主要适配和验证平台 |
| Node.js 20+ | 运行 Bridge、桌面面板和测试 |
| 本机 Codex | Codex 桌面端或 Codex CLI，已能正常使用 |
| 模型配置 | ChatGPT 账号、API Key 或 DeepSeek / 自定义 `base_url` 均可 |
| 项目目录 | 在 `WORKDIRS` 中加入允许 Codex 操作的真实路径 |
| 手机浏览器 | 华为浏览器、夸克、Chrome、Safari 等现代浏览器 |
| VPS + HTTPS 域名 | 手机不在同一局域网时推荐；用于 Caddy 和 SSH 反向隧道 |
| SSH 密钥 | 建议使用专用密钥和严格主机校验 |

> 如果只在本机或可信局域网使用，可以不配置 VPS 和 SSH 隧道；但把服务暴露到公网前，必须理解认证、Origin 白名单和 HTTPS 边界。

完整部署步骤见 [DEPLOYMENT.md](DEPLOYMENT.md)。

---

## 两种启动方式

### 方式一：桌面控制面板（推荐）

适合日常使用：需要时打开，不需要时不自动运行。

```powershell
Set-Location D:\codex-mobile-bridge
npm install
npm run desktop
```

也可以生成桌面快捷方式：

```powershell
npm run desktop:shortcut
```

之后直接双击桌面的 **Codex Mobile Bridge**：

1. 点击“启动服务”
2. 点击“启动隧道”
3. 手机打开公网地址

关闭窗口默认最小化到系统托盘；在托盘菜单选择“退出”会停止由桌面应用托管的服务。

### 方式二：命令行启动

保留原始 CLI 模式，适合服务器、调试或自动化使用。

窗口一，启动本地 Bridge：

```powershell
Set-Location D:\codex-mobile-bridge
npm start
```

窗口二，启动 SSH 反向隧道：

```powershell
.\scripts\start-ssh-tunnel.ps1 `
  -VpsHost codex-vps.example.com `
  -VpsUser deploy `
  -IdentityFile .\data\ssh\codex-mobile `
  -KnownHostsFile .\data\ssh\known_hosts `
  -NonInteractive
```

> 计划任务自启是可选功能，不是默认行为。需要无人值守时再使用 `scripts\install-autostart.ps1`、`scripts\install-tunnel-autostart.ps1`；移除时使用 `scripts\uninstall-autostart.ps1`。

---

## 首次连接手机

1. 在 VPS 上配置 Caddy HTTPS 入口，只开放 TCP 80 / 443。
2. 在 Windows 上建立 SSH 反向隧道：VPS `127.0.0.1:3101` → 本机 `127.0.0.1:3001`。
3. 启动 Bridge 和隧道。
4. 用配对二维码登记新浏览器：

```powershell
node .\scripts\pair-qr.js --origin https://codex.example.com --png .\data\pair-qr.png
```

5. 在电脑上批准设备：

```powershell
node .\scripts\device.js list
node .\scripts\device.js approve <设备ID>
```

设备批准后会获得设备专属凭证，正常情况下以后重启 Bridge 不需要再次输入共享口令。二维码只给本人扫描，配对完成后应删除 PNG。

---

## 安全和隐私

- Bridge 默认只监听 `127.0.0.1`，不直接暴露到公网
- 访问口令 `AUTH_TOKEN` 只用于首次登记和紧急登录
- 每台设备单独授权，支持撤销
- 网页使用会话 Cookie，失败请求有限流
- 工作区是白名单边界，默认不回落用户主目录
- Codex 审批和沙箱策略由 Codex 自己执行
- 聊天线程保存在本机 Codex 数据目录，VPS 只转发请求
- `codex.config.json`、`desktop.config.json`、`data/`、SSH 私钥和日志都不应提交到 Git
- 不要在同一线程上让桌面端和手机端同时写入

---

## 开发与验证

```powershell
npm run lint
npm run doctor
npm run protocol:check:installed
node .\scripts\gates\check-import-boundaries.js
node .\scripts\gates\check-invariant-ids.js

$files = Get-ChildItem .\test -Recurse -Filter '*.test.mjs' | ForEach-Object FullName
node .\scripts\gates\check-test-summary.js --test-concurrency=1 --test-timeout=30000 @files
```

日常测试和 E2E 默认走 mock app-server，不消耗模型额度。测试说明见 [docs/TESTING.md](docs/TESTING.md)。

---

## 相关文档

- [部署与运维](DEPLOYMENT.md)
- [开源方案评估](OPENSOURCE-REVIEW.md)
- [上游来源与许可证](UPSTREAM.md)
- [测试说明](docs/TESTING.md)
- [第三方库声明](public/vendor/THIRD-PARTY-NOTICES.md)

---

## 常见问题

**这是另一个 Codex 或另一个 Agent 吗？**

不是。它直接控制本机正在运行的 `codex app-server`，不替代 Codex，也不把项目上传到云端执行。

**手机上能看到电脑里的历史聊天吗？**

可以。手机和本机 Codex 共用 `%USERPROFILE%\.codex` 原生线程库；同一项目的历史线程可以在手机上继续，也可以新开。

**支持 DeepSeek 吗？**

支持。只要本机 Codex 已经配置好 DeepSeek 或其他 OpenAI 兼容网关，Bridge 会继承 Codex 的配置。

**电脑关机后还能用吗？**

不能。电脑必须开机、联网并保持 Windows 用户登录；睡眠或关机后手机无法连接。

**关闭桌面窗口会停止服务吗？**

不会。默认关闭窗口只是最小化到托盘；真正停止服务需要在面板点击“停止”或在托盘选择“退出”。

**这个项目会收集我的数据吗？**

不会。项目本身不提供云端服务，聊天记录留在本机；VPS 只承担 HTTPS 终止和转发。

---

## 许可证与致谢

本项目采用 [MIT](LICENSE) 许可证。

基础架构来自 [Ike-li/codex-mobile](https://github.com/Ike-li/codex-mobile)，感谢上游作者在协议适配、安全模型和测试方面的贡献。本仓库增加了 Windows 适配、Electron 桌面控制面板、DeepSeek / 自定义网关部署说明、SSH 反向隧道脚本和 Windows 测试稳定性改进。

如果这个项目对你有帮助，欢迎 Star、Fork、提交 Issue 或 Pull Request。
