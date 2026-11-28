import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { devvit } from "@devvit/start/vite";

// Font preloads were measured and rejected in P4: preloading all eight faces → LCP 3008 ms, only the LCP face (Newsreader 600
// italic) → ~2750 ms, none → ~2575 ms (local preview, Lighthouse mobile sim). They compete with the JS that gates /api/edition.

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
