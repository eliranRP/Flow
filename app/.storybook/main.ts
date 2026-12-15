import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";

const appPublic = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  // Decision 0192: the app's public folder holds its Pages rules (_headers with X-Frame-Options DENY
  // and the CSP placeholder, _redirects), which would blank every canvas in the manager's iframe.
  // Storybook 11 reads publicDir from vite.config.ts and adds it to the static dirs of a build, so
  // that entry is dropped; Storybook's own (its manager fonts in /sb-common-assets) stay. The
  // favicon the manager and preview heads name is copied alone. viteFinal still turns publicDir off
  // for `storybook dev`.
  staticDirs: (existing = []) => [
    ...existing.filter((dir) => typeof dir === "string" || path.resolve(dir.from) !== appPublic),
    { from: "../public/favicon.svg", to: "/favicon.svg" },
  ],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y", "@storybook/addon-vitest"],
  framework: {
    name: "@storybook/react-vite",
    options: {},
  },
  viteFinal(config) {
    config.publicDir = false;
    config.server ??= {};
    config.server.strictPort = false;
    delete config.server.port;
    config.define = {
      ...config.define,
      "import.meta.env.VITE_FLOW_MCP_URL": JSON.stringify("https://example.com/functions/v1/flow-mcp"),
      // The build is public (FLOW-809): no hosted project or key from .env.production.
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://example.supabase.co"),
      "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("storybook-sample-anon-key"),
    };
    return config;
  },
};

export default config;
