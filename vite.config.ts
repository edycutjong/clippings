import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { devvit } from "@devvit/start/vite";

// Font preloads were measured and rejected in P4 (evidence/p4-lcp-2026-11-28.txt): they compete with the JS that gates
// /api/edition, so the front page's first paint comes later, not sooner.

export default defineConfig({
  plugins: [react(), devvit()],
  // never inline assets into the render-blocking CSS (the paper textures load after first paint; LCP is a text paint)
  build: { assetsInlineLimit: 0 },
  resolve: {
    alias: [
      { find: /^react-dom\/client$/, replacement: "preact/compat/client" },
      { find: /^react-dom$/, replacement: "preact/compat" },
      { find: /^react\/jsx-runtime$/, replacement: "preact/jsx-runtime" },
      { find: /^react\/jsx-dev-runtime$/, replacement: "preact/jsx-runtime" },
      { find: /^react$/, replacement: "preact/compat" },
    ],
  },
});
