import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyAgy, findAgy } from "./check-agy.mjs";
import { checkStitch, classifyStitch, resolveStitchKey } from "./check-plugin.mjs";
import { parseEventStream, proxyFor, postRpc } from "./stitch-transport.mjs";

test("缺少密钥、旧进程环境和宿主专用凭据分别处理", () => {
  assert.equal(resolveStitchKey("codex", {}).status, "missing_key");
  assert.equal(resolveStitchKey("codex", {}, { configured: true, matches: false }).status, "restart_required");
  assert.equal(resolveStitchKey("codex", { STITCH_API_KEY: "process-override" }, { configured: true, matches: false }).key, "process-override");
  assert.equal(resolveStitchKey("codex", { STITCH_API_KEY: "${STITCH_API_KEY}" }).status, "missing_key");
  assert.equal(resolveStitchKey("antigravity", { STITCH_API_KEY: "other-host-key" }).status, "host_verification_required");
  assert.equal(resolveStitchKey("claude", {}).status, "host_verification_required");
  assert.equal(resolveStitchKey("claude", { CLAUDE_PLUGIN_OPTION_STITCH_API_KEY: "test-only" }).key, "test-only");
});

test("服务返回的认证、权限、额度、计费和协议错误各有恢复状态", () => {
  assert.equal(classifyStitch(400, "API_KEY_INVALID").status, "invalid_key");
  assert.equal(classifyStitch(401).status, "authentication_required");
  assert.equal(classifyStitch(403).status, "permission_denied");
  assert.equal(classifyStitch(403, "RESOURCE_EXHAUSTED").status, "limited");
  assert.equal(classifyStitch(429).status, "limited");
  assert.equal(classifyStitch(402).status, "billing_required");
  assert.equal(classifyStitch(200, "Method not found").status, "incompatible");
});

test("MCP 初始化、通知、工具列表和只读授权检查使用协商的协议及会话", async () => {
  const methods = [];
  const result = await checkStitch({ key: "test-only", request: async ({ payload, headers }) => {
    methods.push(payload.method);
    if (payload.method === "initialize") return {
      status: 200, headers: { "mcp-session-id": "test-session" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26" } }),
    };
    assert.equal(headers["Mcp-Session-Id"], "test-session");
    assert.equal(headers["MCP-Protocol-Version"], "2025-03-26");
    if (payload.method === "notifications/initialized") return { status: 202, headers: {}, body: "" };
    if (payload.method === "tools/call") {
      assert.deepEqual(payload.params, { name: "list_projects", arguments: {} });
      return { status: 200, headers: {}, body: JSON.stringify({ jsonrpc: "2.0", id: 3, result: { content: [] } }) };
    }
    return { status: 200, headers: {}, body: JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "list_projects" }] } }) };
  } });
  assert.equal(result.status, "ready");
  assert.equal(result.toolCount, 1);
  assert.deepEqual(methods, ["initialize", "notifications/initialized", "tools/list", "tools/call"]);
  assert.ok(!JSON.stringify(result).includes("test-only"));
});

test("网络和 JSON-RPC 错误不会被当作检查成功或输出凭据", async () => {
  const failed = await checkStitch({ key: "test-only", request: async () => { throw new Error("test-only"); } });
  assert.equal(failed.status, "network_error");
  assert.ok(!JSON.stringify(failed).includes("test-only"));
  const limited = await checkStitch({ key: "test-only", request: async () => ({ status: 200,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: 429, message: "RESOURCE_EXHAUSTED" } }),
  }) });
  assert.equal(limited.status, "limited");
  const malformed = await checkStitch({ key: "test-only", request: async () => ({ status: 200, body: "<html>proxy login</html>" }) });
  assert.equal(malformed.status, "incompatible");
});

test("SSE 忽略通知和未完整的消息并匹配请求 id", () => {
  const text = ': ping\n\ndata: {"method":"notifications/message"}\n\nevent: message\ndata: {"id":2,"result":{"tools":[]}}\n\n';
  assert.deepEqual(parseEventStream(text, 2), { id: 2, result: { tools: [] } });
  assert.equal(parseEventStream('data: {"id":2,', 2), undefined);
});

test("代理遵守环境变量和精确域名后缀边界", () => {
  const target = new URL("https://stitch.googleapis.com/mcp");
  const env = { HTTPS_PROXY: "http://proxy.example:8080", NO_PROXY: "localhost,.googleapis.com" };
  assert.equal(proxyFor(target, env), undefined);
  assert.equal(proxyFor(new URL("https://notgoogleapis.com"), env).hostname, "proxy.example");
  assert.equal(proxyFor(target, { ...env, NO_PROXY: "*" }), undefined);
  assert.equal(proxyFor(target, { https_proxy: env.HTTPS_PROXY }).hostname, "proxy.example");
  assert.throws(() => proxyFor(target, { HTTPS_PROXY: "socks5://proxy.example" }), { code: "PROXY_UNSUPPORTED" });
});

test("代理不可达和代理协议不兼容能返回错误", async () => {
  const args = { endpoint: "https://stitch.googleapis.com/mcp", headers: {}, payload: { id: 1 }, signal: AbortSignal.timeout(300) };
  await assert.rejects(postRpc({ ...args, env: { HTTPS_PROXY: "http://127.0.0.1:1" } }));
  await assert.rejects(postRpc({ ...args, env: { HTTPS_PROXY: "socks5://127.0.0.1:1" } }), { code: "PROXY_UNSUPPORTED" });
});

test("代理身份验证失败和无响应能被真实传输层识别", async () => {
  const sockets = new Set();
  const server = createServer();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  let requireLogin = true;
  server.on("connect", (_request, socket) => {
    if (requireLogin) socket.end("HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n");
  });
  await new Promise((accept) => server.listen(0, "127.0.0.1", accept));
  const env = { HTTPS_PROXY: `http://127.0.0.1:${server.address().port}` };
  try {
    const denied = await checkStitch({ key: "test-only", env, timeoutMs: 1000 });
    assert.equal(denied.status, "proxy_authentication_required");
    requireLogin = false;
    const expired = await checkStitch({ key: "test-only", env, timeoutMs: 100 });
    assert.equal(expired.status, "network_error");
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((accept) => server.close(accept));
  }
});

test("MCP 可以加载工具但拒绝真实调用时不能判定授权成功", async () => {
  const result = await checkStitch({ key: "test-only", request: async ({ payload }) => {
    let response = {};
    if (payload.method === "initialize") response = { protocolVersion: "2025-03-26" };
    if (payload.method === "tools/list") response = { tools: [{ name: "list_projects" }] };
    if (payload.method === "tools/call") response = { isError: true, content: [{ type: "text", text: "PERMISSION_DENIED" }] };
    return { status: 200, headers: {}, body: JSON.stringify({ jsonrpc: "2.0", id: payload.id, result: response }) };
  } });
  assert.equal(result.status, "permission_denied");
});

test("agy 状态区分未安装、未登录、限额、网络和成功", () => {
  assert.equal(classifyAgy({ error: { code: "ENOENT" } }).status, "missing");
  assert.equal(classifyAgy({ status: 1, stderr: "Authentication required" }).status, "login_required");
  assert.equal(classifyAgy({ status: 1, stderr: "RESOURCE_EXHAUSTED" }).status, "limited");
  assert.equal(classifyAgy({ status: 1, stderr: "ECONNREFUSED" }).status, "network_error");
  assert.equal(classifyAgy({ status: 1, stderr: "unknown command usage" }).status, "unsupported_version");
  assert.equal(classifyAgy({ status: 0, stdout: '{"status":"SUCCESS"}' }).status, "ready");
  assert.equal(classifyAgy({ status: 0, stdout: '{"status":"SUCCESS","data":{"quota":0.5}}' }).status, "ready");
  assert.equal(classifyAgy({ error: { code: "ETIMEDOUT" } }).status, "network_error");
  assert.equal(classifyAgy({ status: 0, stdout: "unexpected" }).status, "unknown");
});

test("Windows 未刷新 PATH 时仍能定位标准用户安装目录", () => {
  const directory = mkdtempSync(join(tmpdir(), "fdw-agy-test-"));
  try {
    const bin = join(directory, "agy", "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "agy.exe"), "");
    assert.equal(findAgy({ PATH: "", LOCALAPPDATA: directory }, "win32"), join(bin, "agy.exe"));
  } finally {
    const target = relative(resolve(tmpdir()), resolve(directory));
    assert.ok(target.startsWith("fdw-agy-test-") && !target.startsWith("..") && !isAbsolute(target));
    rmSync(directory, { recursive: true, force: true });
  }
});

test("插件包没有注册自动诊断，旧版启动命令也不注入结果", () => {
  const readConfig = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  assert.deepEqual(readConfig("../hooks.json"), {});
  assert.equal(readConfig("../.claude-plugin/plugin.json").hooks, undefined);
  assert.equal(readConfig("../.codex-plugin/plugin.json").extensions?.["com.openai"]?.onboardingSkill, undefined);

  const scriptPath = fileURLToPath(new URL("./check-plugin.mjs", import.meta.url));
  const output = execFileSync(process.execPath, [scriptPath, "--host=antigravity", "--hook"], {
    encoding: "utf8", timeout: 3000, env: {},
  });
  assert.deepEqual(JSON.parse(output), {});
});
