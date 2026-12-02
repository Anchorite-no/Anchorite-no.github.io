import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const posts = defineCollection({
  // .md 和 .mdx 都算文章。下划线开头的文件不算（留给模板、草稿片段）。
  loader: glob({ pattern: "**/[^_]*.{md,mdx}", base: "./src/content/posts" }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    /** 草稿只在本地开发服务器上出现，不会被构建发布。 */
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
