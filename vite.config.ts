import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  preview: { proxy: { "/api": "http://127.0.0.1:8000" } },
  server: {
    host: "127.0.0.1",
    fs: { deny: ["**/.env*", "**/*.{crt,pem}", "**/.git/**", "**/.local/**", "**/backend/**"] },
    proxy: { "/api": "http://127.0.0.1:8000" },
    port: 5173,
  },
});
