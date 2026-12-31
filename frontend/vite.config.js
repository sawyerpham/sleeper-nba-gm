import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import colors, { palettes } from "./src/colors.js";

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

const SWATCH = ["page", "panel-solid", "panel-2", "text", "primary", "you"];
const EASE = [[100, 0], [94.7, 12], [80, 24], [58, 35], [34.7, 46], [14, 57], [4, 64]];

const colorsCss = () => {
  const ID = "/__colors.css";
  const pick = (value, mode) => [value].flat().at(-mode);
  const css = (value) => (value.startsWith("#") ? value : `var(--${value})`);
  const vars = (set, mode) => Object.entries(set).map(([name, value]) => `--${name}: ${pick(value, mode)};`).join("\n");
  const glow = ({ at, size, color, strength }, mode) => {
    const stops = EASE.map(([share, stop]) => `color-mix(in srgb, ${css(pick(color, mode))} ${+((strength[mode] * share) / 100).toFixed(2)}%, transparent) ${stop}%`);
    return `radial-gradient(${size} at ${at}, ${stops.join(", ")}, transparent 70%)`;
  };
  const lit = ({ lights }, mode) => (lights.length ? `--ap-bg: ${lights.map((l) => glow(l, mode)).join(", ")};` : "");
  const rule = (selector, body) => {
    const [day, night] = [0, 1].map((mode) => `${selector} {\n${body(mode)}\n}`);
    return `${day}\n@media (prefers-color-scheme: dark) {\n${night}\n}`;
  };
  const swatch = (p, mode) => vars(Object.fromEntries(SWATCH.map((name) => [name, p.colors[name] ?? colors[name]])), p.dark ? 1 : mode);
  const sheet = [
    rule(":root", (mode) => vars(colors, mode)),
    ...Object.entries(palettes).filter(([, p]) => p.dark).map(([id, p]) => `:root[data-look="${id}"] {\n${vars({ ...colors, ...p.colors }, 1)}\n}`),
    ...Object.entries(palettes).filter(([, p]) => !p.dark).map(([id, p]) => rule(id === "default" ? ":root" : `:root[data-look="${id}"]`, (mode) => `${vars(p.colors, mode)}\n${lit(p, mode)}`)),
    ...Object.entries(palettes).map(([id, p]) => rule(`[data-swatch="${id}"]`, (mode) => swatch(p, mode))),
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
