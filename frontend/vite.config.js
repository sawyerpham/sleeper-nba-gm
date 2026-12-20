import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import colors from "./src/colors.js";

const target = process.env.DA_API_TARGET || "http://127.0.0.1:8000";

/** Sizes in the CSS are written in px for a 1700px+ window; this turns them into rem (16px = 1rem) so the whole app scales with
    html's font-size (styles.css: smaller on a laptop). Hairlines (2px or less) and breakpoints stay px; text never goes under 10px. */
const pxToRem = {
  postcssPlugin: "px-to-rem",
  Once(root) {
    root.walkDecls((d) => {
      if (!d.value.includes("px") || d.value.includes("url(")) return;
      const text = d.prop === "font-size" || d.prop.startsWith("--fs-");
      d.value = d.value.replace(/(?<![\w.#-])(-?\d*\.?\d+)px(?![\w-])/g, (all, n) => {
        if (Math.abs(n) <= 2) return all;
        const rem = `${+(n / 16).toFixed(5)}rem`;
        return text && n >= 10 && n <= 12 ? `max(10px, ${rem})` : rem;
      });
    });
  },
};

/** src/colors.js as the stylesheet "virtual:colors.css" (light values, then dark ones, which the X theme always has), and its page color as the phone browser's bar.
    The config imports colors.js, so the dev server restarts and reloads the page when a color changes. */
const colorsCss = () => {
  const ID = "/__colors.css", mode = (i) => Object.entries(colors).map(([name, v]) => `--${name}: ${[v].flat().at(i)};`).join("\n");
  const bar = (i) => { let v = [colors.page].flat().at(i), m; while ((m = v.match(/^var\(--(.+)\)$/))) v = [colors[m[1]]].flat().at(i); return v; };
  return {
    name: "colors",
    resolveId: (id) => (id === "virtual:colors.css" ? ID : undefined),
    load: (id) => (id === ID ? `:root {\n${mode(0)}\n}\n@media (prefers-color-scheme: dark) {\n:root {\n${mode(-1)}\n}\n}\n:root[data-look="x"] {\n${mode(-1)}\n}` : undefined),
    transformIndexHtml: () => ["light", "dark"].map((m, i) => ({ tag: "meta", attrs: { name: "theme-color", content: bar(-i), media: `(prefers-color-scheme: ${m})` } })),
  };
};

export default defineConfig({
  css: { postcss: { plugins: [pxToRem] } },
  plugins: [react(), colorsCss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target, changeOrigin: true },
    },
  },
});
