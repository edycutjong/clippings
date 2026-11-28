// ESLint flat config: typescript-eslint recommended + React hooks rules for the webview.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist/**", "dist-site/**", "coverage/**", "node_modules/**", "playwright-report/**", "test-results/**", ".lighthouseci/**", "site/public/**", "docs/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,js,mjs,cjs}"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ["src/client/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    // Classic hooks rules. The React Compiler rules in eslint-plugin-react-hooks v7 (refs, purity, set-state-in-effect,
    // use-memo, ...) are left off: this webview runs on Preact compat without the compiler, and it relies on the
    // documented latest-ref and fetch-on-mount patterns those rules flag.
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
);
