// Static landing page + pitch deck for https://clippings.edycu.dev/ (GitHub Pages).
// Build: npx vite build -c vite.site.config.ts  ·  Preview: npx vite preview -c vite.site.config.ts
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("./site"),
  base: "/",
  publicDir: here("./site/public"),
  build: {
    outDir: here("./dist-site"),
    emptyOutDir: true,
    rollupOptions: { input: { main: here("./site/index.html"), deck: here("./site/deck/index.html") } },
  },
  preview: { port: 4174, strictPort: true },
});
