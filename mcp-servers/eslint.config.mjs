// Flat config (ESLint 9+). Ported 1:1 from the previous .eslintrc.json:
//   env: { node, es2022 }, parserOptions: { ecmaVersion: 2023, sourceType: module }
//   extends: ["eslint:recommended"]
//   rules: no-unused-vars (warn), no-console off, no-empty (warn, allowEmptyCatch)
import js from "@eslint/js";
import globals from "globals";

export default [
  {
    // node_modules is ignored by default in flat config; kept explicit for clarity.
    ignores: ["**/node_modules/**"],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-console": "off",
      "no-empty": ["warn", { allowEmptyCatch: true }],
    },
  },
];
