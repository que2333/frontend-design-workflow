import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Query account state without invoking a model or generating an image.
export function checkAgy(executable = "agy") {
  const result = spawnSync(executable, ["usage", "--json"], {
    encoding: "utf8",
    timeout: 25000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  });
  return classifyAgy(result);
}

export function classifyAgy(result) {
  if (result.error?.code === "ENOENT") {
    return { status: "missing", message: "未找到 agy，请安装 Antigravity CLI，再运行 agy 完成登录。" };
  }
  if (result.error) {
    return { status: "unknown", message: "agy 登录检查未完成，可运行 agy usage --json 重试。本次按工具受限规则继续设计。" };
  }

  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  if (/authentication required|not logged in|not logged into|unauthenticated|please (?:sign|log) in/i.test(output)) {
    return { status: "login_required", message: "Gemini 生图需要登录 Antigravity。请在终端运行 agy，完成 Google 账号登录。登录后可继续使用生图。" };
  }
  try {
    const envelope = JSON.parse(result.stdout);
    if (result.status === 0 && envelope.status === "SUCCESS") {
      return { status: "ready", message: "agy 已登录。" };
    }
  } catch {
    // Network failures and unexpected output do not establish login state.
  }
  return { status: "unknown", message: "暂时无法确认 agy 登录状态，可运行 agy usage --json 检查。本次按工具受限规则继续设计。" };
}

export function formatCheck(result, host) {
  if (!host) return result;
  if (result.status === "ready") return {};
  const message = `前端设计插件的 agy 检查结果：${result.message} 请向用户显示这个提示，继续完成可独立推进的设计工作。`;
  if (host === "antigravity") {
    return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
  }
  return {
    systemMessage: result.message,
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: message },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.argv.find((arg) => arg.startsWith("--host="))?.slice(7);
  console.log(JSON.stringify(formatCheck(checkAgy(), host)));
}
