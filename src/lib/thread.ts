// 评论在 GitHub Discussions 里怎么放。前端、构建时、登录服务（server/comments）三处用同一份。
//
// 一篇文章一个讨论帖；有人评论过、喜欢过的一句话，也是一个讨论帖。帖子由登录服务用 GitHub App 的身份开
// （分类是 Announcement 格式：读者在 GitHub 上不能自己开帖，只能回复，帖子都是博客开的，结构是干净的）；
// 评论、回复、喜欢用读者自己的身份。
//
// 认帖子靠正文最后一行的 HTML 注释（<!-- anchorite {...} -->），不靠标题：标题要给人在 GitHub 上看，会截断。
// 注释里写着这一句的原文和前后各一小截：文章改过以后，前端拿它重新找那一句（找不到就成了孤儿，只在文末列出）。

/** 文章本身那个帖子。 */
export interface PostThread {
  kind: "post";
  /** 文章的 id（src/lib/posts.ts 的 post.id，网址是 /posts/<id>/）。 */
  post: string;
}

/** 一句话的帖子。 */
export interface QuoteThread {
  kind: "quote";
  post: string;
  /** 那一句（或几句）的原文，按 normalize 收拾过空白。 */
  quote: string;
  /** 原文前后各一小截（QUOTE.context 个字以内），同一句话在文章里出现几次时靠它分辨。 */
  prefix: string;
  suffix: string;
}

export type ThreadRef = PostThread | QuoteThread;

export const QUOTE = {
  /** 一次能引多长（字）：再长就不是「一句」了。 */
  max: 500,
  /** 前后文各留多少字。 */
  context: 32,
  /** 标题里的原文截到多少字。 */
  title: 60,
} as const;

/** 空白收成一个空格、去掉两头：选区里的换行、缩进不算原文的一部分。 */
export function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * 53 位的字符串哈希（cyrb53），浏览器和 Node 里同步算出同一个数。只拿来给帖子起名字，不防人故意撞：
 * 帖子由登录服务开，开之前会查同名的。
 */
export function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** 帖子的名字：同一篇文章、同一句话总是同一个。前后文不算进去：只是用来找回位置的。 */
export function threadKey(t: ThreadRef): string {
  return t.kind === "post" ? t.post : `${t.post}#${hash(t.quote)}`;
}

function clip(text: string, n: number): string {
  const chars = [...text];
  return chars.length <= n ? text : `${chars.slice(0, n).join("")}…`;
}

/** 标题：给人在 GitHub 上看的。文章帖就是文章的 id，一句话的帖是「id ¶ 那句话」。 */
export function threadTitle(t: ThreadRef): string {
  return t.kind === "post" ? t.post : `${t.post} ¶ ${clip(t.quote, QUOTE.title)}`;
}

export function postHref(site: string, post: string): string {
  return `${site.replace(/\/$/, "")}/posts/${post}/`;
}

/**
 * 直接跳到那一句并标出来的链接（Text Fragment，#:~:text=）。短的整句写上；长的只写开头和结尾各一截，链接不至于太长。
 * 逗号、连字符、& 在这里有特殊意思，要转义。
 */
export function quoteHref(site: string, t: QuoteThread): string {
  const enc = (s: string) => encodeURIComponent(s).replace(/-/g, "%2D");
  const chars = [...t.quote];
  const text = chars.length <= 24 ? enc(t.quote) : `${enc(chars.slice(0, 10).join(""))},${enc(chars.slice(-10).join(""))}`;
  return `${postHref(site, t.post)}#:~:text=${text}`;
}

const MARK = /<!--\s*anchorite\s+(\{[\s\S]*?\})\s*-->/;

/** 正文：人看的部分（引文、回到文章的链接），最后一行是机器认的标记。 */
export function threadBody(site: string, t: ThreadRef): string {
  const meta = { v: 1, key: threadKey(t), ...t };
  // JSON 里出现「--」会把 HTML 注释提前截断：写成 -，JSON.parse 会还原。
  const mark = `<!-- anchorite ${JSON.stringify(meta).replace(/--/g, "-\\u002d")} -->`;
  if (t.kind === "post") return `[${t.post}](${postHref(site, t.post)})\n\n${mark}`;
  // 引文里的 < 写成实体：不然一个「<!--」在 GitHub 上会把后面的链接一起吞成注释。
  const quoted = t.quote
    .replace(/</g, "&lt;")
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
  return `${quoted}\n\n[在文章里看这一句](${quoteHref(site, t)})\n\n${mark}`;
}

/** 从正文认出是哪个帖子。不是博客开的帖子（没有标记、标记坏了）认不出，返回 null。 */
export function parseThreadBody(body: string): (ThreadRef & { key: string }) | null {
  const m = MARK.exec(body);
  if (!m) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(m[1]);
  } catch {
    return null;
  }
  const ref = checkRef(raw);
  return typeof ref === "string" ? null : { ...ref, key: threadKey(ref) };
}

const POST_ID = /^[\p{L}\p{N}][\p{L}\p{N}_\-./]*$/u;

/**
 * 外面送来的帖子描述（读者的浏览器发给登录服务的、从正文里读出来的）是不是像样：像样就整理好返回，
 * 不像样返回一句为什么。只看形状，不管文章在不在（那要登录服务去问博客）。
 */
export function checkRef(x: unknown): ThreadRef | string {
  if (typeof x !== "object" || x === null) return "不是一个对象";
  const o = x as Record<string, unknown>;
  const post = o.post;
  if (typeof post !== "string" || post.length > 200 || !POST_ID.test(post) || post.includes("..")) return "文章 id 不对";
  if (o.kind === "post") return { kind: "post", post };
  if (o.kind !== "quote") return "不知道是文章还是一句话";
  const { quote, prefix, suffix } = o;
  if (typeof quote !== "string" || typeof prefix !== "string" || typeof suffix !== "string") return "原文和前后文要是字符串";
  const q = normalize(quote);
  if (!q) return "原文是空的";
  if ([...q].length > QUOTE.max) return `原文超过 ${QUOTE.max} 字`;
  // 前文留挨着原文的末尾那截，后文留开头那截。
  const n = QUOTE.context;
  return { kind: "quote", post, quote: q, prefix: [...prefix].slice(-n).join(""), suffix: [...suffix].slice(0, n).join("") };
}

// ---- 登录服务和前端之间传的东西（server/comments 给，src/site/comments 用） ----

export interface Author {
  login: string;
  avatar: string;
  url: string;
}

export interface Comment {
  id: string;
  url: string;
  author: Author | null;
  /** 博主本人（仓库的主人）。 */
  owner: boolean;
  createdAt: string;
  /** GitHub 渲染好的正文（它已经过滤过，能直接放进页面）。 */
  html: string;
  /** 被博主折叠了（垃圾、跑题）。 */
  minimized: boolean;
  replyCount: number;
  replies: Comment[];
}

export interface Thread {
  id: string;
  number: number;
  url: string;
  key: string;
  ref: ThreadRef;
  commentCount: number;
  comments: Comment[];
}

/** 一篇文章的帖子：文章帖（可能还没有）和各句的帖。 */
export interface PostThreads {
  post: Thread | null;
  quotes: Thread[];
}

/**
 * 一个还没有评论的帖子。`at`：GitHub 上的那个帖子（刚开的）；不给是页面上先有、GitHub 上还没开的（先喜欢了一句、
 * 正要发第一条评论），id 是空的。
 */
export function emptyThread(key: string, ref: ThreadRef, at: { id: string; number: number; url: string } = { id: "", number: 0, url: "" }): Thread {
  return { id: at.id, number: at.number, url: at.url, key, ref, commentCount: 0, comments: [] };
}

// ---- GitHub 上的一条评论怎么读：登录服务读列表、浏览器发完评论读回来，用同一份 ----

/** GraphQL 里一条评论要的字段。 */
export const COMMENT_FIELDS = `id url createdAt isMinimized bodyHTML authorAssociation
  author { login avatarUrl url }`;

/** GitHub 回来的一条评论（COMMENT_FIELDS 那些字段；读列表时还带着它的回复）。 */
export interface GitHubComment {
  id: string;
  url: string;
  createdAt: string;
  isMinimized: boolean;
  bodyHTML: string;
  authorAssociation: string;
  author: { login: string; avatarUrl: string; url: string } | null;
  replies?: { totalCount?: number; nodes?: GitHubComment[] };
}

export function toComment(c: GitHubComment): Comment {
  return {
    id: c.id,
    url: c.url,
    author: c.author ? { login: c.author.login, avatar: c.author.avatarUrl, url: c.author.url } : null,
    owner: c.authorAssociation === "OWNER",
    createdAt: c.createdAt,
    html: c.bodyHTML,
    minimized: c.isMinimized,
    replyCount: c.replies?.totalCount ?? 0,
    replies: (c.replies?.nodes ?? []).map(toComment),
  };
}

// ---- 登录：登录服务交给浏览器的东西，和两边约好的两个名字 ----

/** 登录换来的东西，交给读者的浏览器。时间都换成绝对的毫秒，浏览器好判断过没过期。 */
export interface Grant {
  token: string;
  /** 令牌什么时候过期（GitHub App 的用户令牌 8 小时）。0 表示不过期。 */
  expiresAt: number;
  refresh: string;
  refreshExpiresAt: number;
}

/** 小窗口登录好了，用 postMessage 把 Grant（没登录上是 { error }）交给原来那页：消息里的键。 */
export const LOGIN_MESSAGE = "anchoriteLogin";

/** 整页去登录的，回文章时网址 # 后面带着一次性的码：「#comments-login=码」。 */
export const LOGIN_HASH = "comments-login";

// ---- 喜欢：不登录也能点，登录服务记数（server/comments/likes.ts） ----
//
// 喜欢只是点一下表个态，先登录太重；写评论要公开署名，才要登录。所以喜欢不用 GitHub 上的心，
// 由登录服务自己记：每个浏览器第一次点时生成一个随机记号（reader），存在本机；同一个记号对同一样东西只算一次，再点是取消。

/**
 * 一篇文章上的喜欢：每样东西几个人喜欢（键见下面），被喜欢过的句子（还没人评论过的句子没有帖子，页面靠它的原文和前后文
 * 找回位置、画线），这个浏览器喜欢过哪些。
 */
export interface LikeSet {
  counts: Record<string, number>;
  quotes: QuoteThread[];
  mine: string[];
}

/** 喜欢一条评论的键：c: 加 GitHub 上那条评论的 id。整篇、一句话的键和帖子同名（threadKey）。 */
export function commentLikeKey(id: string): string {
  return `c:${id}`;
}

/** 浏览器自己生成的记号：16 到 64 个 base64url 字符（前端用 16 个随机字节，22 个字符）。 */
const READER = /^[A-Za-z0-9_-]{16,64}$/;
/** GitHub 的节点 id：字母、数字、下划线、= 和 -。 */
const COMMENT_KEY = /^c:[A-Za-z0-9_=-]{1,120}$/;

export function isReader(x: unknown): x is string {
  return typeof x === "string" && READER.test(x);
}

/** 点一下喜欢（或取消）：哪篇文章、喜欢的是什么（key）、喜欢还是取消、谁（reader）；一句话的连同原文和前后文。 */
export interface LikeAsk {
  post: string;
  key: string;
  on: boolean;
  reader: string;
  ref?: QuoteThread;
}

/**
 * 浏览器送来的「喜欢」像不像样：像样就整理好返回，不像样返回一句为什么。键要对得上：整篇就是文章 id；一句话要带着
 * 那一句的描述，键是它的 threadKey，文章是同一篇；评论是 c: 加 id。只看形状，不管文章、那一句在不在（登录服务去问博客）。
 */
export function checkLike(x: unknown): LikeAsk | string {
  if (typeof x !== "object" || x === null) return "不是一个对象";
  const o = x as Record<string, unknown>;
  const post = checkRef({ kind: "post", post: o.post });
  if (typeof post === "string") return post;
  if (typeof o.on !== "boolean") return "不知道是喜欢还是取消";
  if (!isReader(o.reader)) return "记号不对";
  const key = o.key;
  if (typeof key !== "string") return "不知道喜欢的是什么";
  const base = { post: post.post, key, on: o.on, reader: o.reader };
  if (key === post.post || COMMENT_KEY.test(key)) return base;
  const ref = checkRef(o.ref);
  if (typeof ref === "string") return ref;
  if (ref.kind !== "quote" || ref.post !== post.post || threadKey(ref) !== key) return "喜欢的那一句对不上";
  return { ...base, ref };
}

// ---- 外面来的东西用之前先看形状：登录服务的回答、GitHub 的回答、浏览器里存着的 ----
//
// 只看用得到的字段是不是那个类型，多出来的不管。形状不对的整份不要：调用的那一处当成出错（读评论）或者当成没有（本机存的）。

type Fields = Record<string, unknown>;
const isFields = (x: unknown): x is Fields => typeof x === "object" && x !== null && !Array.isArray(x);
const isText = (x: unknown): x is string => typeof x === "string";
const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isListOf = <T>(x: unknown, each: (v: unknown) => v is T): x is T[] => Array.isArray(x) && x.every(each);

export function isAuthor(x: unknown): x is Author {
  return isFields(x) && isText(x.login) && isText(x.avatar) && isText(x.url);
}

export function isComment(x: unknown): x is Comment {
  return (
    isFields(x) &&
    isText(x.id) &&
    isText(x.url) &&
    (x.author === null || isAuthor(x.author)) &&
    typeof x.owner === "boolean" &&
    isText(x.createdAt) &&
    isText(x.html) &&
    typeof x.minimized === "boolean" &&
    isNumber(x.replyCount) &&
    isListOf(x.replies, isComment)
  );
}

/** 帖子描述：和 checkRef 收的是同一种（它认得出来就行）。 */
function isRef(x: unknown): x is ThreadRef {
  return typeof checkRef(x) !== "string";
}

function isQuoteRef(x: unknown): x is QuoteThread {
  return isFields(x) && x.kind === "quote" && isRef(x);
}

export function isThread(x: unknown): x is Thread {
  return (
    isFields(x) &&
    isText(x.id) &&
    isNumber(x.number) &&
    isText(x.url) &&
    isText(x.key) &&
    isRef(x.ref) &&
    isNumber(x.commentCount) &&
    isListOf(x.comments, isComment)
  );
}

export function isPostThreads(x: unknown): x is PostThreads {
  return isFields(x) && (x.post === null || isThread(x.post)) && isListOf(x.quotes, isThread);
}

export function isLikeSet(x: unknown): x is LikeSet {
  return isFields(x) && isFields(x.counts) && Object.values(x.counts).every(isNumber) && isListOf(x.quotes, isQuoteRef) && isListOf(x.mine, isText);
}

export function isGrant(x: unknown): x is Grant {
  return isFields(x) && isText(x.token) && isNumber(x.expiresAt) && isText(x.refresh) && isNumber(x.refreshExpiresAt);
}

export function isGitHubComment(x: unknown): x is GitHubComment {
  if (!isFields(x)) return false;
  const a = x.author;
  const r = x.replies;
  return (
    isText(x.id) &&
    isText(x.url) &&
    isText(x.createdAt) &&
    typeof x.isMinimized === "boolean" &&
    isText(x.bodyHTML) &&
    isText(x.authorAssociation) &&
    (a === null || (isFields(a) && isText(a.login) && isText(a.avatarUrl) && isText(a.url))) &&
    (r === undefined || (isFields(r) && (r.totalCount === undefined || isNumber(r.totalCount)) && (r.nodes === undefined || isListOf(r.nodes, isGitHubComment))))
  );
}
