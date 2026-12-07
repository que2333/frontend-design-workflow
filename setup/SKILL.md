---
name: frontend-design-setup
description: 前端设计插件首次安装、授权变更或连接失败时，检查运行环境、Stitch MCP 和 agy 登录并引导恢复。
---

## 检查当前宿主

从本文件所在目录向上一级定位插件根目录，使用绝对路径执行 `node <插件根目录>/scripts/check-plugin.mjs --host=codex`。Claude Code 使用 `--host=claude`，Antigravity 使用 `--host=antigravity`。命令中的路径用当前安装位置替换，包含空格时作为完整参数传入。脚本只查询账号状态、执行 MCP 初始化、工具列表及 `list_projects` 只读授权验证，不生成设计或图片，不保存密钥、项目列表或诊断文件。

读取 `checks` 中各项状态和 `message`。`ready` 表示该项检查通过，`setup_required` 表示需要安装、配置或登录，`limited` 表示服务返回额度或计费限制，`degraded` 表示能力未确认或暂不可用。`continueDesign` 为 true 时，继续主 Skill 中可独立实现的设计任务。

`node` 命令无法启动时，提示安装受支持的 Node.js 22 或更新版本，按工具受限规则继续设计。仅支持 Skill 的客户端沿用主 Skill 中的独立检查入口。

## 授权只在需要时引导

- **Codex** 使用启动宿主时继承的 `STITCH_API_KEY`。引导用户在 Stitch 的 Settings → API Keys 获取自己的密钥，在本机启动环境中设置。Windows 可通过系统的用户环境变量界面保存，macOS / Linux 在启动 Codex 的环境中设置。配置或变更后完整退出并重开 Codex。`restart_required` 表示 Windows 保存的用户变量和当前进程不同，单纯重新连接无法让旧进程获取新变量。
- **Claude Code** 使用插件的敏感配置 `stitch_api_key`，在插件启用或配置界面输入。密钥由宿主安全存储并跨插件更新复用。钩子可从 `CLAUDE_PLUGIN_OPTION_STITCH_API_KEY` 读取，普通工具进程未收到此变量时以宿主 MCP 的实际调用验证。
- **Antigravity** 使用插件的 `STITCH_API_KEY` 变量。进入 Customizations → Installed，启用前端设计工作流并在设置对话框填写。CLI 中可进入 `/plugin` 的 Installed 页并按空格启用。插件变量只保证替换进 MCP 配置，钩子未收到变量时返回 `host_verification_required`，随后通过宿主 MCP 验证。不要据此声称密钥缺失或让用户重新填写。
- **agy** 与 Stitch 分别授权。`login_required` 时请用户在交互终端运行 `agy` 完成 Google 账号登录。脚本返回 `executable` 且裸命令不可用时，用该路径启动，例如 PowerShell 的 `& '<返回的路径>'`。`missing` 时提供 [Antigravity CLI 官方安装入口](https://antigravity.google/docs/install/?tab=cli)。安装后检查 PATH 或使用安装器给出的绝对路径。登录需要用户操作，已有设计任务继续推进。

密钥通过宿主的配置入口输入，不要求用户发在聊天中，不写入插件文件、项目文件、命令行参数或 Git。沿用已经完成的授权，插件升级保持宿主中的配置。不要自行修改宿主全局配置、代理或安装额外插件。

## 验证宿主中的实际连接

脚本显示 Stitch 可用后，或返回 `host_verification_required` 时，通过宿主发现 Stitch MCP，执行一次只读 `list_projects`。此调用同时验证宿主已加载插件、替换凭据并连通服务。只报告是否通过，不复制项目列表到交付中。宿主支持延迟工具发现时先检索工具。单独脚本成功不代表宿主已加载 MCP，工具缺失时核对插件已启用和宿主支持的版本，再重新启动宿主检查。

验证 `agy usage --json` 成功只说明账号查询成功，生图能力和免费额度以实际 `generate_image` 调用为准。首次检查不额外消耗生成额度。

## 按原因恢复

`invalid_key` / `authentication_required` 时检查当前宿主实际使用的凭据。`permission_denied` 时检查账号、密钥限制和区域。`network_error` 时检查当前宿主的网络、代理、证书或超时。`proxy_authentication_required` 时检查代理授权。`incompatible` / `unsupported_version` 时更新对应宿主或 CLI 并核对官方配置。`limited` / `billing_required` 时跳过受限工具，按服务提示恢复后再检查。

用户要求重新检查、授权发生变化或实际工具调用失败时再检查受影响的能力。同一会话里状态未变时沿用结果，避免反复提示登录或重试。受阻时简短说明真实原因，Stitch 受限则自行完成版式，生图受限则复用项目素材、使用 CSS 渐变或省略装饰性背景。
