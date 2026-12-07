// 文末的评论：对整篇说的话，和对各句说的话（每一组上面是那一句的原文，点它回到正文里那一句）。
// 找不回位置的句子（文章改过）也在这里，原文划掉。
//
// 构建时页面上只有标题和一个去 GitHub 看的链接（没有 JS 也能找到评论，第 9 条）；脚本接管以后换成下面这些。
// 读评论时一句「正在读评论……」；读不到：原地说为什么，旁边「再读一次」（第 7 条）。

import { pressable } from "../../motion/press.ts";
import { yieldScroll } from "../../motion/raise.ts";
import { ApiError } from "./api.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { h } from "./dom.ts";
import { grow } from "./grow.ts";
import { appendMissing, heartButton, renderComment, renderList } from "./list.ts";
import type { Marks } from "./marks.ts";
import { post, saveKept, type Change, type Page } from "./page.ts";
import { rangeOf } from "./text.ts";

export interface Section {
  loading(): void;
  failed(e: unknown, retry: () => void): void;
  /** 喜欢读没读到（p.likesMissing）照着说：没读到在「喜欢这一篇」旁边说一句，旁边是再读一次；读到了收掉。 */
  likesNote(): void;
  render(): void;
  /** 整页登录回来，接着写对整篇的那条。 */
  /** 接着写：text 放进写评论的框、光标进去、滚到这里。note：框里说一句（字是从哪儿搬过来的）。 */
  resume(text: string, note?: string, bring?: boolean): void;
  stop(): void;
}

export function makeSection(p: Page, el: HTMLElement, marks: Marks): Section {
  const title = el.querySelector<HTMLElement>(".comments-title");
  const count = h("span", { class: "comments-count" });
  title?.append(count);
  const status = h("p", { class: "comments-status", role: "status", "aria-live": "polite" });
  const head = h("div", { class: "comments-head" });
  const list = h("div", { class: "comments-main" });
  const quotes = h("div", { class: "comments-quotes" });
  el.append(head, status, list, quotes);
  el.dataset.ready = "";
  let composer: Composer | null = null;

  const paintCount = () => {
    const n = (p.data.post?.commentCount ?? 0) + p.data.quotes.reduce((s, t) => s + t.commentCount, 0);
    count.textContent = n ? ` ${n}` : "";
  };

  /** 回到正文里那一句：滚过去，线和气泡深一下。 */
  const jump = (key: string) => {
    const a = p.anchors.get(key);
    if (!a) return;
    const r = rangeOf(p.map, a.start, a.end).getBoundingClientRect();
    const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    // 评论框正在收、页面正跟着落下来，或者点完了才开始收（src/motion/raise.ts）：页面归这一下，那边撒手、滚完以前
    // 也不再跟，不然平滑滚动头一帧就被它拽回去。
    yieldScroll();
    scrollTo({ top: scrollY + r.top - head - 48, behavior: "smooth" });
    marks.hot(key);
    setTimeout(() => marks.hot(null), 1600);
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
    quotes.replaceChildren();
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

  /** 喜欢的数没读到：「喜欢这一篇」旁边一句话、一个再读一次（照 p.likesMissing）。重画这一块时照样挂回去。 */
  const likesNote = () => {
    head.querySelector(".cm-likes-note")?.remove();
    const retry = p.likesMissing;
    if (!retry) return;
    const again = h("button", { type: "button", class: "cm-link", "data-press": true }, ["再读一次"]);
    pressable(again);
    again.addEventListener("click", retry);
    head.append(h("span", { class: "cm-error cm-likes-note", role: "status" }, ["喜欢的数没读到。", " ", again]));
  };

  const render = (text?: string) => {
    status.textContent = "";
    head.replaceChildren();
    const t = p.data.post;
    head.append(heartButton(p, () => p.post, "喜欢这一篇", "喜欢这一篇"));
    likesNote();
    const k = makeComposer({
      placeholder: "对这一篇说点什么",
      keep: (text) => saveKept({ post: p.post, where: "post", text }),
      text: text ?? composer?.value() ?? "",
      onSend: async (body, html) => {
        const { thread, comment } = await post(p, { kind: "post", post: p.post }, body, undefined, html);
        k.clear();
        if (!list.querySelector(".cm-list")) list.replaceChildren(renderList(p, null));
        const el = renderComment(p, thread, comment);
        list.querySelector(".cm-list")!.append(el);
        // 读者在这里发的：长出屏幕的那一截往上挤（src/motion/raise.ts）。别处发的补上来（take）不挤。
        grow(el, 1, undefined, {});
        paintCount();
      },
    });
    composer = k;
    head.append(k.el);
    list.replaceChildren(renderList(p, t));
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
      // 读的时候不写「正在读」：写评论的框已经能用，读到了评论从下面长出来（第 8 条：不加说明的小字）。
      status.textContent = "";
    },
    failed(e, retry) {
      const msg = e instanceof ApiError ? e.message : "评论服务出错了";
      const again = h("button", { type: "button", class: "cm-link", "data-press": true }, ["再读一次"]);
      pressable(again);
      again.addEventListener("click", retry);
      status.replaceChildren(`读不到评论：${msg}。`, " ", again);
    },
    likesNote,
    render: () => render(),
    resume(text, note, bring = true) {
      render(text);
      // bring：滚过来、光标放进去。读者已经去了别处就都不做，只把字放回去、框展开（第 10 条）。
      if (bring) composer?.focus();
      if (note) composer?.note(note);
      if (bring) el.scrollIntoView({ block: "start" });
    },
    stop() {
      p.listeners.delete(off);
      count.remove();
      for (const c of [head, status, list, quotes]) c.remove();
      delete el.dataset.ready;
    },
  };
}
