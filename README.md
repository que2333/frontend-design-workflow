# 前端设计工作流插件

通用前端设计插件，包含手动调用的设计 Skill、Google Stitch MCP 和按需连接诊断。使用 Stitch 规划版式，通过 Antigravity CLI 调用 Gemini 生图，按项目场景组合 shadcn/ui、React Bits、Lucide、Recharts 和 Motion，直接交付项目中的界面与交互。

## 安装和授权

需要支持插件的宿主。诊断脚本需要 Node.js 22 或更新的受支持版本，Gemini 生图需要安装 Antigravity CLI 并登录自己的 Google 账号。Stitch 与 agy 分别授权。Stitch API Key 在 Stitch 的 Settings → API Keys 获取并保存到对应宿主中。[Stitch](https://stitch.withgoogle.com/) · [Node.js](https://nodejs.org/) · [Antigravity CLI 安装](https://antigravity.google/docs/install/?tab=cli)

### Antigravity

在终端运行以下命令，也可下载仓库后运行 `agy plugin install .`。

```sh
agy plugin install https://github.com/que2333/frontend-design-workflow
```

进入 Customizations → Installed，启用「前端设计工作流」并填写 Stitch API Key。CLI 可在 `/plugin` 的 Installed 页按空格启用并配置。宿主会保存插件变量，包含必填变量的插件在完成配置前保持禁用。插件沿用已有的 `fdw` 标识，升级时继续使用原插件的配置。[Antigravity 插件与配置说明](https://antigravity.google/docs/plugins?tab=cli)

### Codex

在终端运行以下命令。

```sh
codex plugin marketplace add que2333/frontend-design-workflow
codex plugin add frontend-design-workflow@frontend-design-workflow
```

在启动 Codex 的环境中设置自己的 `STITCH_API_KEY`。Windows 推荐使用系统的用户环境变量界面，macOS / Linux 在启动宿主的环境中设置。保存后完整退出所有 Codex 窗口和进程，再打开新会话。已经启动的进程会继续使用旧环境，单击重新连接无法取得后来保存的变量。

### Claude Code

在 Claude Code 会话中运行以下命令，按插件启用提示填入自己的 Stitch API Key。插件使用敏感配置 `stitch_api_key`，凭据保存在宿主的安全存储中。使用支持插件 `userConfig` 的当前版本，可通过 `claude plugin validate` 检查宿主兼容性。

```text
/plugin marketplace add que2333/frontend-design-workflow
/plugin install frontend-design-workflow@frontend-design-workflow
```

### 其他 Skill 客户端

可单独导入 [设计 Skill](skills/frontend-design-workflow)，MCP 需要由相应宿主管理。仅支持 Skill 的客户端无法自动加载其他宿主的插件配置。需要 Stitch 时按其官方文档接入一次，已有入口可直接复用。单独导入时完整复制该 Skill 目录即可。[Stitch MCP 接入](https://stitch.withgoogle.com/docs/mcp/setup/)

## 主动调用与连接检查

在 Antigravity 输入 `/frontend-design-workflow`，在 Codex 选择 `$frontend-design-workflow`，在 Claude Code 输入 `/frontend-design-workflow:frontend-design-workflow`。调用后附上设计任务，或附上「检查授权和连接」只运行诊断。普通会话无需执行插件的设计流程或登录检查。随插件安装的 Stitch MCP 仍由宿主管理并可独立显示在工具列表里。[Antigravity MCP 加载说明](https://antigravity.google/docs/mcp/#tool-loading-lazy-vs-eager)

只有用到时才检查对应工具。Stitch 通过当前宿主的 MCP 执行只读 `list_projects`，agy 在需要生图时检查登录。只导入 Skill 的客户端，按其支持的手动调用方式触发。

诊断也可从插件根目录手动运行。将 `--host=codex` 按实际客户端改为 `--host=claude` 或 `--host=antigravity`。

```sh
node scripts/check-plugin.mjs --host=codex
```

脚本查询 agy 账号状态，并在收到密钥时验证 Stitch MCP 初始化、工具列表及 `list_projects` 只读调用。输出按能力分别列出状态，不保存密钥、项目列表、诊断文件或账号信息。脚本不能读取 Antigravity 保存的插件变量，普通 Claude 工具进程也可能收不到敏感配置，此时输出 `host_verification_required`，由宿主 MCP 实际调用确认。

| 检查结果 | 处理方式 |
| --- | --- |
| `ready` | 检查通过，可继续使用。生成权限与额度在实际调用时确认。 |
| `missing` / `login_required` | 安装 agy 或运行 `agy`，在交互终端完成 Google 账号登录。 |
| `missing_key` / `restart_required` | 配置当前宿主的密钥，或完整退出并重新启动 Codex。 |
| `invalid_key` / `authentication_required` | 在当前宿主更新有效的 Stitch API Key。 |
| `permission_denied` | 检查密钥限制、账号权限和服务可用区域。 |
| `network_error` / `proxy_authentication_required` | 检查当前宿主的网络、代理、证书和代理授权。 |
| `incompatible` / `unsupported_version` | 更新对应宿主或 CLI，核对官方 MCP 配置。 |
| `limited` / `billing_required` | 跳过当前受限工具，按服务提示恢复后重新检查。 |
| `host_verification_required` | 用宿主实际加载的 Stitch MCP 验证连接。 |

诊断读取当前进程的 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY` 及 `NO_PROXY`，兼容对应的小写变量。HTTP(S) 代理可用于检查，SOCKS 代理会返回 `proxy_unsupported`。不同宿主的网络栈可能不同，最终以宿主实际 MCP 调用为准。

agy 安装后若裸命令不可用，Windows 诊断会尝试安装器约定的用户目录，并返回找到的可执行路径。可用该路径启动登录，也可在 PATH 中加入安装器给出的目录，再重开终端。

## 更新和配置保留

密钥由宿主配置或启动环境保存，Google 登录由 agy 管理。插件文件只包含配置引用，不包含个人凭据、用户名、固定安装路径或代理端口。更新保持相同的插件标识和配置字段，沿用已保存的授权。卸载时的凭据保留行为由宿主管理。

Codex 从 Git 市场更新后重新安装同名插件即可获取新版本。

```sh
codex plugin marketplace upgrade frontend-design-workflow
codex plugin add frontend-design-workflow@frontend-design-workflow
```

其他宿主使用其插件更新入口。用户明确要求、授权变更或调用失败时再检查，同一设计会话内沿用已确认结果。

在 Antigravity 手动覆盖更新时，使用新版的空 `hooks.json` 替换旧文件，清除旧版会话启动钩子。重启 App 并开启新会话后使用新配置。

## 工具受限与素材处理

Stitch 或 Gemini 生图缺少授权、额度不足、速率受限、网络不可达或遇到计费限制时，跳过受阻能力并继续设计。Stitch 受限时自行完成版式。生图受限时优先复用项目素材，也可以使用 CSS 渐变或省略装饰性背景。免费账号的可用能力与配额以服务实际返回为准。

采用的图片放进项目既有资产目录并验证引用和渲染，再从 agy 返回的源路径逐文件删除原图。未采用的本次生成图片和临时中间文件也会清理。最终保留项目实际使用的素材。

## 开发验证

测试覆盖缺少凭据、旧进程环境、错误密钥、额度限制、网络失败、JSON / SSE 响应和代理选择，均使用本地模拟响应。

```sh
node --test scripts/check-plugin.test.mjs
agy plugin validate . --json
git diff --check
```

使用当前 Claude Code 时可补充运行 `claude plugin validate . --strict`。Antigravity 的严格检查可能对跨宿主仓库中的 `.codex-plugin` 和 `.claude-plugin` 发出提示，普通检查仍应通过。[Antigravity 插件开发](https://antigravity.google/docs/build-plugins) · [Claude 插件配置](https://code.claude.com/docs/en/plugins-reference)
