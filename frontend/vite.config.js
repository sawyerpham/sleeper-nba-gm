import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import colors, { themes } from "./src/colors.js";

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

const SWATCH = ["page", "panel-2", "muted", "text", "you", "board", "board-you"];

const colorsCss = () => {
  const ID = "/__colors.css";
  const pick = (value, mode) => [value].flat().at(-mode);
  const vars = (set, mode) => Object.entries(set).map(([name, value]) => `--${name}: ${pick(value, mode)};`).join("\n");
  const rule = (selector, set) => {
    const [day, night] = [0, 1].map((mode) => `${selector} {\n${vars(set, mode)}\n}`);
    return Object.keys(set).length ? `${day}\n@media (prefers-color-scheme: dark) {\n${night}\n}` : "";
  };
  const sheet = [
    rule(":root", colors),
    ...Object.entries(themes).flatMap(([id, theme]) => [
      rule(`:root[data-theme="${id}"]`, theme.colors),
      ...Object.entries(theme.choices).flatMap(([color, choice]) => {
        const all = { ...colors, ...theme.colors, ...choice.colors };
        return [rule(`:root[data-theme="${id}"][data-color="${color}"]`, choice.colors), rule(`[data-swatch="${id}-${color}"]`, Object.fromEntries(SWATCH.map((name) => [name, all[name]])))];
      }),
    ]),
  ].join("\n");
  const bar = (mode) => { let v = pick(colors.page, mode), m; while ((m = v.match(/^var\(--(.+)\)$/))) v = pick(colors[m[1]], mode); return v; };
  return {
    name: "colors",
    resolveId: (id) => (id === "virtual:colors.css" ? ID : undefined),
    load: (id) => (id === ID ? sheet : undefined),
    transformIndexHtml: () => ["light", "dark"].map((m, i) => ({ tag: "meta", attrs: { name: "theme-color", content: bar(i), media: `(prefers-color-scheme: ${m})` } })),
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
