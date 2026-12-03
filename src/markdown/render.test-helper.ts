// 测试用：用和站点一样的骨架（remark-gfm、remark-rehype 放行原始 HTML）把一段 Markdown 排成 HTML，只挂要测的插件。
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype, { type Options as RehypeOptions } from "remark-rehype";
import { unified, type PluggableList } from "unified";

export function render(md: string, remark: PluggableList = [], rehype: PluggableList = [], options: RehypeOptions = {}): string {
  return String(
    unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remark)
      .use(remarkRehype, { allowDangerousHtml: true, ...options })
      .use(rehype)
      .use(rehypeStringify, { allowDangerousHtml: true })
      .processSync(md),
  ).trim();
}
