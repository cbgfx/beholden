import type { Plugin, ProxyOptions } from "vite";

export function devProxy(port: number) {
  const mounts = ["/api", "/campaign-images", "/player-images", "/character-images",
    "/binder-mortal-images", "/binder-deity-images", "/ws"];
  const proxy: Record<string, ProxyOptions> = {};
  for (const mount of mounts) {
    proxy[mount] = {
      target: "http://localhost:" + port,
      ws: mount === "/ws",
      // Preserve the incoming Host for the server's same-origin check.
      configure(server) {
        server.on("error", () => {});
        if (mount === "/ws") server.on("proxyReqWs", (_req, _request, socket) => {
          socket.on("error", () => {});
        });
      },
    };
  }
  return proxy;
}

// Apply to both single-service and separately hosted production builds.
export function browserPolicy(): Plugin {
  let api = "", socket = "";
  return {
    name: "beholden-browser-policy",
    apply: "build",
    configResolved({ env }) {
      api = env.VITE_API_ORIGIN ? new URL(env.VITE_API_ORIGIN).origin : "";
      socket = env.VITE_WS_ORIGIN ? new URL(env.VITE_WS_ORIGIN).origin : api;
      socket = socket.replace(/^http/, "ws");
    },
    transformIndexHtml() {
      const content = [
        "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-src 'none'",
        "form-action 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
        "img-src 'self' blob: data: " + api, "connect-src 'self' " + api + " " + socket,
      ].join("; ");
      return [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content }, injectTo: "head-prepend" }];
    },
  };
}
