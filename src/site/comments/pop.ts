// 点句尾的气泡：那一句的评论从气泡里长出来（缩放的原点在气泡中心，从小到大、从淡到实），关上时缩回气泡里
// （来去同路）。半路再点气泡：从此刻掉头。从一个气泡换到另一个：原来那个缩回它的气泡，新的从新的气泡长出来，
// 各是各的。
//
// 里面：那一句的原文（划了线的那一句）、喜欢这一句、评论（能喜欢、能回复）、最下面写一条。宽屏上右边和正文对齐
// （气泡就在它右上角外面），窄屏上铺满正文那么宽；放在那一句最后一行的下面，下面放不下、上面放得下就放上面。
// 点外面、按 Esc、再点一次气泡都是关；Esc 关的时候焦点回到气泡上。

import { boost, COMMENT, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Spring } from "../../motion/spring.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { h } from "./dom.ts";
import { grow } from "./grow.ts";
import { appendMissing, heartButton, renderComment, renderList } from "./list.ts";
import type { Marks } from "./marks.ts";
import { changed, keepFailed, post, putDraft, saveKept, takeDraft, type Change, type Page } from "./page.ts";

interface Open {
  key: string;
  el: HTMLElement;
  s: Spring;
  goal: 0 | 1;
}

export interface Pop {
  toggle(key: string, keyboard: boolean): void;
  /** 刷新回来重新打开这一句的浮层；text：刷新前写着的字，放回框里、光标进去。返回浮层（找里面的回复）。 */
  resume(key: string, text?: string, note?: string, focus?: boolean): HTMLElement | null;
  close(): void;
  stop(): void;
}

export function makePop(p: Page, marks: Marks): Pop {
  const live = new Map<string, Open>();
  let current: Open | null = null;

  const paint = (o: Open) => {
    const s = Math.min(Math.max(o.s.x, 0), 1.2);
    const k = COMMENT.grow + (1 - COMMENT.grow) * s;
    o.el.style.scale = String(k);
    o.el.style.opacity = String(Math.min(1, s * 1.6));
    // 缩没了、也不再打开才藏起来：要打开时第一帧就是可见的（透明、缩着），里面的东西当下就能拿焦点。
    o.el.style.visibility = s < 0.004 && !o.goal ? "hidden" : "visible";
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    for (const [key, o] of live) {
      o.s.step(o.goal, f.move * boost(), dt, { aim: f.aim / boost() });
      paint(o);
      if (o.goal === 0 && o.s.settled(0, 0.002)) {
        const c = composers.get(key);
        if (c && p.boxes.get(key) === c) p.boxes.delete(key);
        composers.delete(key);
        o.el.remove();
        live.delete(key);
      }
    }
    return [...live.values()].some((o) => !o.s.settled(o.goal, 0.002));
  };

  /** 摆到那一句下面（或上面），缩放的原点对着气泡中心。 */
  const place = (o: Open) => {
    const line = marks.lastLine(o.key);
    const pin = marks.pin(o.key);
    if (!line || !pin) return;
    const width = Math.min(COMMENT.pop, p.body.clientWidth);
    o.el.style.width = `${width}px`;
    const left = marks.wide() ? p.body.clientWidth - width : 0;
    const box = p.body.getBoundingClientRect();
    const height = o.el.offsetHeight;
    const below = line.y + line.h + 10;
    const roomBelow = innerHeight - (box.top + below);
    const above = line.y - 10 - height;
    const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const top = roomBelow < height && box.top + above > head ? above : below;
    o.el.style.left = `${left}px`;
    o.el.style.top = `${top}px`;
    const pr = pin.getBoundingClientRect();
    o.el.style.transformOrigin = `${pr.left + pr.width / 2 - box.left - left}px ${pr.top + pr.height / 2 - box.top - top}px`;
  };

  /** 每个浮层里写评论的那一块（刷新回来要把光标放进去）。 */
  const composers = new Map<string, Composer>();
  const render = (key: string, text?: string): HTMLElement | null => {
    const a = p.anchors.get(key);
    const t = a?.thread;
    if (!t || t.ref.kind !== "quote") return null;
    const quote = t.ref.quote;
    const list = renderList(p, t);
    const k = makeComposer({
      placeholder: "对这一句说点什么",
      // 刷新回来带着的字；不然是上次没发出去就关掉的（这里或小条里写的），从草稿里取走：框拿着它，关掉时再记。
      text: text ?? takeDraft(p, key),
      keep: (body) => saveKept({ post: p.post, where: "pop", key, text: body }),
      onSend: async (text, html) => {
        p.sending.add(k);
        let sent: Awaited<ReturnType<typeof post>>;
        try {
          sent = await post(p, t.ref, text, undefined, html);
        } catch (e) {
          // 发的途中浮层已经关了：没发出去的字和为什么记下来，再打开这一句时放回去、说清楚。
          if (current?.key !== key || !k.el.isConnected) keepFailed(p, key, text, e);
          throw e;
        } finally {
          p.sending.delete(k);
        }
        const { comment } = sent;
        k.clear();
        const el = renderComment(p, t, comment);
        list.append(el);
        grow(el);
      },
    });
    // 别处（文末、小条）往这一句发了一条：浮层开着就加进来（这里发的已经在了，不重复）。
    const off = (c: Change) => {
      if (!k.el.isConnected) return p.listeners.delete(off);
      if (c.kind === "thread" && c.thread.key === t.key && c.comment) {
        const cm = c.comment;
        setTimeout(() => k.el.isConnected && appendMissing(p, list, t, cm, c.parent));
      }
    };
    p.listeners.add(off);
    composers.set(key, k);
    p.boxes.set(key, k);
    // 上次在这一句发的途中关掉了、没发出去：框里说为什么（字已经从草稿放回来了）。
    const failed = p.failed.get(key);
    if (failed) {
      p.failed.delete(key);
      k.note(failed);
    }
    // 按句子起名（还没有帖子的句子编号都是 0）：换气泡时新旧两个浮层同时在，名字不能撞。
    const id = `cm-pop-${t.key.replace(/[^\w-]/g, "-")}`;
    const el = h("div", { class: "cm-pop", id, role: "dialog", "aria-label": "这一句的评论", tabindex: -1, "data-comments-ui": true }, [
      h("blockquote", { class: "cm-quote" }, [quote]),
      h("div", { class: "cm-pop-bar" }, [
        heartButton(p, () => t.key, "喜欢这一句", "喜欢这一句", () => (t.ref.kind === "quote" ? t.ref : undefined)),
        // 只被喜欢过、还没人评论的句子在 GitHub 上没有帖子：不放一个点了去不了哪的链接。
        t.url ? h("a", { class: "cm-link", href: t.url, target: "_blank", rel: "noopener" }, ["在 GitHub 上看"]) : null,
      ]),
      list,
      k.el,
    ]);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(true);
      }
    });
    return el;
  };

  const open = (key: string, keyboard: boolean, text?: string) => {
    let o = live.get(key);
    if (!o) {
      const el = render(key, text);
      if (!el) return;
      el.style.visibility = "hidden";
      p.body.append(el);
      o = { key, el, s: new Spring(0), goal: 1 };
      live.set(key, o);
      place(o);
      paint(o);
    } else {
      // 正在缩回去：从此刻掉头，瞄准点从此刻出发（框还是原来那个，字都在里面）。又算开着了；缩回去的这一会儿
      // 有没发出去的记进了草稿，拿回这个框里、当场说。
      const c = composers.get(key);
      if (c) {
        p.boxes.set(key, c);
        const d = takeDraft(p, key);
        if (d && !c.value().includes(d)) c.append(d);
        const f = p.failed.get(key);
        if (f) {
          p.failed.delete(key);
          c.note(f);
        }
      }
      o.s.release(o.s.v);
      o.goal = 1;
      delete o.el.dataset.closing;
      // 缩回去的这一会儿里面的心没点上：那句话记下了，现在又看着它了，当场说。
      changed(p, { kind: "recall" });
    }
    if (current && current !== o) shut(current);
    current = o;
    const pin = marks.pin(key);
    pin?.setAttribute("aria-expanded", "true");
    pin?.setAttribute("aria-controls", o.el.id);
    marks.hot(key);
    if (keyboard) o.el.focus({ preventScroll: true });
    run(tick);
  };

  const shut = (o: Open) => {
    // 收起时写着的字记成草稿，再打开这一句（浮层、小条）时放回去；正在发的那个框不记（写着的就是正在发的）。
    // 收起了就不算开着：这时这一句早先发的没发出去，记进草稿、下次打开时说（不说给正在缩回去的框）。
    const c = composers.get(o.key);
    if (c && !p.sending.has(c)) putDraft(p, o.key, c.value());
    if (c && p.boxes.get(o.key) === c) p.boxes.delete(o.key);
    o.s.release(o.s.v);
    o.goal = 0;
    // 正在缩回去：读者已经不看它了，这时候里面的心没点上，话不说在这里（list.ts 的 heartButton 记下来，再打开时说）。
    o.el.dataset.closing = "";
    marks.pin(o.key)?.setAttribute("aria-expanded", "false");
    run(tick);
  };

  const close = (focusPin = false) => {
    if (!current) return;
    const key = current.key;
    shut(current);
    current = null;
    marks.hot(null);
    if (focusPin) marks.pin(key)?.focus({ preventScroll: true });
  };

  // 点在外面就关（点在气泡上由气泡自己管：开、关、换一个）。
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!current || !(e.target instanceof Node)) return;
      if (current.el.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest(".cm-pin")) return;
      close();
    },
    { capture: true, signal: p.signal },
  );
  addEventListener(
    "resize",
    () => {
      for (const o of live.values()) place(o);
    },
    { signal: p.signal },
  );

  return {
    toggle(key, keyboard) {
      if (current?.key === key) close(keyboard);
      else open(key, keyboard);
    },
    resume(key, text, note, focus = true) {
      open(key, false, text);
      if (text && focus) composers.get(key)?.focus();
      if (note) composers.get(key)?.note(note);
      return live.get(key)?.el ?? null;
    },
    close: () => close(),
    stop() {
      for (const o of live.values()) o.el.remove();
      live.clear();
      current = null;
    },
  };
}
