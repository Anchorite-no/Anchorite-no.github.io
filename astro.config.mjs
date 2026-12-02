import { unified } from "@astrojs/markdown-remark";
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
// 化学式 \ce、单位 \pu：给 KaTeX 注册 mhchem 扩展。它装进的是 rehype-katex 用的同一份 KaTeX（package.json 里 katex
// 的版本要和 rehype-katex 要求的一致，npm 才会只装一份；文章页的 katex.min.css 也来自这一份）。
import "katex/contrib/mhchem";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

export default defineConfig({
  site: "https://anchorite-no.github.io",
  // MDX：文章可以写成 .mdx，在正文里放组件和表达式。它沿用下面这套 Markdown 配置（公式、代码高亮）。
  integrations: [mdx()],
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
