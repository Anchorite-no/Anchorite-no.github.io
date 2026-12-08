import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { dirOf, postIdOf } from "./lib/groups.ts";

const posts = defineCollection({
  // .md 和 .mdx 都算文章。下划线开头的文件不算（留给模板、草稿片段，还有一组的 _group.md）。
  // 网址只看文件名，不看放在哪个文件夹（src/lib/groups.ts）：挪进一组以后链接不变。所以文件名不能和别的文章重名。
  // 文章自己占一个文件夹、写成 index.md 的（图片和它放在一起），名字是那个文件夹的名字。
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
  }),
});

// posts 底下第一层文件夹是分类，第二层文件夹是一组文章（再往里套的文件夹算进这一组，src/lib/groups.ts）。想给分类、
// 组起名字，就在那个文件夹里放一个 _group.md；不放就用文件夹名。id 就是这个文件夹的路径。组里按文件名排。
// description 现在没有地方显示：组的存进了 Group.description（src/lib/posts.ts），没有人读；分类的不存。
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
