import http from "node:http";
import https from "node:https";
import tls from "node:tls";

export function proxyFor(target, env = process.env) {
  const exclusions = (env.no_proxy ?? env.NO_PROXY ?? "").split(",");
  const port = target.port || "443";
  const bypass = exclusions.some((entry) => {
    const rule = entry.trim().toLowerCase();
    if (!rule) return false;
    if (rule === "*") return true;
    const [hostname, rulePort] = rule.replace(/^\*?\./, "").split(":");
    return (!rulePort || rulePort === port) &&
      (target.hostname === hostname || target.hostname.endsWith(`.${hostname}`));
  });
  if (bypass) return undefined;
  const configured = env.https_proxy ?? env.HTTPS_PROXY ?? env.http_proxy ?? env.HTTP_PROXY ?? env.ALL_PROXY ?? env.all_proxy;
  if (!configured) return undefined;
  const proxy = new URL(configured);
  if (!["http:", "https:"].includes(proxy.protocol)) throw Object.assign(new Error(), { code: "PROXY_UNSUPPORTED" });
  return proxy;
}

function tunnelAgent(target, proxy, signal) {
  const agent = new https.Agent({ keepAlive: false });
  agent.createConnection = (_options, callback) => {
    const headers = { Host: target.host };
    if (proxy.username || proxy.password) {
      const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
      headers["Proxy-Authorization"] = `Basic ${Buffer.from(credentials).toString("base64")}`;
    }
    const transport = proxy.protocol === "https:" ? https : http;
    const connect = transport.request(proxy, {
      method: "CONNECT", path: `${target.hostname}:${target.port || 443}`, headers, signal, agent: false,
    });
    connect.once("error", callback);
    connect.once("connect", (response, socket, head) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        callback(Object.assign(new Error(), { code: response.statusCode === 407 ? "PROXY_AUTH" : "PROXY_CONNECT" }));
        return;
      }
      if (head.length) socket.unshift(head);
      const secure = tls.connect({ socket, servername: target.hostname });
      const abort = () => secure.destroy(Object.assign(new Error(), { code: "ABORT_ERR" }));
      signal.addEventListener("abort", abort, { once: true });
      secure.once("close", () => signal.removeEventListener("abort", abort));
      secure.once("error", callback);
      secure.once("secureConnect", () => {
        secure.removeListener("error", callback);
        callback(null, secure);
      });
    });
    connect.end();
  };
  return agent;
}

export function parseEventStream(text, id) {
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart()).join("\n");
    if (!data) continue;
    try {
      const message = JSON.parse(data);
      if (message.id === id) return message;
    } catch {}
  }
}

export async function postRpc({ endpoint, headers, payload, signal, env = process.env }) {
  const target = new URL(endpoint);
  if (target.protocol !== "https:") throw Object.assign(new Error(), { code: "HTTPS_REQUIRED" });
  const proxy = proxyFor(target, env);
  const agent = proxy ? tunnelAgent(target, proxy, signal) : new https.Agent({ keepAlive: false });
  try {
    return await new Promise((resolve, reject) => {
      const request = https.request(target, {
        method: "POST", headers, signal, agent,
      }, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("error", reject);
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > 5 * 1024 * 1024) {
            request.destroy(Object.assign(new Error(), { code: "RESPONSE_TOO_LARGE" }));
            return;
          }
          if (response.statusCode === 200 && response.headers["content-type"]?.includes("text/event-stream")) {
            const message = parseEventStream(body, payload.id);
            if (message) {
              resolve({ status: response.statusCode, headers: response.headers, body: JSON.stringify(message) });
              response.destroy();
            }
          }
        });
        response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body }));
      });
      request.once("error", reject);
      request.end(JSON.stringify(payload));
    });
  } finally {
    agent.destroy();
  }
}
