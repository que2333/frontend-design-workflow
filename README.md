# frontend-design-workflow

通用前端设计 Skill，涵盖页面构图、视觉素材、React 组件和交互验收。同一份 [Skill](skills/frontend-design-workflow/SKILL.md) 可供不同客户端使用。

## 安装 Skill 和 Stitch MCP

使用支持插件的客户端安装完整插件，客户端会一并加载随包提供的 Stitch MCP。首次授权使用自己的 [Stitch API Key](https://stitch.withgoogle.com/)，在 Stitch 的 **Settings → API Keys** 获取。

### Antigravity

下载并解压仓库。在解压后的仓库根目录运行 `agy plugin install .`，然后在「插件 → 已安装」启用「前端设计工作流」，按提示填入 Stitch API Key。

### Codex

先在启动 Codex 的环境中设置 `STITCH_API_KEY`，再运行以下命令安装插件。设置环境变量后，重启已经打开的 Codex 客户端。

```sh
codex plugin marketplace add que2333/frontend-design-workflow
codex plugin add frontend-design-workflow@frontend-design-workflow
```

### Claude Code

在 Claude Code 会话中运行以下命令，并按首次启用提示填入 Stitch API Key。

```text
/plugin marketplace add que2333/frontend-design-workflow
/plugin install frontend-design-workflow@frontend-design-workflow
```

### 其他 Skill 客户端

导入 [skills/frontend-design-workflow](skills/frontend-design-workflow) 目录。若客户端只导入 Agent Skill，MCP 由客户端管理，可按照 [Stitch MCP 官方配置](https://stitch.withgoogle.com/docs/mcp/setup/) 接入一次。

## Gemini 生图

生图时调用本机的 [Antigravity CLI（agy）](https://antigravity.google/docs/getting-started/?tab=cli)，使用已登录的 Google 账号。CLI 或 Stitch 缺少授权或额度时，Skill 会跳过对应工具并继续实现。
