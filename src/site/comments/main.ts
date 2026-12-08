// 评论：文章页每次换进来（route 事件）接上这一篇，离开时收掉。
//
// 先把正文的字连成一串（text.ts），读评论（api.ts），找回每一句的位置（page.ts），再摆线和气泡（marks.ts）、
// 文末那一块（section.ts），装上选字的小条（bar.ts）和点气泡出来的浮层（pop.ts）。
// 整页去登录回来的（小窗口被拦了）：网址上带着 #comments-login，拿它换令牌；登录前写着的字照记下的放回原来那一块。
// 小窗口登录，原来那页还停在同一篇上时，带过来的只是 # 后面那截、页面不重新加载：hashchange 也听。

import { onRoute } from "../../motion/route.ts";
import { ApiError, makeApi, type Api } from "./api.ts";
import { makeBar } from "./bar.ts";
import type { Composer } from "./compose.ts";
import { makeMarks } from "./marks.ts";
import { anchorAll, changed, takeKept, takeLikes, type Kept, type Page } from "./page.ts";
import { makePop } from "./pop.ts";
import { makeSection } from "./section.ts";
import { buildMap } from "./text.ts";
import { threadKey } from "../../lib/thread.ts";

const api: Api | null = makeApi();
/** 喜欢没读到：隔这么久（毫秒）在后台再读一次，一次比一次久；都没读到就等网络回来、页面回到前台时再读。 */
const LIKES_RETRY = [3000, 10000, 30000];
let stop: (() => void) | null = null;

function init(): void {
  stop?.();
  stop = null;
  if (!api) return;
  const main = document.querySelector<HTMLElement>("main[data-swap]");
  const article = main?.querySelector<HTMLElement>("article[data-post]");
  const body = article?.querySelector<HTMLElement>(".post-body");
  const prose = body?.querySelector<HTMLElement>(".prose");
  const sectionEl = body?.querySelector<HTMLElement>("[data-comments]");
  if (!article || !body || !prose || !sectionEl) return;

  // 后退回来的页面可能是离开那一刻的一份拷贝（src/motion/route.ts 存的），上一回加的东西还在里面：
  // 线和气泡那一层、小条、浮层、句尾的插槽（插槽把文本节点切开了，拿掉以后合回去）、文末填进去的。先清掉。
  for (const el of body.querySelectorAll("[data-comments-ui]")) {
    const parent = el.parentNode;
    el.remove();
    parent?.normalize();
  }
  for (const el of sectionEl.querySelectorAll(":scope > :not(.comments-title, .comments-nojs), .comments-count")) el.remove();
  delete sectionEl.dataset.ready;

  const ac = new AbortController();
  const p: Page = {
    api,
    post: article.dataset.post!,
    body,
    prose,
    map: buildMap(prose),
    data: { post: null, quotes: [] },
    anchors: new Map(),
    orphans: [],
    likes: new Map(),
    mine: new Set(),
    wants: new Map(),
    syncs: new Map(),
    touched: new Set(),
    likeMissed: new Map(),
    me: api.me(),
    signal: ac.signal,
    listeners: new Set(),
    drafts: new Map(),
    sending: new WeakSet(),
    failed: new Map(),
    boxes: new Map(),
  };
  let pop: ReturnType<typeof makePop> | null = null;
  const marks = makeMarks(p, (key) => pop?.toggle(key, false));
  pop = makePop(p, marks);
  const section = makeSection(p, sectionEl, marks);
  const bar = makeBar(p, marks);

  // 数据变了：线和气泡跟着变（一句话多了一条、有人喜欢了）。
  p.listeners.add((c) => {
    if (c.kind === "load") marks.refresh(true);
    else if (c.kind === "thread" || c.kind === "heart") marks.refresh();
  });

  // 页面打开以后读者自己动过没有（滚、按键、按下鼠标）：动过了，评论读进来时就不把页面拉到接着写的那一块、
  // 也不把光标放进去（放进看不见的框，读者按空格翻页就打进去了），只把字放回去、框展开（第 10 条）。
  let moved = false;
  // 按下鼠标也算（拖滚动条、中键滚动不发 wheel）；不听 scroll：浏览器刷新时恢复滚动位置也会发。
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"] as const) addEventListener(type, () => (moved = true), { once: true, passive: true, signal: ac.signal });

  /**
   * 去读喜欢。先接住结果（成或败）：评论还没回来时它要是先失败了，不算没人管的失败。从这一刻起读者动过的心记在 touched
   * 里，读回来的那份不盖掉它们（page.ts 的 takeLikes）。
   */
  const readLikes = () => {
    // 还在对的那几样留着：它们的回应可能比这一次读更晚到（服务先处理读、后处理喜欢）。
    p.touched = new Set(p.syncs.keys());
    return api.likes(p.post).then(
      (got) => got,
      () => null,
    );
  };

  /**
   * 喜欢读回来了：摆上去（读进来的，线和气泡直接摆好，不从无到有长出来）。没读到：什么也不说（原来在心后面说「喜欢的数
   * 没读到。再读一次」，用户看了说一个喜欢后面跟一长串小字特别奇怪），心照常在、照常能点，后台隔一会儿再读
   * （LIKES_RETRY），几次都没读到就等网络回来、页面回到前台时再读；读到了照常摆上。
   */
  let likesTry = 0;
  let likesIn = false;
  let likesReading = false;
  const rereadLikes = () => {
    if (ac.signal.aborted || likesIn || likesReading) return;
    likesReading = true;
    void readLikes().then((got) => {
      likesReading = false;
      placeLikes(got);
    });
  };
  addEventListener("online", rereadLikes, { signal: ac.signal });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && rereadLikes(), { signal: ac.signal });
  const placeLikes = (got: Awaited<ReturnType<typeof readLikes>>) => {
    if (ac.signal.aborted) return;
    if (!got) {
      if (likesTry < LIKES_RETRY.length) setTimeout(rereadLikes, LIKES_RETRY[likesTry++]);
      return;
    }
    likesIn = true;
    takeLikes(p, got);
    anchorAll(p);
    changed(p, { kind: "load" });
  };

  const load = async () => {
    section.loading();
    // 评论和喜欢一起去读，各自回来各自放：喜欢慢、没读到，都不拦着评论（第 12 条）。
    const likes = readLikes();
    try {
      p.data = await api.load(p.post);
    } catch (e) {
      if (ac.signal.aborted) return;
      section.failed(e, load);
      return;
    }
    if (ac.signal.aborted) return;
    void likes.then(placeLikes);
    anchorAll(p);
    section.render();
    changed(p, { kind: "load" });
    const k = takeKept(p.post);
    const box = k ? reopen(k) : null;
    await resume(k?.login ? box : null);
  };

  /**
   * 写评论的框没加载出来、读者点了刷新，或者点了「登录」、小窗口被拦、整页跳去登录：回来以后重新打开之前写着的那一块，
   * 字放回去，返回那个框。那一块找不到了（文章改过、那一句锚不上了，要回复的那条没了）：字放进文末的框，框里说一句
   * 为什么，不让字悄悄没了（第 7 条）。
   */
  const reopen = (k: Kept): Composer | null => {
    if (k.where === "post") return section.resume(k.text, undefined, !moved);
    let box: Composer | null | undefined;
    if (k.where === "quote") box = bar.resume(k.ref, k.text, !moved) ? p.boxes.get(threadKey(k.ref)) : null;
    else if (k.where === "pop") box = pop?.resume(k.key, k.text, undefined, !moved) ? p.boxes.get(k.key) : null;
    else if (k.pop) {
      // 浮层里那一句的回复：那一条还在就开浮层、开它的回复框；不在了，字放进这一句浮层里写评论的框（还是这一句）。
      const t = p.anchors.get(k.pop)?.thread;
      const there = t?.comments.some((c) => c.id === k.id || c.replies.some((r) => r.id === k.id));
      if (there) box = replyIn(pop?.resume(k.pop)?.querySelector<HTMLElement>(`.cm-item[data-id="${CSS.escape(k.id)}"]`), k.text);
      else box = pop?.resume(k.pop, k.text, "要回复的那一条找不到了，写的字放在这里了，发出去是对这一句说的。", !moved) ? p.boxes.get(k.pop) : null;
    } else {
      const item = sectionEl.querySelector<HTMLElement>(`.cm-item[data-id="${CSS.escape(k.id)}"]`);
      box = replyIn(item, k.text);
      // 文末的评论在页面下面：刷新时浏览器恢复滚动位置那一刻评论还没读进来，可能停不到这里。滚到屏幕中间：
      // 这一刻回复框还是 0 高，长开以后下面还要一截。读者已经自己滚开了就不拉过去（第 10 条）。
      if (item && !moved) item.scrollIntoView({ block: "center" });
    }
    if (box) return box;
    // 那一块找不到了：字放进文末对整篇的框，说清楚发出去的意思变了（对整篇说、是一条新评论）。
    return section.resume(k.text, k.where === "reply" ? "要回复的那一条找不到了，写的字放在这里了，发出去是一条新评论。" : "原来那一句找不到了（文章可能改过），写的字放在这里了，发出去是对整篇说的。", !moved);
  };
  /** 打开这一条的回复框、字放进去，返回那个框（list.ts 的 cm-reply）。 */
  const replyIn = (item: HTMLElement | null | undefined, text: string): Composer | null => {
    if (!item) return null;
    const detail: { text: string; focus: boolean; box?: Composer | null } = { text, focus: !moved };
    item.dispatchEvent(new CustomEvent("cm-reply", { detail }));
    return detail.box ?? null;
  };

  /**
   * 整页登录回来：换令牌，登好了各处的框由「登录」原地变回「发送」。写着的字和那一块在 load 里已经照登录前记下的放回去了
   * （和刷新回来是同一份记录，page.ts 的 signIn）。box：放回去的那个框，是去登录之前记的（Kept.login）：没登上（码过期、
   * 用过了，在 GitHub 上点了取消、没登就回来了），在这个框里说，「登录」就在旁边（第 7 条）。
   */
  const resume = async (box: Composer | null = null) => {
    let why = "没登录上，再点一下登录。";
    try {
      const me = await api.resume();
      if (ac.signal.aborted) return;
      if (me) {
        p.me = me;
        changed(p, { kind: "me" });
        return;
      }
    } catch (e) {
      if (ac.signal.aborted) return;
      if (e instanceof ApiError) why = `没登录上：${e.message}，再点一下登录。`;
    }
    if (box && !p.me) box.note(why, true);
  };
  addEventListener("hashchange", () => resume(), { signal: ac.signal });

  load();

  stop = () => {
    ac.abort();
    bar.stop();
    pop?.stop();
    marks.stop();
    section.stop();
    p.listeners.clear();
  };
}

init();
onRoute(init);
