import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiPort = process.env.AGENTDECK_PORT ?? "4317";

export default defineConfig({
  root: "web",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
      "/healthz": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
  },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: { outDir: "../dist/web", emptyOutDir: true },
});
