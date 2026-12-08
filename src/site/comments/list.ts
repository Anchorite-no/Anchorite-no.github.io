// 一条评论长什么样：头像、名字、（博主）、多久以前、正文；下面是喜欢和回复。回复只有一层（Discussions 就这样），
// 回复一条回复，算回复它上面那条顶层评论，开头带上 @那个人。
// 喜欢：点了同一帧心就填上、数加一（先在本地改），没点上再改回来，旁边一句为什么（反馈即时、失败在原地说清楚）。

import { ago } from "../../lib/date.ts";
import { commentLikeKey, type Comment, type QuoteThread, type Thread } from "../../lib/thread.ts";
import { pressable } from "../../motion/press.ts";
import { ApiError } from "./api.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { avatarSrc, h, heart } from "./dom.ts";
import { grow } from "./grow.ts";
import { saveKept } from "./drafts.ts";
import { flipHeart, shownCount, wantedOn } from "./likes.ts";
import { authFor, post, type Change, type Page } from "./page.ts";
import { splash, type Splash } from "./splash.ts";

/**
 * 心形按钮：key() 是喜欢的那样东西（src/lib/thread.ts：整篇、一句话和帖子同名，评论是 c: 加 id），数和填没填按此刻的
 * 数据画。不用登录（登录服务记数）；喜欢一句话时带上那一句的描述（ref），还没人评论过的句子服务靠它记下原文。
 * 每点一下，读者要的那一头（want）翻过来，同一帧照它画；后面一个同步过程把服务对到读者最后要的那一头：
 * 等网络的时候再点，就是改主意（点回去就是不要了），不会被忽略、也不会排队一下一下去切（随时可打断、反馈即时）。
 * words：按钮上写着的字（喜欢这一句、喜欢这一篇）：单独一个心在评论区顶上看不出是什么（看得见才算有）。评论上的心
 * 跟着评论，看得懂，只写数。
 */
export function heartButton(p: Page, key: () => string, label: string, words?: string, ref?: () => QuoteThread | undefined): HTMLElement {
  const n = h("span", { class: "cm-heart-n" });
  const icon = heart();
  const btn = h("button", { type: "button", class: "cm-heart", "data-press": true, "aria-label": label }, [icon, words ? h("span", {}, [words]) : null, n]);
  /** 这颗心上正在溅的墨点（splash.ts）：心被画回空心时当场淡掉。 */
  const splashes = new Set<Splash>();
  const err = h("span", { class: "cm-error", role: "status", "aria-live": "polite" });
  const wrap = h("span", { class: "cm-heart-wrap" }, [btn, err]);
  // 读者要的那一头各处共用一份（likes.ts 的 flipHeart）：小条上点了，这里同一帧也变。
  const paint = () => {
    const c = shownCount(p, key());
    n.textContent = c > 0 ? String(c) : "";
    const on = wantedOn(p, key());
    btn.setAttribute("aria-pressed", String(on));
    // 画回空心（点灭、没点上、在别处点灭）：正在溅的墨点当场淡掉。
    if (!on) {
      for (const s of splashes) s.cancel();
      splashes.clear();
    }
  };
  paint();
  pressable(btn);
  // 这一处早先点的没点上、那时按钮已经不在页面上了（浮层关了、正在缩回去）：重新画出来、浮层又被点回来时说（失败在原地说清楚）。
  const recall = () => {
    const missed = p.likeMissed.get(key());
    if (!missed) return;
    p.likeMissed.delete(key());
    err.textContent = missed;
  };
  recall();
  btn.addEventListener("click", () => {
    err.textContent = "";
    const k = key();
    const lit = flipHeart(p, k, ref?.());
    // 这一下点亮了：从心里溅一下（只在点的这一处；读回来的数据、别处点的不溅）。
    if (wantedOn(p, k)) {
      const s = splash(btn, icon);
      if (s) splashes.add(s);
    }
    lit.catch((e) => {
      const msg = e instanceof ApiError ? `没点上：${e.message}` : "没点上";
      // 读者还看着这颗心才当场说；不在页面上了、所在的浮层正在缩回去，记下来，再画出这颗心时说。
      if (wrap.isConnected && !p.inClosingPop(wrap)) err.textContent = msg;
      else p.likeMissed.set(k, `刚才${msg}`);
    });
  });
  const off = (c: Change) => {
    if (!wrap.isConnected) return p.listeners.delete(off);
    if (c.kind === "load" || (c.kind === "heart" && c.id === key())) paint();
    if (c.kind === "recall" && !p.inClosingPop(wrap)) recall();
  };
  p.listeners.add(off);
  return wrap;
}

/**
 * 评论里的公式：GitHub 给回来的是没渲染的 <math-renderer>$x^2$</math-renderer>（它在自己页面上用脚本渲染），
 * 开发时的假数据是编辑器的 <span data-type="inline-math" data-latex="x^2">。都用 KaTeX 画（第一次碰到公式时才加载）。
 */
async function renderMath(root: HTMLElement): Promise<void> {
  const nodes = [...root.querySelectorAll<HTMLElement>("math-renderer, [data-type='inline-math'], [data-type='block-math']")];
  if (!nodes.length) return;
  const katex = (await import("katex")).default;
  for (const n of nodes) {
    const raw = (n.textContent ?? "").trim();
    const block = n.matches("[data-type='block-math'], .js-display-math") || raw.startsWith("$$");
    const tex = n.dataset.latex ?? raw.replace(/^\${1,2}|\${1,2}$/g, "");
    const out = document.createElement(block ? "div" : "span");
    out.className = block ? "cm-math-block" : "cm-math";
    katex.render(tex, out, { throwOnError: false, displayMode: block });
    n.replaceWith(out);
  }
}

function whoLine(c: Comment): HTMLElement {
  const a = c.author;
  const time = h("time", { datetime: c.createdAt, title: new Date(c.createdAt).toLocaleString("zh-CN") }, [ago(new Date(c.createdAt), new Date())]);
  return h("div", { class: "cm-who" }, [
    a?.avatar ? h("img", { class: "cm-avatar", src: avatarSrc(a.avatar), alt: "", width: 20, height: 20, loading: "lazy" }) : h("span", { class: "cm-avatar", "aria-hidden": "true" }),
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
  body.classList.add("cm-md");
  void renderMath(body);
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
  item.append(whoLine(c), body, h("div", { class: "cm-actions" }, [heartButton(p, () => commentLikeKey(c.id), "喜欢这条评论"), reply]));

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
  const lift = { keep: item.querySelector<HTMLElement>(".cm-actions") ?? undefined };
  let box: HTMLElement | null = null;
  let composer: Composer | null = null;
  let open = false;
  const setOpen = (v: boolean, focus = true) => {
    open = v;
    reply.setAttribute("aria-expanded", String(v));
    // 只挤放不下的那一截（到底时一律往上挤的话，「回复」被带上去，再点一下点到的是回复框）；挤的时候「回复」那一行
    // （来处，看得见在回谁）留在屏幕里。
    if (box) grow(box, v ? 1 : 0, undefined, lift);
    if (v && focus) composer?.focus();
    else if (!v) reply.focus({ preventScroll: true });
  };
  const ensureBox = (text?: string) => {
    if (!box) {
      const k = makeComposer({
        placeholder: top ? `回复 ${c.author?.login ?? ""}` : "写回复",
        auth: authFor(p),
        // 浮层里的回复框和浮层一样窄：不放头像（见 ComposeOptions.account）。
        account: !item.closest(".cm-pop"),
        open: true,
        // 打字多几行、出错那一行长出来：和回复框长出来时一样，只挤放不下的，「回复」那一行留在屏幕里。
        lift,
        // 刷新回来重新打开这一条的回复框：在浮层里的，先开那一句的浮层（main.ts）。
        keep: (body) => saveKept({ post: p.post, where: "reply", id: c.id, pop: item.closest(".cm-pop") ? thread.key : undefined, text: body }),
        text: text ?? (top && c.author ? `@${c.author.login} ` : ""),
        onSend: async (text, html) => {
          const { comment } = await post(p, thread.ref, text, parent.id, html);
          k.clear();
          setOpen(false);
          // 新的那一条从回复列表的底下长出来（读者在这里发的：长出屏幕的那一截往上挤）。
          const el = renderComment(p, thread, comment, parent, list);
          list?.append(el);
          grow(el, 1, undefined, {});
        },
      });
      composer = k;
      closers.set(item, () => k.dispose());
      box = h("div", { class: "cm-reply-box" }, [k.el]);
      box.hidden = true;
      item.querySelector(".cm-actions")!.after(box);
      box.addEventListener("keydown", (e) => {
        if (e.key === "Escape") setOpen(false);
      });
    }
  };
  reply.addEventListener("click", () => {
    ensureBox();
    setOpen(!open);
  });
  reopeners.set(item, (text, focus) => {
    ensureBox(text);
    setOpen(true, focus);
    return composer;
  });
  return item;
}

/** 每一条（没折叠的）评论怎么重新打开它的回复框。 */
const reopeners = new WeakMap<HTMLElement, (text: string, focus: boolean) => Composer | null>();
/** 每一条打开过回复框的评论怎么收掉那个框（Composer.dispose）。 */
const closers = new WeakMap<Element, () => void>();

/**
 * root（和它里面）的评论拿掉了、不会再放回来（浮层缩回标记、小条收起、文末重画、离开这一篇）：它们的回复框收掉。
 * 回复框点「回复」收起、再展开是同一个框，那时不调。
 */
export function dropReplies(root: Element): void {
  for (const item of [root, ...root.querySelectorAll(".cm-item")]) closers.get(item)?.();
}

/**
 * 刷新回来接着写（main.ts）：打开这一条的回复框，刷新前写着的字放回去；focus：光标放不放进去（读者已经去了别处就不放）。
 * 返回放回去的那个框（整页登录回来没登上，要在这个框里说）；这一条没有回复框（博主折叠了）返回 null。
 */
export function reopenReply(item: HTMLElement, text: string, focus: boolean): Composer | null {
  return reopeners.get(item)?.(text, focus) ?? null;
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
