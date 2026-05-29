import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const BACKEND = "http://127.0.0.1:5000";

const proxyEntry = (extra = {}) => ({
  target: BACKEND,
  changeOrigin: true,
  secure: false,
  ...extra,
});

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.js"],
  },
  server: {
    port: 3000,
    strictPort: false,
    open: true,
    proxy: {
      "/wards":      proxyEntry(),
      "/predict":    proxyEntry(),
      "/alerts":     proxyEntry(),
      "/auth":       proxyEntry(),
      "/sensors":    proxyEntry(),
      "/evacuation": proxyEntry(),
      "/forecast":   proxyEntry(),
      "/anomalies":  proxyEntry(),
      "/flood-spread": proxyEntry(),
      "/admin":      proxyEntry(),
      // SSE stream — disable buffering so events arrive instantly
      "/iot": proxyEntry({
        ws: false,
        proxyTimeout: 0,      // no timeout — SSE is a long-lived connection
        timeout: 0,           // no socket timeout
        selfHandleResponse: false, // let Vite pass through SSE chunks immediately
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("Accept", "text/event-stream");
            // Disable compression so SSE chunks aren't buffered
            proxyReq.setHeader("Accept-Encoding", "identity");
          });
          proxy.on("proxyRes", (proxyRes) => {
            // Force no-cache headers so browser doesn't buffer SSE
            proxyRes.headers["cache-control"] = "no-cache";
            proxyRes.headers["x-accel-buffering"] = "no";
          });
          // Suppress ECONNRESET noise — these are normal when browser closes SSE tab
          proxy.on("error", (err) => {
            if (err.code === "ECONNRESET" || err.code === "ECONNREFUSED") return;
            console.error("[proxy error]", err.message);
          });
        },
      }),
    },
  },
});
