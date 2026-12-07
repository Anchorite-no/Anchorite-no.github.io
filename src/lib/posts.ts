import { getCollection, type CollectionEntry } from "astro:content";
import { buildTree, byName, groupDirOf, lastSegment, listEntries, newest, placeOf, type Entry, type Folder } from "./groups.ts";

export type Post = CollectionEntry<"posts">;

/**
 * 一组文章：第二层的一个文件夹（第一层是分类，src/lib/groups.ts），更深的文件夹里的文章也算进来。组员按在这一组里的
 * 路径排（文件名，数字按大小比）；在按时间的列表上排在最新那一篇的日期上，归到那一年。
 */
export interface Group {
  /** 文件夹的路径（相对 posts 目录）。 */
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
  /** 按时间的列表上一项一项（一篇或一组），从新到旧。 */
  entries: Entry<Post, Group>[];
  /** 按文件夹的列表：一棵树，根装着不在任何文件夹里的文章。 */
  tree: Folder<Post>;
  groupOf(post: Post): Group | undefined;
  /** 第二层的这个文件夹那一组（按文件夹的列表上用）。 */
  groupAt(path: string): Group | undefined;
  /** 文件夹叫什么：_group.md 里写的组名，没写就是文件夹名。 */
  folderTitle(path: string): string;
}

/** 文章，从新到旧。草稿只在开发服务器上出现。 */
export async function getPosts(): Promise<Post[]> {
  const all = await getCollection("posts", ({ data }) => import.meta.env.DEV || !data.draft);
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** 文章在 posts 目录里的路径（filePath 是从项目根算的）。 */
const POSTS_DIR = /^(?:\.\/)?src\/content\/posts\//;
const relPath = (post: Post) => (post.filePath ?? "").replace(/\\/g, "/").replace(POSTS_DIR, "");

/** 文章、组、两种列表。没有（看得见的）文章的文件夹不算。 */
export async function getCatalog(): Promise<Catalog> {
  const posts = await getPosts();
  const metas = await getCollection("groups");
  const meta = new Map(metas.map((g) => [g.id, g.data]));
  const folderTitle = (path: string) => meta.get(path)?.title ?? lastSegment(path);
  const place = new Map(posts.map((p) => [p, placeOf(relPath(p))]));
  const nameOf = (p: Post) => place.get(p)?.name ?? p.id;
  const dirOfPost = (p: Post) => place.get(p)?.dir ?? "";
  const groupDir = (p: Post) => groupDirOf(dirOfPost(p));
  // 在这一组里的路径：组里再套的文件夹也按名字排在一起（「第一章/1」「第一章/2」「第二章/1」）。
  const inGroup = (p: Post) => {
    const rest = dirOfPost(p).slice(groupDir(p).length + 1);
    return rest ? `${rest}/${nameOf(p)}` : nameOf(p);
  };

  const members = new Map<string, Post[]>();
  for (const p of posts) {
    const dir = groupDir(p);
    if (!dir) continue;
    const list = members.get(dir);
    if (list) list.push(p);
    else members.set(dir, [p]);
  }
  const groups = new Map<string, Group>();
  for (const [dir, list] of members) {
    const date = newest(list.map((p) => ({ id: p.id, date: p.data.date })));
    groups.set(dir, {
      id: dir,
      title: folderTitle(dir),
      description: meta.get(dir)?.description,
      members: [...list].sort((a, b) => byName(inGroup(a), inGroup(b))),
      date,
      year: date.getUTCFullYear(),
    });
  }
  const groupOf = (post: Post) => {
    const dir = groupDir(post);
    return dir ? groups.get(dir) : undefined;
  };

  const dated = posts.map((post) => ({ id: post.id, date: post.data.date, post }));
  const entries = listEntries(dated, (d) => groupOf(d.post), (a, b) => byName(inGroup(a.post), inGroup(b.post))).map(
    (e): Entry<Post, Group> =>
      e.kind === "post"
        ? { kind: "post", post: e.post.post, date: e.date }
        : { kind: "group", group: e.group, members: e.members.map((m) => m.post), date: e.date },
  );
  const tree = buildTree(posts, dirOfPost, nameOf, folderTitle);
  return { posts, entries, tree, groupOf, groupAt: (path) => groups.get(path), folderTitle };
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

/** 组名：列表上那一组的那一行，就是文章页标题上面的那一行，也是按文件夹的列表上那个文件夹。 */
export function groupMorph(id: string): string {
  return `group:${id}`;
}

/** 组那一行右边的「8 篇」。 */
export function countMorph(id: string): string {
  return `group-count:${id}`;
}

/** 文章页目录里「这一篇在这儿」那一段加粗的线：换到同组的另一篇，是它从原来那一行滑到新的那一行。 */
export function hereMorph(id: string): string {
  return `group-here:${id}`;
}
