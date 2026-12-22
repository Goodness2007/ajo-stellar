import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The app imports ../deployments/testnet.json (written by scripts/demo.sh).
  server: { fs: { allow: [".."] } },
});
