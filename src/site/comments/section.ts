// 文末的评论：对整篇说的话，和对各句说的话（每一组上面是那一句的原文，点它回到正文里那一句）。
// 找不回位置的句子（文章改过）也在这里，原文划掉。
//
// 构建时页面上只有标题和一个去 GitHub 看的链接（没有 JS 也能找到评论，先是一个好网页）；脚本接管以后换成下面这些。
// 读评论时不写「正在读」（写评论的框已经能用，读到了评论从下面长出来）；读不到：原地说为什么，旁边「再读一次」（失败在原地说清楚）。

import { COMMENT, moveAim, moveFreq } from "../../motion/feel.ts";
import { headOf } from "../../motion/head.ts";
import { run } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { yieldScroll } from "../raise.ts";
import { Spring } from "../../motion/spring.ts";
import { ApiError } from "./api.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { h } from "./dom.ts";
import { grow } from "./grow.ts";
import { appendMissing, dropReplies, heartButton, renderComment, renderList } from "./list.ts";
import type { Marks } from "./marks.ts";
import { saveKept } from "./drafts.ts";
import { authFor, post, type Change, type Page } from "./page.ts";
import { rangeOf } from "./text.ts";

export interface Section {
  loading(): void;
  failed(e: unknown, retry: () => void): void;
  render(): void;
  /**
   * 接着写对整篇的那条（刷新、整页登录回来）：text 放进写评论的框。note：框里说一句（字是从哪儿搬过来的）。
   * bring：滚到这里、光标放进去（读者已经去了别处就不做）。返回放回去的那个框。
   */
  resume(text: string, note?: string, bring?: boolean): Composer | null;
  stop(): void;
}

export function makeSection(p: Page, el: HTMLElement, marks: Marks): Section {
  const title = el.querySelector<HTMLElement>(".comments-title");
  const count = h("span", { class: "comments-count" });
  title?.append(count);
  const status = h("p", { class: "comments-status", role: "status", "aria-live": "polite" });
  // 「喜欢这一篇」和「评论」同一行，和评论同级，跟在标题、评论数后面
  // 隔开一点。挂在 .comments 下面，网格把它放到标题那一行（comments/end.css）。
  const like = h("div", { class: "comments-like" });
  title?.after(like);
  const head = h("div", { class: "comments-head" });
  const list = h("div", { class: "comments-main" });
  const quotes = h("div", { class: "comments-quotes" });
  el.append(head, status, list, quotes);
  el.dataset.ready = "";
  let composer: Composer | null = null;

  /**
   * 「喜欢这一篇」跟在评论数后面：数变了（发出第一条、9 条变 10 条），它从原地走到新位置，不一帧跳过去（速度不断）。
   * 画出来的位置先不变（平移补上排版的变化），再由弹簧走回 0；连着变几次，从此刻的位置和速度接着走。
   * 第一次画（读进来）不走：心和数是一起出现的。
   */
  const slide = new Spring(0);
  let sliding = false;
  let counted = false;
  const glide = (dt: number) => {
    slide.step(0, moveFreq(), dt, moveAim());
    if (!like.isConnected || slide.settled(0, 0.05)) {
      slide.hold(0);
      like.style.translate = "";
      sliding = false;
      return false;
    }
    like.style.translate = `${slide.x.toFixed(2)}px 0`;
    return true;
  };
  const paintCount = () => {
    const n = (p.data.post?.commentCount ?? 0) + p.data.quotes.reduce((s, t) => s + t.commentCount, 0);
    const text = n ? ` ${n}` : "";
    const first = !counted;
    counted = true;
    if (count.textContent === text) return;
    const moves = !first && like.isConnected && like.firstChild;
    const before = moves ? like.getBoundingClientRect().left : 0;
    count.textContent = text;
    if (!moves) return;
    const dx = like.getBoundingClientRect().left - before;
    if (Math.abs(dx) < 0.5) return;
    slide.shift(-dx);
    like.style.translate = `${slide.x.toFixed(2)}px 0`;
    if (!sliding) {
      sliding = true;
      run(glide);
    }
  };

  /** 回到正文里那一句：滚过去，线和气泡深一下。 */
  const jump = (key: string) => {
    const a = p.anchors.get(key);
    if (!a) return;
    const r = rangeOf(p.map, a.start, a.end).getBoundingClientRect();
    const head = headOf();
    // 评论框正在收、页面正跟着落下来，或者点完了才开始收（src/site/raise.ts）：页面归这一下，那边撒手、滚完以前
    // 也不再跟，不然平滑滚动头一帧就被它拽回去。
    yieldScroll();
    scrollTo({ top: scrollY + r.top - head - 48, behavior: "smooth" });
    marks.hot(key);
    setTimeout(() => marks.hot(null), COMMENT.flash * 1000);
  };

  /** 各句那一组：按句子记着，有新评论时往里加，不整块重画。 */
  const groups = new Map<string, HTMLElement>();
  const sub = h("h3", { class: "comments-sub" }, ["对句子的评论"]);

  const groupOf = (key: string): HTMLElement | null => {
    const a = p.anchors.get(key);
    if (!a || a.thread.ref.kind !== "quote") return null;
    const q = h("button", { type: "button", class: "cm-quote cm-quote-link", "data-press": true, "data-flat": true }, [a.thread.ref.quote]);
    pressable(q);
    q.addEventListener("click", () => jump(a.key));
    const g = h("div", { class: "comments-thread", "data-key": key }, [q, renderList(p, a.thread)]);
    groups.set(key, g);
    return g;
  };

  const renderQuotes = () => {
    const old = [...quotes.children];
    quotes.replaceChildren();
    for (const c of old) dropReplies(c);
    groups.clear();
    const live = [...p.anchors.values()].filter((a) => a.thread.commentCount > 0).sort((a, b) => a.start - b.start);
    const lost = p.orphans.filter((t) => t.commentCount > 0);
    if (!live.length && !lost.length) return;
    quotes.append(sub);
    for (const a of live) {
      const g = groupOf(a.key);
      if (g) quotes.append(g);
    }
    for (const t of lost) {
      if (t.ref.kind !== "quote") continue;
      quotes.append(
        h("div", { class: "comments-thread", "data-lost": true }, [
          // 文章改过、这句话找不回来了：原文划掉就是在说这件事，不另加小字。
          h("blockquote", { class: "cm-quote" }, [h("del", {}, [t.ref.quote])]),
          renderList(p, t),
        ]),
      );
    }
  };

  const render = (text?: string) => {
    status.textContent = "";
    head.replaceChildren();
    const t = p.data.post;
    // 心只建一次：重画这一块（整页登录回来接着写）时不换掉它，旁边「没点上」的话、正在溅的墨点都留着（同一个东西不换人）。
    if (!like.firstChild) like.append(heartButton(p, () => p.post, "喜欢这一篇", "喜欢这一篇"));
    const k = makeComposer({
      placeholder: "对这一篇说点什么",
      auth: authFor(p),
      // 读到底点开：框的底边不动，往上长（src/site/raise.ts）。
      lift: { stick: true },
      keep: (text) => saveKept({ post: p.post, where: "post", text }),
      text: text ?? composer?.value() ?? "",
      onSend: async (body, html) => {
        const { thread, comment } = await post(p, { kind: "post", post: p.post }, body, undefined, html);
        k.clear();
        if (!list.querySelector(".cm-list")) list.replaceChildren(renderList(p, null));
        const el = renderComment(p, thread, comment);
        list.querySelector(".cm-list")!.append(el);
        // 读者在这里发的：长出屏幕的那一截往上挤（src/site/raise.ts）。别处发的补上来（take）不挤。
        grow(el, 1, undefined, {});
        paintCount();
      },
    });
    // 换下来的那个框（重画这一块：整页登录、刷新回来接着写）不会再用：收掉，连同旧的评论里的回复框。
    composer?.dispose();
    composer = k;
    head.append(k.el);
    const old = [...list.children];
    list.replaceChildren(renderList(p, t));
    for (const c of old) dropReplies(c);
    renderQuotes();
    paintCount();
  };

  /**
   * 别处发了一条：等发的那一处自己放好（它在 await 之后放，这里晚一轮再看），这里还没有就加上、长出来。
   * 一句话第一次有评论：那一组按它在正文里的位置插进去，整组长出来。别的组、别的回复框一个不动。
   */
  const take = (c: Change) => {
    if (c.kind !== "thread" || !c.comment) return;
    const t = c.thread;
    const cm = c.comment;
    setTimeout(() => {
      if (!el.isConnected) return;
      paintCount();
      if (t.ref.kind === "post") {
        let l = list.querySelector<HTMLElement>(".cm-list");
        if (!l) list.replaceChildren((l = renderList(p, null)));
        appendMissing(p, l, t, cm, c.parent);
        return;
      }
      const old = groups.get(t.key);
      if (old) {
        appendMissing(p, old.querySelector<HTMLElement>(".cm-list")!, t, cm, c.parent);
        return;
      }
      const a = p.anchors.get(t.key);
      const g = groupOf(t.key);
      if (!a || !g) return;
      if (!sub.isConnected) quotes.prepend(sub);
      const after = [...groups.entries()].filter(([k]) => k !== t.key).map(([k, el]) => [p.anchors.get(k)?.start ?? Infinity, el] as const).find(([s]) => s > a.start);
      if (after) after[1].before(g);
      else {
        const lostFirst = quotes.querySelector("[data-lost]");
        if (lostFirst) lostFirst.before(g);
        else quotes.append(g);
      }
      grow(g);
    });
  };

  const off = (c: Change) => {
    if (!el.isConnected) return p.listeners.delete(off);
    take(c);
  };
  p.listeners.add(off);

  return {
    loading() {
      // 读的时候不写「正在读」：写评论的框已经能用，读到了评论从下面长出来（克制，不加说明的小字）。
      status.textContent = "";
    },
    failed(e, retry) {
      const msg = e instanceof ApiError ? e.message : "评论服务出错了";
      const again = h("button", { type: "button", class: "cm-link", "data-press": true }, ["再读一次"]);
      pressable(again);
      again.addEventListener("click", retry);
      status.replaceChildren(`读不到评论：${msg}。`, " ", again);
    },
    render: () => render(),
    resume(text, note, bring = true) {
      render(text);
      // bring：滚过来、光标放进去。读者已经去了别处就都不做，只把字放回去、框展开（不和浏览器抢）。
      if (bring) composer?.focus();
      if (note) composer?.note(note);
      if (bring) el.scrollIntoView({ block: "start" });
      return composer;
    },
    stop() {
      p.listeners.delete(off);
      count.remove();
      for (const c of [like, head, status, list, quotes]) c.remove();
      composer?.dispose();
      dropReplies(list);
      dropReplies(quotes);
      delete el.dataset.ready;
    },
  };
}
