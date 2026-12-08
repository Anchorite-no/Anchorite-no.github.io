import { unified } from "@astrojs/markdown-remark";
import mdx from "@astrojs/mdx";
import {
  transformerMetaHighlight,
  transformerMetaWordHighlight,
  transformerNotationDiff,
  transformerNotationFocus,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
} from "@shikijs/transformers";
import { defineConfig } from "astro/config";
// 化学式 \ce、单位 \pu：给 KaTeX 注册 mhchem 扩展。它装进的是 rehype-katex 用的同一份 KaTeX（package.json 里 katex
// 的版本要和 rehype-katex 要求的一致，npm 才会只装一份；文章页的 katex.min.css 也来自这一份）。
import "katex/contrib/mhchem";
import rehypeKatex from "rehype-katex";
import { defListHastHandlers, remarkDefinitionList } from "remark-definition-list";
import remarkMath from "remark-math";
import { remarkCallout } from "./src/markdown/callout.ts";
import { transformerCodeMeta } from "./src/markdown/code.ts";
import { rehypeFigure } from "./src/markdown/figure.ts";
import { rehypeInlineMath } from "./src/markdown/inline-math.ts";
import { remarkMark } from "./src/markdown/mark.ts";
import { remarkMermaid } from "./src/markdown/mermaid.ts";
import { remarkStage } from "./src/markdown/stage.ts";

export default defineConfig({
  site: "https://anchorite-no.github.io",
  // MDX：文章可以写成 .mdx，在正文里放组件和表达式。它沿用下面这套 Markdown 配置（公式、代码高亮）。
  integrations: [mdx()],
  markdown: {
    // 数学公式要 remark / rehype 插件，所以用 unified 这条处理管线（Astro 7 默认的 Sätteri 不跑这些插件）。
    // GFM（表格、任务列表、删除线、脚注、自动链接）由这条管线自带。
    processor: unified({
      remarkPlugins: [
        remarkMath,
        // 术语 + 下一行「: 解释」= 定义列表。
        remarkDefinitionList,
        // ==高亮==。在提示块之前：提示块的标题里也能用。
        remarkMark,
        // > [!NOTE] 提示块（GitHub / Obsidian 的写法）。
        remarkCallout,
        // ```mermaid 在构建时画成 SVG。要在代码高亮之前（高亮是 rehype 那一步），不然它已经被当成代码上了色。
        remarkMermaid,
        // ```stage 换成日期舞台（文章是普通 .md，好在 Typora 里编辑）。也要在代码高亮之前。
        remarkStage,
      ],
      // 行内公式自己排（分数的分子分母和外面的字一样大、贴着分数线，src/markdown/inline-math.ts）；独立公式和标题里的交给 rehype-katex。
      rehypePlugins: [rehypeInlineMath, rehypeKatex, rehypeFigure],
      remarkRehype: {
        handlers: defListHastHandlers,
        // 脚注：页底那一节的标题只给读屏（视觉上一条线隔开就够了，也不进侧边的轴），回去的链接说中文。
        footnoteLabel: "脚注",
        footnoteLabelProperties: { className: ["visually-hidden"] },
        footnoteBackLabel: (i, again) => `回到正文里第 ${i + 1} 个脚注${again > 1 ? `（第 ${again} 处）` : ""}`,
        // U+FE0E：按文字画，不变成彩色的表情符号。同一个脚注引用了几次，第二个起的箭头带个小数字，分得清回到哪一处。
        footnoteBackContent: (_, again) => [
          { type: "text", value: "↩︎" },
          ...(again > 1 ? [{ type: "element", tagName: "sup", properties: {}, children: [{ type: "text", value: String(again) }] }] : []),
        ],
      },
    }),
    shikiConfig: {
      // 明暗两套：亮色直接写进行内样式，暗色放在 --shiki-dark 变量里，由 post/code.css 按系统主题切换。
      themes: { light: "github-light", dark: "github-dark" },
      transformers: [
        transformerMetaHighlight(),
        transformerMetaWordHighlight(),
        transformerNotationHighlight(),
        transformerNotationWordHighlight(),
        transformerNotationDiff(),
        transformerNotationFocus(),
        transformerCodeMeta(),
      ],
    },
  },
});
