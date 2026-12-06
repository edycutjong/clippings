// Static landing page + pitch deck for https://clippings.edycu.dev/ (GitHub Pages).
// Build: npx vite build -c vite.site.config.ts  ·  Preview: npx vite preview -c vite.site.config.ts
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("./site"),
  base: "/",
  appType: "mpa", // unknown paths 404 (as on GitHub Pages) instead of falling back to index.html
  publicDir: here("./site/public"),
  build: {
    outDir: here("./dist-site"),
    emptyOutDir: true,
    rollupOptions: { input: { main: here("./site/index.html"), deck: here("./site/deck/index.html"), notFound: here("./site/404.html"), terms: here("./site/terms/index.html"), privacy: here("./site/privacy/index.html"), judge: here("./site/judge/index.html") } },
  },
  preview: { port: 4174, strictPort: true },
  plugins: [
    {
      // `vite preview` answers unknown paths with an empty 404; GitHub Pages serves /404.html. Match Pages locally.
      name: "pages-404",
      configurePreviewServer(server) {
        return () => {
          server.middlewares.use((req, res, next) => {
            const path = decodeURIComponent((req.url ?? "/").split(/[?#]/)[0]!);
            const file = here(`./dist-site${path}`);
            if (existsSync(file) && !path.endsWith("/")) return next();
            if (existsSync(`${file.replace(/\/$/, "")}/index.html`)) return next();
            res.statusCode = 404;
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(readFileSync(here("./dist-site/404.html")));
          });
        };
      },
    },
  ],
});
