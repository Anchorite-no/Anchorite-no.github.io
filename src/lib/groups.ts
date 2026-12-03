// 文章分组：一组就是 src/content/posts 底下的一个文件夹，文件夹里放一个 _group.md 写组名。组是有先后的系列
// （课程笔记的第 1 讲到第 n 讲），组里按阅读顺序排。
// 文章的网址只看文件名、不看放在哪个文件夹：以后把写好的文章挪进一组，已经分享出去的链接照样打得开。
// 这里都是纯函数：给路径、给文章，算出 id、属于哪一组、组里怎么排、列表上怎么排。

/** 文件名变成网址里的那一段，和 Astro 默认的做法（github-slugger）一样：小写，去掉标点，空格换成 -。 */
export function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

const posix = (path: string) => path.replace(/\\/g, "/");

/** 文章的 id（网址 /posts/<id>/ 里那一段）：只看文件名，不看文件夹。frontmatter 写了 slug 就用它。 */
export function postIdOf(entry: string, slug?: unknown): string {
  if (slug) return String(slug);
  const file = posix(entry).split("/").pop() ?? "";
  return slugOf(file.replace(/\.[^.]+$/, ""));
}

/** 文件所在的文件夹（相对 posts 目录，用 / 分隔；顶层是空串）。 */
export function dirOf(entry: string): string {
  const parts = posix(entry).split("/");
  parts.pop();
  return parts.join("/");
}

/** 这个文件夹里的文章属于哪一组：从它往上找，最近的一个有 _group.md 的文件夹（组的 id 就是这个文件夹）。不在组里是 undefined。 */
export function groupOfDir(dir: string, groups: ReadonlySet<string>): string | undefined {
  let d = posix(dir);
  while (d) {
    if (groups.has(d)) return d;
    const i = d.lastIndexOf("/");
    d = i < 0 ? "" : d.slice(0, i);
  }
  return undefined;
}

export interface Dated {
  id: string;
  date: Date;
  /** 组里排第几（frontmatter 的 order）。不写就按日期。 */
  order?: number;
}

/** 组里的阅读顺序：写了 order 的按 order 排在前面，没写的按日期从旧到新排在后面；都一样的按 id。 */
export function readingOrder<T extends Dated>(members: readonly T[]): T[] {
  return [...members].sort(
    (a, b) =>
      (a.order ?? Infinity) - (b.order ?? Infinity) ||
      a.date.valueOf() - b.date.valueOf() ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** 组里最新的那一篇的日期：一组在列表上排在这一天，归到这一年。 */
export function newest(members: readonly Dated[]): Date {
  return new Date(Math.max(...members.map((m) => m.date.valueOf())));
}

export type Entry<T, G> = { kind: "post"; post: T; date: Date } | { kind: "group"; group: G; members: T[]; date: Date };

/**
 * 列表上一项一项是什么，从新到旧：不在组里的文章一篇一项；一组一项，排在组里最新那一篇的日期上（加了新的一篇，
 * 这组就排到前面），组员按阅读顺序。同一天的保持传进来的先后。没有文章的组不出现。
 */
export function listEntries<T extends Dated, G>(posts: readonly T[], groupOf: (post: T) => G | undefined): Entry<T, G>[] {
  const members = new Map<G, T[]>();
  const out: Entry<T, G>[] = [];
  for (const post of posts) {
    const g = groupOf(post);
    if (g === undefined) {
      out.push({ kind: "post", post, date: post.date });
      continue;
    }
    const list = members.get(g);
    if (list) list.push(post);
    else members.set(g, [post]);
  }
  for (const [group, list] of members) out.push({ kind: "group", group, members: readingOrder(list), date: newest(list) });
  const at = new Map(posts.map((p, i) => [p, i]));
  const first = (e: Entry<T, G>) => (e.kind === "post" ? at.get(e.post)! : Math.min(...e.members.map((m) => at.get(m)!)));
  return out.sort((a, b) => b.date.valueOf() - a.date.valueOf() || first(a) - first(b));
}

/** 组里紧跟在 `id` 后面的那一篇（读完接着读的）。最后一篇、不在组里是 undefined。 */
export function nextIn<T extends { id: string }>(members: readonly T[], id: string): T | undefined {
  const i = members.findIndex((m) => m.id === id);
  return i < 0 ? undefined : members[i + 1];
}
