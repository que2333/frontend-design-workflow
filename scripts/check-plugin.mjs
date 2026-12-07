import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { checkAgy } from "./check-agy.mjs";
import { postRpc } from "./stitch-transport.mjs";

const endpoint = "https://stitch.googleapis.com/mcp";

export function classifyStitch(status, body = "") {
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit|too many requests/i.test(body)) {
    return { status: "limited", message: "Stitch 返回额度或速率限制。按服务提示恢复后重新检查，本次自行完成版式。" };
  }
  if (status === 402 || /billing|payment required|billingNotEnabled/i.test(body)) {
    return { status: "billing_required", message: "Stitch 返回计费限制，请在服务端检查账号权益，本次跳过 Stitch。" };
  }
  if (/API_KEY_INVALID|API key not valid|invalid api key|API_KEY_EXPIRED/i.test(body)) {
    return { status: "invalid_key", message: "Stitch 拒绝了 API Key，请在当前宿主保存新的有效密钥后重新检查。" };
  }
  if (status === 401 || /UNAUTHENTICATED/i.test(body)) {
    return { status: "authentication_required", message: "Stitch 身份验证失败，请检查当前宿主使用的 Stitch API Key。" };
  }
  if (status === 403 || /permission[_ ]denied/i.test(body)) {
    return { status: "permission_denied", message: "Stitch 拒绝访问，请检查密钥限制、账号权限及服务可用区域。" };
  }
  if ([404, 405, 406, 415, 426].includes(status) || /unsupported.*protocol|protocol.*(?:unsupported|version)|method not found/i.test(body)) {
    return { status: "incompatible", message: "Stitch MCP 地址、协议或宿主版本不兼容，请更新宿主并核对官方 MCP 配置。" };
  }
  return { status: "service_error", message: "Stitch 未完成 MCP 检查。检查服务状态后重试，本次自行完成版式。" };
}

export function windowsUserKeyState() {
  if (process.platform !== "win32") return {};
  const command = "$saved = [Environment]::GetEnvironmentVariable('STITCH_API_KEY', 'User'); [pscustomobject]@{configured = -not [string]::IsNullOrWhiteSpace($saved); matches = ($saved -ceq $env:STITCH_API_KEY)} | ConvertTo-Json -Compress";
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf8", timeout: 3000, windowsHide: true,
  });
  try { return JSON.parse(result.stdout); } catch { return {}; }
}

export function resolveStitchKey(host, env = process.env, saved = {}) {
  if (host === "antigravity") {
    return { status: "host_verification_required", message: "Stitch 密钥由 Antigravity 插件变量保存。通过当前宿主的 Stitch MCP 调用 list_projects 验证，脚本无法读取宿主保存的变量。" };
  }
  const key = host === "claude" ? env.CLAUDE_PLUGIN_OPTION_STITCH_API_KEY : env.STITCH_API_KEY;
  if (host === "codex" && !key?.trim() && saved.configured && !saved.matches) {
    return { status: "restart_required", message: "Windows 用户环境中的 Stitch 密钥与当前进程不同。请完整退出 Codex 后重新打开，再检查连接。" };
  }
  if (!key?.trim() || /\$\{|\{\{/.test(key)) {
    if (host === "claude") return { status: "host_verification_required", message: "当前脚本未收到 Claude 插件密钥。请通过宿主的 Stitch MCP 验证，或在插件配置中设置 Stitch API Key。" };
    return { status: "missing_key", message: "当前进程未收到 STITCH_API_KEY。请在启动宿主的环境中配置自己的 Stitch 密钥，然后完整重启宿主。" };
  }
  return { key: key.trim() };
}

export async function checkStitch({ key, request = postRpc, env = process.env, timeoutMs = 12000 } = {}) {
  if (!key) return { status: "missing_key", message: "当前进程没有可用的 Stitch 密钥。" };
  const signal = AbortSignal.timeout(timeoutMs);
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "X-Goog-Api-Key": key };
  async function rpc(payload) {
    const response = await request({ endpoint, headers, payload, signal, env });
    if (response.status < 200 || response.status >= 300) throw classifyStitch(response.status, response.body);
    if (payload.id === undefined) return;
    let message;
    try { message = JSON.parse(response.body); } catch { throw classifyStitch(406); }
    if (message.error) throw classifyStitch(response.status, JSON.stringify(message.error));
    if (message.id !== payload.id || !message.result) throw classifyStitch(406);
    return { result: message.result, headers: response.headers };
  }
  try {
    const initialized = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "frontend-design-workflow-check", version: "1.2.0" },
    } });
    const protocol = initialized.result.protocolVersion;
    if (!["2024-11-05", "2025-03-26", "2025-06-18"].includes(protocol)) return classifyStitch(426);
    headers["MCP-Protocol-Version"] = protocol;
    const session = initialized.headers?.["mcp-session-id"];
    if (session) headers["Mcp-Session-Id"] = session;
    await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
    const listed = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    if (!listed.result.tools?.some((tool) => tool.name === "list_projects")) return classifyStitch(406);
    const probe = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_projects", arguments: {} } });
    if (probe.result.isError) return classifyStitch(200, JSON.stringify(probe.result.content));
    return { status: "ready", toolCount: listed.result.tools.length, message: "Stitch MCP 初始化、工具列表和只读授权验证通过。生成额度以实际调用结果为准。" };
  } catch (error) {
    if (error.status && error.message) return error;
    if (error.code === "PROXY_UNSUPPORTED") return { status: "proxy_unsupported", message: "当前代理协议无法用于诊断，请在宿主使用 HTTP 或 HTTPS 代理后重新检查。" };
    if (error.code === "PROXY_AUTH") return { status: "proxy_authentication_required", message: "代理服务器要求身份验证，请检查当前宿主的代理凭据。" };
    return { status: "network_error", message: "Stitch 检查遇到网络、代理、证书错误或超时。请检查当前宿主的网络环境，本次自行完成版式。" };
  }
}

export function summarize(checks) {
  const statuses = Object.values(checks).map((check) => check.status);
  if (statuses.every((status) => status === "ready")) return "ready";
  if (statuses.some((status) => ["limited", "billing_required"].includes(status))) return "limited";
  if (statuses.some((status) => ["missing", "missing_key", "login_required", "restart_required", "invalid_key", "authentication_required", "permission_denied", "unsupported_version"].includes(status))) return "setup_required";
  return "degraded";
}

export async function checkPlugin(host) {
  const runtime = Number(process.versions.node.split(".")[0]) >= 22
    ? { status: "ready", message: "Node.js 运行时可用。" }
    : { status: "unsupported_version", message: "诊断脚本需要 Node.js 22 或更新的受支持版本。" };
  const credentials = resolveStitchKey(host, process.env, host === "codex" ? windowsUserKeyState() : {});
  const agy = checkAgy();
  const stitch = credentials.key ? await checkStitch({ key: credentials.key }) : credentials;
  const checks = { runtime, agy, stitch };
  return { status: summarize(checks), checks, continueDesign: true };
}

export function formatPluginCheck(result, host) {
  if (!["claude", "antigravity"].includes(host)) return result;
  if (result.status === "ready") return {};
  const messages = Object.values(result.checks).filter((check) => check.status !== "ready").map((check) => check.message);
  const message = `前端设计插件检查。${messages.join(" ")} 首次发现需要用户操作时简短提示，状态没有变化时沿用当前会话结果。继续完成可独立推进的设计。`;
  if (host === "antigravity") return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
  return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: message } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.argv.find((arg) => arg.startsWith("--host="))?.slice(7);
  const result = await checkPlugin(host);
  console.log(JSON.stringify(process.argv.includes("--hook") ? formatPluginCheck(result, host) : result));
}
