import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function findAgy(env = process.env, platform = process.platform) {
  const filename = platform === "win32" ? "agy.exe" : "agy";
  const directories = (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  if (platform === "win32" && env.LOCALAPPDATA) directories.push(join(env.LOCALAPPDATA, "agy", "bin"));
  if (platform !== "win32") directories.push(join(homedir(), ".local", "bin"));
  return directories.map((directory) => join(directory.replace(/^"|"$/g, ""), filename))
    .find((candidate) => existsSync(candidate)) ?? filename;
}

export function checkAgy(executable = findAgy()) {
  const result = spawnSync(executable, ["usage", "--json"], {
    encoding: "utf8",
    timeout: 25000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  });
  const classified = classifyAgy(result);
  if (classified.status !== "missing") classified.executable = executable;
  return classified;
}

export function classifyAgy(result) {
  if (result.error?.code === "ENOENT") {
    return { status: "missing", message: "未找到 agy，请安装 Antigravity CLI，再运行 agy 完成登录。" };
  }
  if (result.error?.code === "ETIMEDOUT") {
    return { status: "network_error", message: "agy 账号查询超时。请检查网络、代理和 CLI 状态，本次跳过生图。" };
  }
  if (result.error) {
    return { status: "unknown", message: "agy 登录检查未完成，可运行 agy usage --json 重试。本次按工具受限规则继续设计。" };
  }

  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  try {
    const envelope = JSON.parse(result.stdout);
    if (result.status === 0 && envelope.status === "SUCCESS") {
      return { status: "ready", message: "agy 账号查询成功，生图权限与额度以实际调用为准。" };
    }
  } catch {}
  if (/unknown (?:command|option)|unrecognized (?:command|option)/i.test(output)) {
    return { status: "unsupported_version", message: "当前 agy 不支持账号检查命令，请更新 Antigravity CLI 后重新检查。" };
  }
  if (/authentication[_ ]required|login_required|not_logged_in|not logged in|not logged into|unauthenticated|please (?:sign|log) in|(?:token|credentials?) expired/i.test(output)) {
    return { status: "login_required", message: "Gemini 生图需要登录 Antigravity。请在终端运行 agy，完成 Google 账号登录。登录后可继续使用生图。" };
  }
  if (/quota|resource_exhausted|rate.?limit|too many requests|billing|payment required/i.test(output)) {
    return { status: "limited", message: "agy 返回额度、速率或计费限制。按服务提示恢复后再试，本次跳过生图。" };
  }
  if (/enotfound|econnrefused|econnreset|etimedout|fetch failed|network|certificate/i.test(output)) {
    return { status: "network_error", message: "agy 账号检查遇到网络或证书错误，请检查当前宿主的网络和代理设置。本次跳过生图。" };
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
