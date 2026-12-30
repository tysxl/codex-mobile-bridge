# 相关开源项目评估

调研日期：2026-12-29。星标数为当天 GitHub API 数据，仅用于判断社区规模，不代表代码质量。

## 评估条件

- 运行在 Windows 本地电脑上，项目文件、终端、Git 都在本机；
- 使用 Codex 桌面端同源的 `codex app-server` 和第三方 `base_url` / DeepSeek 配置；
- 华为手机可通过浏览器/PWA 使用，不依赖 Google Play 或 ChatGPT App；
- 与现有其他 agent 服务完全隔离；
- 有基本的认证、设备配对、工作区限制和审批边界。

## 结论

本部署采用 **Ike-li/codex-mobile**（MIT）作为基础，而不是从零开发。它最贴合“Windows 本地 Codex + 自定义 DeepSeek gateway + 手机 PWA”这一组合。

| 项目 | 许可证 / 星标 | 匹配度 | 结论 |
|---|---:|---|---|
| [Ike-li/codex-mobile](https://github.com/Ike-li/codex-mobile) | MIT / 7 | Node 服务直接驱动 `codex app-server`；手机 PWA；明确支持自定义 `base_url` 和 API Key；有设备配对、限流、工作区白名单、审批、Diff、Web Push 和安全测试 | **采用并做 Windows 适配** |
| [slopus/happy](https://github.com/slopus/happy) | MIT / 25,227 | 成熟，手机 App + relay + 端到端加密；但主要面向 App Store/Google Play 和自有 relay/agent 体系，整体较重 | 借鉴 relay/配对，不直接采用 |
| [omnara-ai/omnara](https://github.com/omnara-ai/omnara) | Apache-2.0 / 3,525 | 自托管 Agent 平台，含云沙箱和语音；部署面远大于单机桌面 PWA | 不采用 |
| [z-siddiqi/zane](https://github.com/z-siddiqi/zane) | MIT / 50 | 手机 PWA、Passkey、Cloudflare Worker、无公网端口；但 Anchor 面向 macOS，依赖 Bun | 借鉴安全设计，不直接采用 |
| [pocket-works/codex-pocket](https://github.com/pocket-works/codex-pocket) | MIT / 2 | 功能丰富、协议测试认真；但主机端只支持 macOS/Linux | 借鉴交互，不直接采用 |
| [llampwall/godex](https://github.com/llampwall/godex) | 未声明 / 2 | Windows + Tailscale + PWA 方向接近；但无明确许可证，不能复制代码 | 仅参考思路 |
| [laiqian-tech/codex-web](https://github.com/laiqian-tech/codex-web) | 未声明 / 1 | 零依赖 Node 代理，但默认无鉴权，功能较简单 | 仅参考思路 |

## 为什么选 codex-mobile

1. **直接对接 Codex 原生 app-server**：不另起替代 Agent，也不解析终端文本；会话是 Codex 原生线程。
2. **明确支持第三方网关**：README 和代码都专门处理自定义 `base_url` / API Key。
3. **手机端是浏览器 PWA**：华为浏览器可直接使用并添加到桌面，不需要 Google Play。
4. **安全边界相对完整**：入册令牌、设备专属凭证、会话 Cookie、失败限流、Origin 白名单、HTTPS 强制、工作区白名单、审计日志、RPC 脱敏。
5. **MIT 许可证**：可合法修改、部署和私有化使用，只需保留原许可证和版权声明。

## 本副本的 Windows 修改

上游 CI 主要跑 Linux；本副本为提高 Windows 可用性做了以下适配：

- `doctor` 在 Windows 使用 `where.exe` 查找 `codex`；测试包装器使用 `file://` URL 传递 `--import`。
- Service Worker 资产路径按正斜杠归一，Windows 下也能正确返回 `Service-Worker-Allowed: /`。
- 修复 JSON 配置中的列表值（`CODEX_ALLOWED_ORIGINS`、`CODEX_TRUSTED_PROXY_IPS`）投影到 `process.env` 后的解析。
- `writeOwnerOnlyFile` 在 Windows 也采用临时文件 + 原子替换，持久化失败时会 fail-closed。
- Windows 下允许 `CODEX_BIN` / 协议检查使用 `.mjs`/`.cjs`/`.js` 脚本包装器（通过当前 Node 启动）。
- 增加 Windows 启动、登录自启、ACL 加固、公网 Origin 配置、SSH 反向隧道和配对二维码脚本。
- 增加 `pair-qr.js`，为反代 HTTPS 地址生成配对二维码，且不在终端输出完整 token。
- 测试夹具隔离本机生产 `codex.config.json`、系统临时目录的父级 Git 仓库以及 Windows/POSIX 路径与权限差异。
- 增加可选 Electron 桌面控制面板（`desktop/`）：状态面板、启动/停止 Bridge 与隧道、打开入口、复制地址、工作区编辑、日志查看和系统托盘；CLI 与计划任务模式保持不变。

## 验证情况

- 完整测试套件（Windows）：`1408` 通过、`0` 失败、`0` 跳过。
- `npm run lint`：通过。
- `node scripts/gates/check-import-boundaries.js`、`check-invariant-ids.js`：通过。
- `npm run protocol:check:installed`：对本机 `codex-cli 0.180.0-alpha.5.1` 的协议覆盖、通知字段、请求参数形状均通过。
- `npm run doctor`：配置、令牌、监听地址、Codex、工作区、状态目录、Schema Probe 通过；版本 pin、Windows POSIX 权限不可探测和已运行端口为已知提示。
- 实际运行：桌面控制面板可手动启动/停止 Bridge 与 SSH 隧道，本机 Bridge 和公网 HTTPS 均可访问；默认不安装登录自启计划任务。
