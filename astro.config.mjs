import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

export default defineConfig({
  site: "https://anchorite-no.github.io",
  markdown: {
    // 数学公式要 remark / rehype 插件，所以用 unified 这条处理管线（Astro 7 默认的 Sätteri 不跑这些插件）。
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeKatex],
    }),
    shikiConfig: {
      // 明暗两套：亮色直接写进行内样式，暗色放在 --shiki-dark 变量里，由 prose.css 按系统主题切换。
      themes: { light: "github-light", dark: "github-dark" },
    },
  },
});
