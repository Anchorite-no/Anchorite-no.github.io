// 评论：文章页每次换进来（route 事件）接上这一篇，离开时收掉。
//
// 先把正文的字连成一串（text.ts），读评论（api.ts），找回每一句的位置（page.ts），再摆线和气泡（marks.ts）、
// 文末那一块（section.ts），装上选字的小条（bar.ts）和点气泡出来的浮层（pop.ts）。
// 整页去登录回来的（小窗口被拦了）：网址上带着 #comments-login，拿它换令牌，接着写刚才没发出去的那一条。
// 小窗口登录，原来那页还停在同一篇上时，带过来的只是 # 后面那截、页面不重新加载：hashchange 也听。

import { makeApi, type Api } from "./api.ts";
import { makeBar } from "./bar.ts";
import { makeMarks } from "./marks.ts";
import { allIds, anchorAll, changed, takeKept, takePending, type Kept, type Page } from "./page.ts";
import { makePop } from "./pop.ts";
import { makeSection } from "./section.ts";
import { buildMap } from "./text.ts";

const api: Api | null = makeApi();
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
    mine: new Set(),
    me: api.me(),
    signal: ac.signal,
    listeners: new Set(),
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

  const load = async () => {
    section.loading();
    try {
      p.data = await api.load(p.post);
    } catch (e) {
      if (ac.signal.aborted) return;
      section.failed(e, load);
      return;
    }
    if (ac.signal.aborted) return;
    anchorAll(p);
    p.mine = await api.mine(allIds(p)).catch(() => new Set<string>());
    if (ac.signal.aborted) return;
    section.render();
    changed(p, { kind: "load" });
    const k = takeKept(p.post);
    if (k) reopen(k);
    await resume();
  };

  /** 写评论的框没加载出来、读者点了刷新：回来以后重新打开刷新前写着的那一块，字放回去。 */
  const reopen = (k: Kept) => {
    if (k.where === "post") section.resume(k.text);
    else if (k.where === "quote") bar.resume(k.ref, k.text);
    else if (k.where === "pop") pop?.resume(k.key, k.text);
    else {
      const root = k.pop ? pop?.resume(k.pop) : sectionEl;
      root?.querySelector(`.cm-item[data-id="${CSS.escape(k.id)}"]`)?.dispatchEvent(new CustomEvent("cm-reply", { detail: k.text }));
    }
  };

  /** 整页登录回来：换令牌，接着写刚才那一条。 */
  const resume = async () => {
    try {
      const me = await api.resume();
      if (!me || ac.signal.aborted) return;
      p.me = me;
      p.mine = await api.mine(allIds(p)).catch(() => p.mine);
      changed(p, { kind: "me" });
      const d = takePending(p.post);
      if (!d) return;
      if (d.ref.kind === "post") section.resume(d.text);
      else bar.resume(d.ref, d.text);
    } catch {
      // 码过期了、用过了：当没登录，读者再点一次登录就是。
    }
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
addEventListener("route", init);
