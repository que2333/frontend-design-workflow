---
name: frontend-design-setup
description: 首次安装前端设计插件时检查 agy 登录并提示用户完成必要的登录。
---

运行本插件的 `scripts/check-agy.mjs`，使用 `node` 执行。读取返回的 `status`。

- `ready` 表示 agy 已登录，完成设置。
- `login_required` 时向用户显示返回的登录提示，请用户在终端运行 `agy` 完成 Google 账号登录。
- `missing` 时提示安装 Antigravity CLI，再运行 `agy` 登录。
- `unknown` 时说明暂时无法确认登录状态，给出 `agy usage --json` 检查命令。

检查只读取账号状态。用户完成登录后可重新运行检查。已有设计任务时，按照主 Skill 的工具受限规则继续实现。
