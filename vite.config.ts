import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { devvit } from "@devvit/start/vite";

// The webview's cold start is the judged first impression (Lighthouse LCP in /shipcheck). react-dom is ~80% of the client bundle,
// so the client aliases React to preact/compat (same hooks API, ~10x smaller). Types still come from @types/react.
export default defineConfig({
  plugins: [react(), devvit()],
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
