import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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

export default defineConfig({
  css: { postcss: { plugins: [pxToRem] } },
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target, changeOrigin: true },
    },
  },
});
