import { getCollection, type CollectionEntry } from "astro:content";

export type Post = CollectionEntry<"posts">;

/** 文章，从新到旧。草稿只在开发服务器上出现。 */
export async function getPosts(): Promise<Post[]> {
  const all = await getCollection("posts", ({ data }) => import.meta.env.DEV || !data.draft);
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export function postUrl(id: string): string {
  return `/posts/${id}/`;
}

/** 同一篇文章的标题在列表里和文章页里是同一个东西：用这个 id 认出来。 */
export function titleMorph(id: string): string {
  return `title:${id}`;
}

/** 日期也是：列表里的「12 月 1 日」就是文章页「2026 年 12 月 1 日」里的那一段。 */
export function dateMorph(id: string): string {
  return `date:${id}`;
}

/** 年份：列表里那一组的年份标题「2026 年」，就是文章页日期里的「2026 年」。 */
export function yearMorph(year: number): string {
  return `year:${year}`;
}
