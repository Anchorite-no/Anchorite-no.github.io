// 文末的评论：对整篇说的话，和对各句说的话（每一组上面是那一句的原文，点它回到正文里那一句）。
// 找不回位置的句子（文章改过）也在这里，原文划掉。
//
// 构建时页面上只有标题和一个去 GitHub 看的链接（没有 JS 也能找到评论，第 9 条）；脚本接管以后换成下面这些。
// 读评论时一句「正在读评论……」；读不到：原地说为什么，旁边「再读一次」（第 7 条）。

import { pressable } from "../../motion/press.ts";
import { ApiError } from "./api.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { h } from "./dom.ts";
import { grow } from "./grow.ts";
import { heartButton, renderComment, renderList } from "./list.ts";
import type { Marks } from "./marks.ts";
import { heartQuote, post, type Page } from "./page.ts";
import { rangeOf } from "./text.ts";

export interface Section {
  loading(): void;
  failed(e: unknown, retry: () => void): void;
  render(): void;
  /** 整页登录回来，接着写对整篇的那条。 */
  resume(text: string): void;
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
    scrollTo({ top: scrollY + r.top - head - 48, behavior: "smooth" });
    marks.hot(key);
    setTimeout(() => marks.hot(null), 1600);
  };

  const renderQuotes = () => {
    quotes.replaceChildren();
    const live = [...p.anchors.values()].filter((a) => a.thread.commentCount > 0).sort((a, b) => a.start - b.start);
    const lost = p.orphans.filter((t) => t.commentCount > 0);
    if (!live.length && !lost.length) return;
    quotes.append(h("h3", { class: "comments-sub" }, ["对句子的评论"]));
    for (const a of live) {
      if (a.thread.ref.kind !== "quote") continue;
      const q = h("button", { type: "button", class: "cm-quote cm-quote-link", "data-press": true, "data-flat": true }, [a.thread.ref.quote]);
      pressable(q);
      q.addEventListener("click", () => jump(a.key));
      quotes.append(h("div", { class: "comments-thread" }, [q, renderList(p, a.thread)]));
    }
    for (const t of lost) {
      if (t.ref.kind !== "quote") continue;
      quotes.append(
        h("div", { class: "comments-thread", "data-lost": true }, [
          h("blockquote", { class: "cm-quote" }, [h("del", {}, [t.ref.quote]), h("span", { class: "cm-lost" }, ["原文改过了"])]),
          renderList(p, t),
        ]),
      );
    }
  };

  const render = (text?: string) => {
    status.textContent = "";
    head.replaceChildren();
    const t = p.data.post;
    head.append(heartButton(p, () => p.data.post?.id ?? "", () => p.data.post?.hearts ?? 0, "喜欢这一篇", () => heartQuote(p, { kind: "post", post: p.post }), "喜欢这一篇"));
    const k = makeComposer({
      placeholder: "对这一篇说点什么",
      me: p.me,
      text: text ?? composer?.area.value ?? "",
      onSend: async (body) => {
        const { thread, comment } = await post(p, { kind: "post", post: p.post }, body);
        k.clear();
        if (!list.querySelector(".cm-list")) list.replaceChildren(renderList(p, null));
        const el = renderComment(p, thread, comment);
        list.querySelector(".cm-list")!.append(el);
        grow(el);
        paintCount();
      },
    });
    composer = k;
    head.append(k.el);
    list.replaceChildren(renderList(p, t));
    renderQuotes();
    paintCount();
  };

  const off = (c: { kind: string; thread?: { ref: { kind: string } } }) => {
    if (!el.isConnected) return p.listeners.delete(off);
    if (c.kind === "me") composer?.setMe(p.me);
    if (c.kind === "thread" && c.thread?.ref.kind === "quote") {
      renderQuotes();
      paintCount();
    }
  };
  p.listeners.add(off);

  return {
    loading() {
      status.textContent = "正在读评论……";
    },
    failed(e, retry) {
      const msg = e instanceof ApiError ? e.message : "评论服务出错了";
      const again = h("button", { type: "button", class: "cm-link", "data-press": true }, ["再读一次"]);
      pressable(again);
      again.addEventListener("click", retry);
      status.replaceChildren(`读不到评论：${msg}。`, " ", again);
    },
    render: () => render(),
    resume(text) {
      render(text);
      composer?.focus();
      el.scrollIntoView({ block: "start" });
    },
    stop() {
      p.listeners.delete(off);
      count.remove();
      for (const c of [head, status, list, quotes]) c.remove();
      delete el.dataset.ready;
    },
  };
}
