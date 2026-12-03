import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { dirOf, postIdOf } from "./lib/groups.ts";

const posts = defineCollection({
  // .md 和 .mdx 都算文章。下划线开头的文件不算（留给模板、草稿片段，还有一组的 _group.md）。
  // 网址只看文件名，不看放在哪个文件夹（src/lib/groups.ts）：挪进一组以后链接不变。所以文件名不能和别的文章重名。
  loader: glob({
    pattern: "**/[^_]*.{md,mdx}",
    base: "./src/content/posts",
    generateId: ({ entry, data }) => postIdOf(entry, data.slug),
  }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    /** 草稿只在本地开发服务器上出现，不会被构建发布。 */
    draft: z.boolean().default(false),
    /** 在组里排第几。不写就按日期从旧到新。 */
    order: z.number().optional(),
  }),
});

// 一组文章：posts 底下的一个文件夹，里面放一个 _group.md 写组名（可以再写一句简介）。组的 id 就是这个文件夹。
// 文件夹里的文章（连同更深的子文件夹里的）都属于这一组，组里按阅读顺序排。
const groups = defineCollection({
  loader: glob({
    pattern: "**/_group.md",
    base: "./src/content/posts",
    generateId: ({ entry }) => dirOf(entry),
  }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
  }),
});

export const collections = { posts, groups };
