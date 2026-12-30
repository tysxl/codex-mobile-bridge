# Windows + VPS 手机远程接入部署指南

本项目把手机浏览器连接到 Windows 本机的 `codex app-server`。Codex、项目文件、审批和原生线程始终留在本机；VPS 只负责 HTTPS 入口和请求转发。

> 本文使用示例域名和占位路径，可安全提交到 Git。个人环境的真实 IP、域名、工作区路径建议记录在 `DEPLOYMENT.local.md`（已加入 `.gitignore`）。

## 架构

```text
手机浏览器
  │ HTTPS / WebSocket
  ▼
VPS：Caddy 公网入口
  │ SSH 反向隧道
  ▼
Windows：codex-mobile-bridge（127.0.0.1:3001）
  │ 本机 codex app-server
  ▼
Codex + 本地项目 + %USERPROFILE%\.codex + 自定义模型网关
```

VPS 不是 Codex 执行环境，也不保存聊天线程。手机和本机共用 `.codex` 原生线程库，因此可以查看并继续同一项目的历史会话。

## 前置条件

- Windows 10/11，Node.js 20 或更高版本；
- 本机已安装并配置好 Codex，桌面端或 CLI 能正常使用；
- 熟悉 SSH 和一台可公网访问的 Linux VPS；
- 80/443 端口可供 Caddy 申请 HTTPS 证书；
- 建议使用独立子域名，例如 `codex.example.com`。

## 1. 配置本机服务

```powershell
Set-Location D:\codex-mobile-bridge
npm install
npm run config -- check
```

主要配置在 `codex.config.json`，可从 `codex.config.json.example` 生成。建议保持：

- `HOST`：`127.0.0.1`
- `PORT`：`3001`
- `CODEX_ALLOW_INSECURE_REMOTE`：`false`
- `CODEX_ALLOWED_ORIGINS`：只填写实际使用的公网 Origin
- `CODEX_TRUSTED_PROXY_IPS`：`["127.0.0.1"]`
- `WORKDIRS`：只加入允许 Codex 操作的真实项目目录

`AUTH_TOKEN` 只用于首次登记和紧急登录，不应提交到 Git，也不要通过聊天或截图发送。第一次运行桌面面板时如果缺少配置，它会安全生成一份随机令牌。

## 2. 配置 VPS 公网入口

`deploy/relay/Caddyfile.example` 给出了 Caddy 示例。把示例中的域名替换成自己的域名，并确保它只反向代理到隧道端口：

```caddyfile
codex.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3101 {
        header_up Host {host}
        header_up X-Forwarded-Proto https
    }
}
```

防火墙只需要公网开放 TCP 80/443；`3101` 应只监听 VPS 回环，`3001` 应只监听 Windows 回环。

## 3. 建立 SSH 反向隧道

隧道把 VPS 的 `127.0.0.1:3101` 转发到 Windows 的 `127.0.0.1:3001`。建议使用专用 SSH 密钥，并将主机公钥写入 `data/ssh/known_hosts` 后启用严格主机校验。

复制 `desktop.config.example.json` 为 `desktop.config.json`，填入自己的 VPS、域名和密钥路径。该文件包含个人环境信息，已被 `.gitignore` 忽略。

前台调试也可以使用：

```powershell
.\scripts\start-ssh-tunnel.ps1 `
  -VpsHost codex-vps.example.com `
  -VpsUser deploy `
  -IdentityFile .\data\ssh\codex-mobile `
  -KnownHostsFile .\data\ssh\known_hosts `
  -NonInteractive
```

## 4. 选择启动方式

### 推荐：桌面控制面板手动启动

```powershell
npm run desktop
```

需要时再点击“启动服务”和“启动隧道”。关闭窗口默认最小化到系统托盘；托盘“退出”会停止由桌面应用托管的服务。

创建桌面快捷方式：

```powershell
npm run desktop:shortcut
```

### 命令行方式

分别在两个窗口中运行：

```powershell
npm start
.\scripts\start-ssh-tunnel.ps1 -VpsHost codex-vps.example.com -VpsUser deploy -IdentityFile .\data\ssh\codex-mobile
```

### 可选：Windows 登录自启

如果确实需要无人值守，可以显式安装两个计划任务：

```powershell
.\scripts\install-autostart.ps1 -StartNow
.\scripts\install-tunnel-autostart.ps1 -VpsHost codex-vps.example.com -VpsUser deploy -IdentityFile .\data\ssh\codex-mobile -StartNow
```

全部移除：

```powershell
.\scripts\uninstall-autostart.ps1
```

计划任务模式会在交互式登录会话中显示控制台窗口，并在网络抖动时自动重建隧道。它不是默认启动方式。

## 5. 手机配对

首次使用新浏览器时生成配对二维码：

```powershell
node .\scripts\pair-qr.js --origin https://codex.example.com --png .\data\pair-qr.png
```

二维码包含登记令牌，只给本人扫描，配对完成后删除 PNG。批准设备：

```powershell
node .\scripts\device.js list
node .\scripts\device.js approve <设备ID>
```

设备批准后，浏览器会自动补签设备专属凭证；正常情况下，后续重启 Bridge 不需要再次输入 `AUTH_TOKEN`。如果更换浏览器、清除站点数据或更换域名，则需要重新配对。丢失设备立即撤销：

```powershell
node .\scripts\device.js deny <设备ID>
```

## 6. 检查与故障排查

本机检查：

```powershell
npm run doctor
npm run lint
node .\scripts\gates\check-import-boundaries.js
node .\scripts\gates\check-invariant-ids.js
npm run protocol:check:installed
```

常见问题：

- 公网返回 `502`：VPS 没收到隧道连接，检查 SSH 隧道是否运行、远端端口是否与 Caddy 配置一致；
- 本机 `3001` 未监听：Bridge 尚未启动，检查 `data\server.log`；
- 手机一直“等待批准”：运行 `node .\scripts\device.js list` 并批准；
- 手机要求访问口令：确认设备仍受信任，然后输入一次 `codex.config.json` 中的 `AUTH_TOKEN`；
- 公网入口打不开：检查域名解析、Caddy 状态、VPS 80/443 防火墙和 Windows 是否睡眠或注销；
- 更换域名后立即被拒绝：同步更新 `CODEX_ALLOWED_ORIGINS`、Caddy 和 `desktop.config.json` 中的 `publicOrigin`，再重启 Bridge。

## 安全边界

- 不提交 `codex.config.json`、`desktop.config.json`、`DEPLOYMENT.local.md`、`data/`、SSH 私钥和日志；
- 不把 `3001`、`3101` 或 Codex app-server 直接暴露到公网；
- 保持 `HOST=127.0.0.1` 和 `CODEX_ALLOW_INSECURE_REMOTE=false`；
- Codex 审批默认使用 `on-request`，沙箱默认使用 `workspace-write`；
- VPS 是 HTTPS 终止点和转发信任边界，应保持独立、强口令和及时更新；
- 不要在同一线程上同时从桌面端和手机端写入。
