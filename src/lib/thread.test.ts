import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkLike,
  checkRef,
  commentLikeKey,
  emptyThread,
  hash,
  isAuthor,
  isComment,
  isGitHubComment,
  isGrant,
  isLikeSet,
  isPostThreads,
  isReader,
  isThread,
  normalize,
  parseThreadBody,
  QUOTE,
  quoteHref,
  threadBody,
  threadKey,
  threadTitle,
  toComment,
  type QuoteThread,
} from "./thread.ts";

const site = "https://example.github.io";
const q: QuoteThread = {
  kind: "quote",
  post: "how-the-date-flies",
  quote: "弹簧的状态就是动画的进度",
  prefix: "能动的东西都挂在弹簧上：",
  suffix: "，半路改了目标",
};

test("哈希：同一段字总是同一个，换一个字就不同", () => {
  assert.equal(hash("弹簧"), hash("弹簧"));
  assert.notEqual(hash("弹簧"), hash("弹黄"));
  assert.match(hash(""), /^[0-9a-z]+$/);
});

test("帖子的名字只看文章和原文，前后文不算", () => {
  assert.equal(threadKey({ kind: "post", post: "a" }), "a");
  assert.equal(threadKey(q), threadKey({ ...q, prefix: "别的", suffix: "" }));
  assert.notEqual(threadKey(q), threadKey({ ...q, quote: "别的话" }));
  assert.notEqual(threadKey(q), threadKey({ ...q, post: "b" }));
});

test("标题：文章帖是 id；一句话的帖是「id ¶ 原文」，长的截断", () => {
  assert.equal(threadTitle({ kind: "post", post: "notes/a" }), "notes/a");
  assert.equal(threadTitle(q), "how-the-date-flies ¶ 弹簧的状态就是动画的进度");
  const long = threadTitle({ ...q, quote: "字".repeat(80) });
  assert.equal(long, `how-the-date-flies ¶ ${"字".repeat(QUOTE.title)}…`);
});

test("正文写进去再读出来是同一个帖子", () => {
  for (const t of [{ kind: "post" as const, post: "notes/a" }, q]) {
    const back = parseThreadBody(threadBody(site, t));
    assert.deepEqual(back, { ...t, key: threadKey(t) });
  }
});

test("原文里有「-->」也不会把注释截断", () => {
  const t = { ...q, quote: "箭头 --> 和 <!-- 都是字" };
  const body = threadBody(site, t);
  assert.equal(body.match(/-->/g)?.length, 2, "引文一处、注释结尾一处");
  assert.deepEqual(parseThreadBody(body), { ...t, key: threadKey(t) });
});

test("不是博客开的帖子认不出", () => {
  assert.equal(parseThreadBody("随便一个帖子"), null);
  assert.equal(parseThreadBody("<!-- anchorite {坏的 json} -->"), null);
  assert.equal(parseThreadBody('<!-- anchorite {"post":"a","kind":"别的"} -->'), null);
});

test("跳到那一句的链接：短句整句写，长句写头尾，连字符和逗号转义", () => {
  assert.equal(quoteHref(site, { ...q, quote: "a-b, c" }), `${site}/posts/how-the-date-flies/#:~:text=a%2Db%2C%20c`);
  const long = quoteHref(site, { ...q, quote: "一二三四五六七八九十" + "中".repeat(20) + "甲乙丙丁戊己庚辛壬癸" });
  assert.ok(long.endsWith(`#:~:text=${encodeURIComponent("一二三四五六七八九十")},${encodeURIComponent("甲乙丙丁戊己庚辛壬癸")}`));
});

test("外面送来的描述：收拾空白，截短前后文，坏的说清楚为什么", () => {
  assert.equal(normalize("  弹簧\n  的状态 "), "弹簧 的状态");
  assert.deepEqual(checkRef({ kind: "quote", post: "a", quote: " 一句\n话 ", prefix: "x".repeat(50) + "前", suffix: "后" + "y".repeat(50) }), {
    kind: "quote",
    post: "a",
    quote: "一句 话",
    prefix: "x".repeat(QUOTE.context - 1) + "前",
    suffix: "后" + "y".repeat(QUOTE.context - 1),
  });
  assert.deepEqual(checkRef({ kind: "post", post: "notes/第一篇" }), { kind: "post", post: "notes/第一篇" });
  assert.equal(typeof checkRef(null), "string");
  assert.equal(typeof checkRef({ kind: "post", post: "../etc" }), "string");
  assert.equal(typeof checkRef({ kind: "post", post: "a b" }), "string");
  assert.equal(typeof checkRef({ kind: "quote", post: "a", quote: "   ", prefix: "", suffix: "" }), "string");
  assert.equal(typeof checkRef({ kind: "quote", post: "a", quote: "字".repeat(QUOTE.max + 1), prefix: "", suffix: "" }), "string");
});

test("一句多长：收拾完空白以后按字数算（选字的小条用同一条规则决定心、评论能不能点）", () => {
  const quote = (q: string) => checkRef({ kind: "quote", post: "a", quote: q, prefix: "", suffix: "" });
  // 跨段选的：段落之间的换行、缩进收成一个空格（空格也算一个字），正好上限的照收，多一个字就不收。
  const half = "字".repeat(QUOTE.max / 2);
  assert.equal(typeof quote(`${half.slice(1)}\n\n    ${half}`), "object");
  assert.equal(typeof quote(`${half}\n\n    ${half}`), "string");
  // 按字数，不按 UTF-16 的长度：一个表情是一个字。
  assert.equal(typeof quote("😀".repeat(QUOTE.max)), "object");
  assert.equal(typeof quote("😀".repeat(QUOTE.max + 1)), "string");
});

test("GitHub 的一条评论：读列表时带着回复；发完读回来的没有回复那一段，回复数是 0", () => {
  const raw = {
    id: "DC_1",
    url: "https://github.com/x/y/discussions/1#discussioncomment-1",
    createdAt: "2026-12-08T00:00:00Z",
    isMinimized: false,
    bodyHTML: "<p>好</p>",
    authorAssociation: "OWNER",
    author: { login: "a", avatarUrl: "https://avatars.example/a", url: "https://github.com/a" },
  };
  assert.deepEqual(toComment(raw), {
    id: "DC_1",
    url: raw.url,
    author: { login: "a", avatar: "https://avatars.example/a", url: "https://github.com/a" },
    owner: true,
    createdAt: raw.createdAt,
    html: "<p>好</p>",
    minimized: false,
    replyCount: 0,
    replies: [],
  });
  // 回复：账号注销了的没有作者。一共 12 条、这一页只取到 1 条。
  const reply = { ...raw, id: "DC_2", author: null, authorAssociation: "NONE" };
  const top = toComment({ ...raw, replies: { totalCount: 12, nodes: [reply] } });
  assert.equal(top.replyCount, 12);
  assert.deepEqual(
    top.replies.map((r) => [r.id, r.author, r.owner, r.replies.length]),
    [["DC_2", null, false, 0]],
  );
});

test("还没有评论的帖子：没开的 id 是空的；刚开的带着 GitHub 上的 id、编号、网址，多带的字段不进去", () => {
  const key = threadKey(q);
  assert.deepEqual(emptyThread(key, q), { id: "", number: 0, url: "", key, ref: q, commentCount: 0, comments: [] });
  const fromService = { id: "D_1", number: 7, url: "https://github.com/x/y/discussions/7", key: "别的名字" };
  assert.deepEqual(emptyThread(key, q, fromService), { id: "D_1", number: 7, url: fromService.url, key, ref: q, commentCount: 0, comments: [] });
});

test("喜欢：整篇、一句话、一条评论的键；一句话要带着对得上的原文", () => {
  const reader = "AbCdEfGhIjKlMnOpQrStUv";
  assert.ok(isReader(reader));
  assert.ok(!isReader("short"));
  assert.ok(!isReader("有中文有中文有中文有中文有中文有中文"));
  assert.deepEqual(checkLike({ post: "how-it-moves", key: "how-it-moves", on: true, reader }), { post: "how-it-moves", key: "how-it-moves", on: true, reader });
  const ref: QuoteThread = { kind: "quote", post: "how-it-moves", quote: "反馈最先落在按钮上。", prefix: "前文", suffix: "后文" };
  const ok = checkLike({ post: "how-it-moves", key: threadKey(ref), on: false, reader, ref });
  assert.ok(typeof ok !== "string" && ok.ref?.quote === ref.quote && ok.on === false);
  assert.equal(typeof checkLike({ post: "how-it-moves", key: commentLikeKey("DC_kwDOAbc123"), on: true, reader }), "object");
  // 键和原文对不上、原文是别的文章的、没带原文、记号不对、on 不是布尔：都不收。
  assert.equal(checkLike({ post: "how-it-moves", key: "how-it-moves#zzz", on: true, reader, ref }), "喜欢的那一句对不上");
  assert.equal(checkLike({ post: "how-it-moves", key: threadKey({ ...ref, post: "other" }), on: true, reader, ref: { ...ref, post: "other" } }), "喜欢的那一句对不上");
  assert.equal(typeof checkLike({ post: "how-it-moves", key: threadKey(ref), on: true, reader }), "string");
  assert.equal(checkLike({ post: "how-it-moves", key: "how-it-moves", on: true, reader: "x" }), "记号不对");
  assert.equal(checkLike({ post: "how-it-moves", key: "how-it-moves", on: "yes", reader }), "不知道是喜欢还是取消");
  assert.equal(typeof checkLike({ post: "../etc", key: "../etc", on: true, reader }), "string");
});

test("登录服务回来的帖子：形状对才收；缺字段、类型不对、里面有一条坏评论，整份不收", () => {
  const author = { login: "a", avatar: "https://avatars.example/a", url: "https://github.com/a" };
  const reply = { id: "DC_2", url: "u", author: null, owner: false, createdAt: "t", html: "<p>回</p>", minimized: false, replyCount: 0, replies: [] };
  const comment = { ...reply, id: "DC_1", author, owner: true, replyCount: 1, replies: [reply] };
  const thread = { ...emptyThread(threadKey(q), q, { id: "D_1", number: 1, url: "u" }), commentCount: 1, comments: [comment] };
  assert.ok(isAuthor(author));
  assert.ok(isComment(comment));
  assert.ok(isThread(thread));
  assert.ok(isPostThreads({ post: null, quotes: [thread] }));
  assert.ok(isPostThreads({ post: { ...thread, ref: { kind: "post", post: q.post } }, quotes: [] }));
  // 多出来的字段不管。
  assert.ok(isThread({ ...thread, extra: 1 }));

  for (const bad of [null, undefined, "x", [], {}, { post: null }, { quotes: [] }, { post: null, quotes: {} }, { post: 1, quotes: [] }]) assert.ok(!isPostThreads(bad), JSON.stringify(bad));
  assert.ok(!isPostThreads({ post: null, quotes: [{ ...thread, id: 1 }] }));
  assert.ok(!isThread({ ...thread, ref: { kind: "quote", post: q.post } }));
  assert.ok(!isThread({ ...thread, number: "1" }));
  assert.ok(!isThread({ ...thread, commentCount: Number.NaN }));
  assert.ok(!isThread({ ...thread, comments: [{ ...comment, replies: [{ ...reply, html: null }] }] }));
  assert.ok(!isComment({ ...comment, author: { login: "a" } }));
  assert.ok(!isComment({ ...comment, owner: "yes" }));
  assert.ok(!isComment({ ...comment, replies: undefined }));
  assert.ok(!isAuthor([]));
});

test("登录服务回来的喜欢：数是数、句子认得出来、我喜欢过的是一串字", () => {
  assert.ok(isLikeSet({ counts: {}, quotes: [], mine: [] }));
  assert.ok(isLikeSet({ counts: { [threadKey(q)]: 2, "c:DC_1": 1 }, quotes: [q], mine: ["c:DC_1"] }));
  for (const bad of [
    null,
    [],
    { counts: {}, quotes: [] },
    { counts: [], quotes: [], mine: [] },
    { counts: { a: "2" }, quotes: [], mine: [] },
    { counts: { a: Number.POSITIVE_INFINITY }, quotes: [], mine: [] },
    { counts: {}, quotes: [{ kind: "post", post: q.post }], mine: [] },
    { counts: {}, quotes: [{ ...q, quote: "" }], mine: [] },
    { counts: {}, quotes: [], mine: [1] },
  ])
    assert.ok(!isLikeSet(bad), JSON.stringify(bad));
});

test("登录换来的令牌：四样都在、类型对才收", () => {
  const g = { token: "t", expiresAt: 0, refresh: "", refreshExpiresAt: 0 };
  assert.ok(isGrant(g));
  assert.ok(isGrant({ ...g, me: { login: "a" } }));
  for (const bad of [null, "t", {}, { ...g, token: undefined }, { ...g, expiresAt: "0" }, { ...g, refresh: null }, { error: "没登录上" }]) assert.ok(!isGrant(bad), JSON.stringify(bad));
});

test("GitHub 回来的一条评论：toComment 要的字段都在才收；回复那一段可以没有", () => {
  const raw = { id: "DC_1", url: "u", createdAt: "t", isMinimized: false, bodyHTML: "<p>好</p>", authorAssociation: "NONE", author: null };
  assert.ok(isGitHubComment(raw));
  assert.ok(isGitHubComment({ ...raw, author: { login: "a", avatarUrl: "x", url: "y" }, replies: { totalCount: 1, nodes: [raw] } }));
  assert.ok(isGitHubComment({ ...raw, replies: {} }));
  for (const bad of [null, {}, { ...raw, bodyHTML: undefined }, { ...raw, author: undefined }, { ...raw, author: { login: "a" } }, { ...raw, isMinimized: 0 }, { ...raw, replies: { nodes: [{}] } }, { ...raw, replies: { totalCount: "1" } }])
    assert.ok(!isGitHubComment(bad), JSON.stringify(bad));
});
