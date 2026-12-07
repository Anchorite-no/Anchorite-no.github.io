// 文章分组：src/content/posts 底下第一层文件夹是分类（一个更大的文件夹，比如「课程笔记」），第二层文件夹才是一组
// （一门课、一个系列，比如「计算机组成」）。按时间看，一组和一篇散着的文章是同一级；分类只在按文件夹的列表上当小标题。
// 直接放在第一层里的文章不属于任何一组。第二层里再套的文件夹不另成一组，里面的文章算进第二层那一组（groupDirOf）。
// 用户定的（2026-12-07）：原先「直接放着文章的文件夹就是一组」，「课程笔记」直接放着一篇，成了只有一篇的组，
// 在按时间那边和自己的子文件夹并排，到了按文件夹又是它们的上一级，两边层级对不上。
// 组名写在文件夹里的 _group.md，不写就用文件夹名。组里按文件名排（像文件夹里那样，数字按大小比：「2」在「10」前面），
// 笔记不一定按时间写。
// 文章的网址只看文件名、不看放在哪个文件夹：以后把写好的文章挪进一组，已经分享出去的链接照样打得开。
// 这里都是纯函数：给路径、给文章，算出 id、在哪个文件夹、怎么排、首页两种排法各是什么样。

/** 文件名变成网址里的那一段，和 Astro 默认的做法（github-slugger）一样：小写，去掉标点，空格换成 -。 */
export function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

const posix = (path: string) => path.replace(/\\/g, "/");
const stem = (file: string) => file.replace(/\.[^.]+$/, "");

/**
 * 一篇文章的名字和它所在的文件夹（相对 posts 目录，用 / 分隔，顶层是空串）。文章自己占一个文件夹、写成 index.md
 * 的（图片和它放在一起），名字是那个文件夹的名字，所在的文件夹是再上一层。
 */
export function placeOf(entry: string): { name: string; dir: string } {
  const parts = posix(entry).split("/");
  const file = stem(parts.pop() ?? "");
  if (file.toLowerCase() === "index" && parts.length) return { name: parts.pop() ?? "", dir: parts.join("/") };
  return { name: file, dir: parts.join("/") };
}

/** 文章的 id（网址 /posts/<id>/ 里那一段）：只看文章的名字，不看文件夹。frontmatter 写了 slug 就用它。 */
export function postIdOf(entry: string, slug?: unknown): string {
  if (slug) return String(slug);
  return slugOf(placeOf(entry).name);
}

/** 文件所在的文件夹（相对 posts 目录）：_group.md 用它当组的 id。 */
export function dirOf(entry: string): string {
  const parts = posix(entry).split("/");
  parts.pop();
  return parts.join("/");
}

/**
 * 放在 `dir` 这个文件夹里（相对 posts 目录）的文章属于哪一组：第二层文件夹的路径（更深的算进它）；
 * 不在文件夹里、或者直接放在第一层里的，不属于任何一组，返回空串。
 */
export function groupDirOf(dir: string): string {
  const parts = posix(dir).split("/").filter(Boolean);
  return parts.length < 2 ? "" : parts.slice(0, 2).join("/");
}

/** 按名字排，和资源管理器一样：数字按大小比，不分大小写。 */
export const byName = new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" }).compare;

/** 文件夹路径的最后一段：没写 _group.md 时就叫这个。 */
export function lastSegment(path: string): string {
  return posix(path).split("/").pop() ?? path;
}

export interface Dated {
  id: string;
  date: Date;
}

/** 组里最新的那一篇的日期：一组在按时间的列表上排在这一天，归到这一年。 */
export function newest(members: readonly Dated[]): Date {
  return new Date(Math.max(...members.map((m) => m.date.valueOf())));
}

export type Entry<T, G> = { kind: "post"; post: T; date: Date } | { kind: "group"; group: G; members: T[]; date: Date };

/**
 * 按时间的列表上一项一项是什么，从新到旧：不属于哪一组的文章一篇一项；一组（第二层文件夹，见 groupDirOf）一项，
 * 排在里面最新那一篇的日期上（加了新的一篇，这组就排到前面），组员按 `order`（文件名）排。同一天的保持传进来的先后。
 */
export function listEntries<T extends Dated, G>(
  posts: readonly T[],
  groupOf: (post: T) => G | undefined,
  order: (a: T, b: T) => number,
): Entry<T, G>[] {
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
  for (const [group, list] of members) out.push({ kind: "group", group, members: [...list].sort(order), date: newest(list) });
  const at = new Map(posts.map((p, i) => [p, i]));
  const first = (e: Entry<T, G>) => (e.kind === "post" ? at.get(e.post)! : Math.min(...e.members.map((m) => at.get(m)!)));
  return out.sort((a, b) => b.date.valueOf() - a.date.valueOf() || first(a) - first(b));
}

/** 按文件夹的列表：一个文件夹，里面先是子文件夹、再是文章，各自按名字排。 */
export interface Folder<T> {
  path: string;
  folders: Folder<T>[];
  posts: T[];
}

/**
 * 把文章按所在的文件夹摆成一棵树（根的 path 是空串，装着不在任何文件夹里的文章）。只有装着文章（直接或更深）的
 * 文件夹才在树上。子文件夹按 `folderName` 排，文章按 `postName` 排，都用 byName。
 */
export function buildTree<T>(
  posts: readonly T[],
  dirOfPost: (post: T) => string,
  postName: (post: T) => string,
  folderName: (path: string) => string,
): Folder<T> {
  const nodes = new Map<string, Folder<T>>();
  const node = (path: string): Folder<T> => {
    let n = nodes.get(path);
    if (n) return n;
    n = { path, folders: [], posts: [] };
    nodes.set(path, n);
    if (path) {
      const i = path.lastIndexOf("/");
      node(i < 0 ? "" : path.slice(0, i)).folders.push(n);
    }
    return n;
  };
  const root = node("");
  for (const post of posts) node(posix(dirOfPost(post))).posts.push(post);
  for (const n of nodes.values()) {
    n.folders.sort((a, b) => byName(folderName(a.path), folderName(b.path)));
    n.posts.sort((a, b) => byName(postName(a), postName(b)));
  }
  return root;
}

/** 组里紧跟在 `id` 后面的那一篇（读完接着读的）。最后一篇、不在组里是 undefined。 */
export function nextIn<T extends { id: string }>(members: readonly T[], id: string): T | undefined {
  const i = members.findIndex((m) => m.id === id);
  return i < 0 ? undefined : members[i + 1];
}
