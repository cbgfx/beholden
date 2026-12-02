const tsParser = require("@typescript-eslint/parser");
const tsPlugin = require("@typescript-eslint/eslint-plugin");
const reactHooks = require("eslint-plugin-react-hooks");

module.exports = [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.turbo/**",
      "**/.cache/**",
      "**/*.d.ts",
      ".eslintcache",
    ],
  },
  {
    files: ["server/src/**/*.{ts,tsx}", "shared/src/**/*.{ts,tsx}", "web-dm/src/**/*.{ts,tsx}", "web-player/src/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      "react-hooks": reactHooks,
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
      }],
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["{shared,web-dm,web-player}/src/**/*.tsx"],
    ignores: ["**/*.test.tsx", "shared/src/ui/Select.tsx"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "JSXOpeningElement[name.name='select'], JSXOpeningElement[name.name='datalist']",
        message: "Use the themed Select or an app-styled searchable picker instead of a browser-native dropdown.",
      }],
    },
  },
];
