// 一条评论长什么样：头像、名字、（博主）、多久以前、正文；下面是喜欢和回复。回复只有一层（Discussions 就这样），
// 回复一条回复，算回复它上面那条顶层评论，开头带上 @那个人。
// 喜欢：点了同一帧心就填上、数加一（先在本地改），没点上再改回来，旁边一句为什么（第 6、7 条）。

import { ago } from "../../lib/date.ts";
import type { Comment, Thread } from "../../lib/thread.ts";
import { pressable } from "../../motion/press.ts";
import { ApiError } from "./api.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { h, heart } from "./dom.ts";
import { grow } from "./grow.ts";
import { post, toggleHeart, type Page } from "./page.ts";

/**
 * 心形按钮：id() 是帖子或评论的 id，数和填没填按此刻的数据画。还没有帖子（id 是空的，比如还没人评论过的文章）时，
 * 点下去用 first 先开帖子再喜欢。
 * words：按钮上写着的字（喜欢这一句、喜欢这一篇）：单独一个心在评论区顶上看不出是什么（第 11 条）。评论上的心
 * 跟着评论，看得懂，只写数。
 */
export function heartButton(p: Page, id: () => string, count: () => number, label: string, first?: () => Promise<unknown>, words?: string): HTMLElement {
  const n = h("span", { class: "cm-heart-n" });
  const btn = h("button", { type: "button", class: "cm-heart", "data-press": true, "aria-label": label }, [heart(), words ? h("span", {}, [words]) : null, n]);
  const err = h("span", { class: "cm-error", role: "status", "aria-live": "polite" });
  const wrap = h("span", { class: "cm-heart-wrap" }, [btn, err]);
  /** 开帖子、登录的那一会儿（busy）：先填上的样子保持住，别的事件（登录好了、帖子开好了）重画时不退回去。 */
  let busy = false;
  const paint = () => {
    const mine = p.mine.has(id());
    const c = count() + (busy && !mine ? 1 : 0);
    n.textContent = c ? String(c) : "";
    btn.setAttribute("aria-pressed", String(busy || mine));
  };
  paint();
  pressable(btn);
  btn.addEventListener("click", async () => {
    if (busy) return;
    err.textContent = "";
    // 还没有帖子：要先开帖子（等网络），心先在这一帧填上、数加一（第 6 条），开好、喜欢好了按数据重画；
    // 没成改回来。等着的时候再点不算（不然第二下成了取消）。
    const opening = !id() && !!first;
    if (opening) {
      busy = true;
      btn.setAttribute("aria-busy", "");
      paint();
    }
    try {
      if (opening) await first!();
      else await toggleHeart(p, id());
    } catch (e) {
      if (!(e instanceof ApiError && e.kind === "cancel")) err.textContent = e instanceof ApiError ? `没点上：${e.message}` : "没点上";
    } finally {
      if (opening) {
        busy = false;
        btn.removeAttribute("aria-busy");
        paint();
      }
    }
  });
  const off = (c: { kind: string; id?: string }) => {
    if (!wrap.isConnected) return p.listeners.delete(off);
    if (c.kind === "me" || c.kind === "load" || c.kind === "thread" || (c.kind === "heart" && c.id === id())) paint();
  };
  p.listeners.add(off);
  return wrap;
}

function whoLine(c: Comment): HTMLElement {
  const a = c.author;
  const time = h("time", { datetime: c.createdAt, title: new Date(c.createdAt).toLocaleString("zh-CN") }, [ago(new Date(c.createdAt), new Date())]);
  return h("div", { class: "cm-who" }, [
    a?.avatar ? h("img", { class: "cm-avatar", src: `${a.avatar}${a.avatar.includes("?") ? "&" : "?"}s=48`, alt: "", width: 20, height: 20, loading: "lazy" }) : h("span", { class: "cm-avatar", "aria-hidden": "true" }),
    a ? h("a", { class: "cm-name", href: a.url, rel: "nofollow noopener", target: "_blank" }, [a.login]) : h("span", { class: "cm-name" }, ["已注销的账号"]),
    c.owner && h("span", { class: "cm-owner" }, ["博主"]),
    time,
  ]);
}

/**
 * 一条评论。顶层的带着它的回复；回复（top 是它上面那条顶层评论、holder 是那条的回复列表）点「回复」时，
 * 新的回复也放进 holder。
 */
export function renderComment(p: Page, thread: Thread, c: Comment, top: Comment | null = null, holder: HTMLElement | null = null): HTMLElement {
  const body = h("div", { class: "cm-text" });
  body.innerHTML = c.html; // GitHub 渲染好、过滤过的
  for (const a of body.querySelectorAll("a")) {
    a.target = "_blank";
    a.rel = "nofollow noopener";
  }
  const item = h("article", { class: "cm-item", "data-id": c.id });
  if (c.minimized) {
    item.append(h("details", { class: "cm-folded" }, [h("summary", { "data-press": true, "data-flat": true }, ["博主折叠了这一条"]), whoLine(c), body]));
    return item;
  }
  const reply = h("button", { type: "button", class: "cm-link", "data-press": true }, ["回复"]);
  pressable(reply);
  item.append(whoLine(c), body, h("div", { class: "cm-actions" }, [heartButton(p, () => c.id, () => c.hearts, "喜欢这条评论"), reply]));

  const parent = top ?? c;
  let list = holder;
  if (!top) {
    list = h("div", { class: "cm-replies" });
    for (const r of c.replies) list.append(renderComment(p, thread, r, c, list));
    if (c.replyCount > c.replies.length) {
      list.append(h("a", { class: "cm-more", href: c.url, target: "_blank", rel: "noopener" }, [`在 GitHub 上看另外 ${c.replyCount - c.replies.length} 条回复`]));
    }
    item.append(list);
  }

  // 回复框：点「回复」在这一条下面长出来，再点收回去（半路也能掉头）。
  let box: HTMLElement | null = null;
  let composer: Composer | null = null;
  let open = false;
  const setOpen = (v: boolean) => {
    open = v;
    reply.setAttribute("aria-expanded", String(v));
    if (box) grow(box, v ? 1 : 0);
    if (v) composer?.focus();
    else reply.focus({ preventScroll: true });
  };
  reply.addEventListener("click", () => {
    if (!box) {
      const k = makeComposer({
        placeholder: top ? `回复 ${c.author?.login ?? ""}` : "写回复",
        me: p.me,
        text: top && c.author ? `@${c.author.login} ` : "",
        onSend: async (text) => {
          const { comment } = await post(p, thread.ref, text, parent.id);
          k.clear();
          setOpen(false);
          // 新的那一条从回复列表的底下长出来。
          const el = renderComment(p, thread, comment, parent, list);
          list?.append(el);
          grow(el);
        },
      });
      composer = k;
      const off = (ch: { kind: string }) => {
        if (!k.el.isConnected) return p.listeners.delete(off);
        if (ch.kind === "me") k.setMe(p.me);
      };
      p.listeners.add(off);
      box = h("div", { class: "cm-reply-box" }, [k.el]);
      box.hidden = true;
      item.querySelector(".cm-actions")!.after(box);
      box.addEventListener("keydown", (e) => {
        if (e.key === "Escape") setOpen(false);
      });
    }
    setOpen(!open);
  });
  return item;
}

/**
 * 别处发的一条（在浮层里、小条里、文末另一处），这一串里也要有：已经有了（就是在这里发的）就不加；
 * 是回复就加到它回复的那条下面。新加的从 0 高长出来，别的东西一个不动（不整块重画：别的回复框里写着的字不丢）。
 */
export function appendMissing(p: Page, list: HTMLElement, thread: Thread, c: Comment, parentId?: string): void {
  if (list.querySelector(`[data-id="${CSS.escape(c.id)}"]`)) return;
  let el: HTMLElement;
  if (parentId) {
    const parent = thread.comments.find((x) => x.id === parentId);
    const replies = list.querySelector<HTMLElement>(`.cm-item[data-id="${CSS.escape(parentId)}"] > .cm-replies`);
    if (!parent || !replies) return;
    el = renderComment(p, thread, c, parent, replies);
    replies.append(el);
  } else {
    el = renderComment(p, thread, c);
    list.append(el);
  }
  grow(el);
}

/** 一串评论（一个帖子的）。没有就是空的。 */
export function renderList(p: Page, thread: Thread | null): HTMLElement {
  const list = h("div", { class: "cm-list" });
  if (!thread) return list;
  for (const c of thread.comments) list.append(renderComment(p, thread, c));
  if (thread.commentCount > thread.comments.length) {
    list.append(h("a", { class: "cm-more", href: thread.url, target: "_blank", rel: "noopener" }, [`在 GitHub 上看另外 ${thread.commentCount - thread.comments.length} 条`]));
  }
  return list;
}
