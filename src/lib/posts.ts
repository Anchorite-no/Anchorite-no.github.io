import { getCollection, type CollectionEntry } from "astro:content";
import { dirOf, groupOfDir, listEntries, newest, readingOrder, type Entry } from "./groups.ts";

export type Post = CollectionEntry<"posts">;

/** 一组文章（src/lib/groups.ts）：组员按阅读顺序；排在列表上最新那一篇的日期上，归到那一年。 */
export interface Group {
  id: string;
  title: string;
  description?: string;
  members: Post[];
  date: Date;
  year: number;
}

export interface Catalog {
  /** 文章，从新到旧。草稿只在开发服务器上出现。 */
  posts: Post[];
  /** 列表上一项一项（一篇或一组），从新到旧。 */
  entries: Entry<Post, Group>[];
  groupOf(post: Post): Group | undefined;
}

/** 文章，从新到旧。草稿只在开发服务器上出现。 */
export async function getPosts(): Promise<Post[]> {
  const all = await getCollection("posts", ({ data }) => import.meta.env.DEV || !data.draft);
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** 文章在 posts 目录里的路径（filePath 是从项目根算的）。 */
const POSTS_DIR = /^(?:\.\/)?src\/content\/posts\//;
const relPath = (post: Post) => (post.filePath ?? "").replace(/\\/g, "/").replace(POSTS_DIR, "");

/** 文章、组、列表上的每一项。组里没有（看得见的）文章就不算这一组。 */
export async function getCatalog(): Promise<Catalog> {
  const posts = await getPosts();
  const metas = await getCollection("groups");
  const ids = new Set(metas.map((g) => g.id));
  const home = new Map<Post, string>();
  const members = new Map<string, Post[]>();
  for (const post of posts) {
    const id = groupOfDir(dirOf(relPath(post)), ids);
    if (id === undefined) continue;
    home.set(post, id);
    const list = members.get(id);
    if (list) list.push(post);
    else members.set(id, [post]);
  }
  const groups = new Map<string, Group>();
  for (const meta of metas) {
    const list = members.get(meta.id);
    if (!list) continue;
    const dated = (p: Post) => ({ id: p.id, date: p.data.date, order: p.data.order, post: p });
    const date = newest(list.map(dated));
    groups.set(meta.id, {
      id: meta.id,
      title: meta.data.title,
      description: meta.data.description,
      members: readingOrder(list.map(dated)).map((m) => m.post),
      date,
      year: date.getUTCFullYear(),
    });
  }
  const groupOf = (post: Post) => {
    const id = home.get(post);
    return id === undefined ? undefined : groups.get(id);
  };
  const entries = listEntries(
    posts.map((p) => ({ id: p.id, date: p.data.date, order: p.data.order, post: p })),
    (p) => groupOf(p.post),
  ).map((e): Entry<Post, Group> => (e.kind === "post" ? { ...e, post: e.post.post } : { ...e, members: e.members.map((m) => m.post) }));
  return { posts, entries, groupOf };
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

/**
 * 文章页日期里的年份，是列表上哪一个「2026 年」：一般是那一年的分组标题。组里和这组不在同一年的那几篇
 * （这组归到最新那一篇的那一年），列表上那一行的日期自己写着年份，就是那一个。
 */
export function yearMorphOf(post: Post, group: Group | undefined): string {
  const y = post.data.date.getUTCFullYear();
  return group && group.year !== y ? `${yearMorph(y)}:${post.id}` : yearMorph(y);
}

/** 组名：列表上那一组的那一行，就是文章页标题上面的那一行。 */
export function groupMorph(id: string): string {
  return `group:${id}`;
}

/** 组那一行右边的「8 篇」。 */
export function countMorph(id: string): string {
  return `group-count:${id}`;
}
