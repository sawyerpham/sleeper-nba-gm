import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import colors, { choices, hexOf } from "./src/colors.js";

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

const HOVER_LOOK = /^(--|background|border|color|text-decoration|text-underline|filter|box-shadow|transform|outline)/;

const hoverOnlyWithMouse = {
  postcssPlugin: "hover-only-with-mouse",
  Once(root, { AtRule }) {
    const rules = [];
    root.walkRules(/:hover/, (rule) => { rules.push(rule); });
    rules.forEach((rule) => {
      if (!rule.nodes.every((d) => d.type === "comment" || (d.type === "decl" && HOVER_LOOK.test(d.prop)))) return;
      const isHover = (s) => s.includes(":hover") && !s.includes(":focus") && !s.includes(".on, :hover");
      const hover = rule.selectors.filter(isHover), rest = rule.selectors.filter((s) => !isHover(s));
      if (!hover.length) return;
      const media = new AtRule({ name: "media", params: "(hover: hover)", nodes: [] });
      media.append(rule.clone({ selectors: hover }));
      rule.after(media);
      if (rest.length) rule.selectors = rest;
      else rule.remove();
    });
  },
};

const SWATCH = ["primary", "secondary", "tertiary"];

const colorsCss = () => {
  const ID = "/__colors.css";
  const rule = (selector, set) => `${selector} {\n${Object.entries(set).map(([name, value]) => `--${name}: ${value};`).join("\n")}\n}`;
  const sheet = [
    rule(":root", colors),
    ...Object.entries(choices).flatMap(([id, choice]) => {
      const own = Object.fromEntries(Object.entries(choice.colors).filter(([name, value]) => value !== colors[name]));
      return [rule(`:root[data-color="${id}"]`, own), rule(`[data-swatch="${id}"]`, Object.fromEntries(SWATCH.map((name) => [name, choice.colors[name]])))];
    }),
  ].join("\n");
  return {
    name: "colors",
    resolveId: (id) => (id === "virtual:colors.css" ? ID : undefined),
    load: (id) => (id === ID ? sheet : undefined),
    transformIndexHtml: () => [{ tag: "meta", attrs: { name: "theme-color", content: hexOf(colors, "page") } }],
  };
};

export default defineConfig({
  css: { postcss: { plugins: [pxToRem, hoverOnlyWithMouse] } },
  plugins: [react(), colorsCss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target, changeOrigin: true },
    },
  },
});
