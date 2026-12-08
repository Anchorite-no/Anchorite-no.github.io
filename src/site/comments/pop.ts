// 点句尾评论的标记：是标记自己长成这一句的评论框（洛的做法：按钮自己长成面板，不另造一个框去冒充它）。
//
// 一开始框就是那个标记：同一个位置、同一个大小、透明的底。框的位置、宽、高各一根弹簧，横着快、竖着慢：先拉开、再撑高；
// 样子（底色、阴影、圆角、内边距）一根弹簧一起变过去（feel.ts 的 MARK）。标记里的图标和条数借过来当这个框左上角的标题，
// 一路贴着框的左上角挪，不另画一个；评论和写一条是新内容，被框的边裁着，随框长出来、淡进来。
// 关上原路回去：框缩回标记那一格、样子变回标记的，落定时图标和数还给标记。半路再点（标记那一格就是正在缩回去的框）从此刻掉头。
// 从一个标记换到另一个：原来那个缩回它的标记，新的从新的标记长出来，各是各的。
//
// 里面只有评论（能喜欢、能回复）和写一条。点开评论是来看说了什么、写一条：这一句的喜欢在点句子、选字出来的小条上，
// 这里不再放一颗心（用户：「你点开评论了，就不应该再有爱心了呀」）。
// 放在哪：左边对着标记的左边，放不下就右边对着标记的右边（往左长）；上边对着标记（往下长），下面放不下、上面放得下就往上长。
// 点外面、按 Esc 都是关；Esc 关的时候，落定、标记回来以后焦点回到标记上。

import { boost, COMMENT, feel, MARK } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Spring } from "../../motion/spring.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { h } from "./dom.ts";
import { grow } from "./grow.ts";
import { appendMissing, renderComment, renderList } from "./list.ts";
import type { Marks } from "./marks.ts";
import { authFor, changed, keepFailed, post, putDraft, saveKept, takeDraft, type Change, type Page } from "./page.ts";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Open {
  key: string;
  el: HTMLElement;
  inner: HTMLElement;
  head: HTMLElement;
  body: HTMLElement;
  x: Spring;
  y: Spring;
  w: Spring;
  h: Spring;
  /** 样子：0 是标记（透明、小圆角、紧贴），1 是评论框（白底、阴影、圆角、内边距）。 */
  look: Spring;
  goal: 0 | 1;
  /** 这一程要去的框。 */
  to: Rect;
  /** 借来的图标和数（关上落定时还给标记）。 */
  lent: Node[];
  /** 落定、标记回来以后把焦点交回标记（Esc 关的）。 */
  focusPin: boolean;
  /** 开足了、停住了：高度交给内容（auto），评论多了、写的框长高，框跟着长，不被裁。 */
  rest: boolean;
}

export interface Pop {
  toggle(key: string, keyboard: boolean): void;
  /** 刷新回来重新打开这一句的评论框；text：刷新前写着的字，放回框里、光标进去。返回框（找里面的回复）。 */
  resume(key: string, text?: string, note?: string, focus?: boolean): HTMLElement | null;
  close(): void;
  stop(): void;
}

export function makePop(p: Page, marks: Marks): Pop {
  const live = new Map<string, Open>();
  let current: Open | null = null;

  /** 评论框开足时多宽：最多 COMMENT.pop，窄屏上不超过正文。 */
  const fullWidth = () => Math.min(COMMENT.pop, p.body.clientWidth);

  /** 开足时放在哪、多大（相对 .post-body），按标记此刻的位置算。 */
  const target = (o: Open): Rect | null => {
    const pin = marks.pinBox(o.key);
    if (!pin) return null;
    const w = fullWidth();
    o.inner.style.width = `${w}px`;
    // 按开足的样子量（标题的内边距跟着样子，长到一半时还没撑开）：不然落定、高度换成 auto 时差一截，一下跳过去。
    o.inner.style.setProperty("--look", "1");
    const hh = o.inner.offsetHeight;
    o.inner.style.removeProperty("--look");
    const room = p.body.clientWidth;
    const x = pin.x + w <= room ? pin.x : Math.max(0, pin.x + pin.w - w);
    const box = p.body.getBoundingClientRect();
    const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    // 往下长放不下、往上长放得下：下边对着标记的下边，往上长。
    const up = box.top + pin.y + hh > innerHeight - 8 && box.top + pin.y + pin.h - hh > head;
    return { x, y: up ? pin.y + pin.h - hh : pin.y, w, h: hh };
  };

  const paint = (o: Open) => {
    const t = Math.min(Math.max(o.look.x, 0), 1);
    const s = o.el.style;
    s.translate = `${o.x.x.toFixed(2)}px ${o.y.x.toFixed(2)}px`;
    s.width = `${Math.max(0, o.w.x).toFixed(2)}px`;
    s.height = o.rest ? "" : `${Math.max(0, o.h.x).toFixed(2)}px`;
    s.setProperty("--look", t.toFixed(3));
    o.el.toggleAttribute("data-rest", o.rest);
    s.visibility = "visible";
    // 新内容在样子变过去一截以后淡进来（被框的边裁着长出来）；缩回去时先淡掉。
    o.body.style.opacity = String(Math.max(0, (t - 0.35) / 0.65));
  };

  const settle = (o: Open) => {
    // 缩回标记、落定：图标和数还给标记，框拿掉。
    marks.giveBack(o.key, o.lent);
    const c = composers.get(o.key);
    if (c && p.boxes.get(o.key) === c) p.boxes.delete(o.key);
    composers.delete(o.key);
    o.el.remove();
    live.delete(o.key);
    const pin = marks.pin(o.key);
    pin?.setAttribute("aria-expanded", "false");
    if (o.focusPin) pin?.focus({ preventScroll: true });
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    const b = boost();
    const aim = f.aim / b;
    let moving = false;
    for (const o of [...live.values()]) {
      if (o.rest) continue;
      // 关的时候标记可能挪了（窗口变了）：追着它此刻的位置。开的时候里面的东西可能变了（评论读回来、写的框换了样子）：
      // 每帧重量，追着它此刻的大小，不等落定时一下跳过去。
      if (o.goal === 0) {
        const pin = marks.pinBox(o.key);
        if (pin) o.to = pin;
      } else {
        o.to = target(o) ?? o.to;
      }
      o.x.step(o.to.x, MARK.across * b, dt, { aim });
      o.w.step(o.to.w, MARK.across * b, dt, { aim });
      o.y.step(o.to.y, MARK.down * b, dt, { aim });
      o.h.step(o.to.h, MARK.down * b, dt, { aim });
      o.look.step(o.goal, MARK.look * b, dt, { aim });
      const still =
        o.x.settled(o.to.x, 0.05) && o.y.settled(o.to.y, 0.05) && o.w.settled(o.to.w, 0.05) && o.h.settled(o.to.h, 0.05) && o.look.settled(o.goal, 0.002);
      if (still && o.goal === 0) {
        settle(o);
        continue;
      }
      if (still && o.goal === 1) {
        o.look.hold(1);
        o.rest = true;
      }
      paint(o);
      if (!still) moving = true;
    }
    return moving;
  };

  /** 每个评论框里写评论的那一块（刷新回来要把光标放进去）。 */
  const composers = new Map<string, Composer>();
  const render = (key: string, text?: string): { el: HTMLElement; inner: HTMLElement; head: HTMLElement; body: HTMLElement } | null => {
    const a = p.anchors.get(key);
    const t = a?.thread;
    if (!t || t.ref.kind !== "quote") return null;
    const list = renderList(p, t);
    const k = makeComposer({
      placeholder: "对这一句说点什么",
      auth: authFor(p),
      account: false,
      // 刷新回来带着的字；不然是上次没发出去就关掉的（这里或小条里写的），从草稿里取走：框拿着它，关掉时再记。
      text: text ?? takeDraft(p, key),
      keep: (body) => saveKept({ post: p.post, where: "pop", key, text: body }),
      onSend: async (text, html) => {
        p.sending.add(k);
        let sent: Awaited<ReturnType<typeof post>>;
        try {
          sent = await post(p, t.ref, text, undefined, html);
        } catch (e) {
          // 发的途中框已经关了：没发出去的字和为什么记下来，再打开这一句时放回去、说清楚。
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
    // 别处（文末、小条）往这一句发了一条：框开着就加进来（这里发的已经在了，不重复）。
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
    if (p.failed.has(key)) {
      k.failed(p.failed.get(key), true);
      p.failed.delete(key);
    }
    // 按句子起名（还没有帖子的句子编号都是 0）：换标记时新旧两个框同时在，名字不能撞。
    const id = `cm-pop-${t.key.replace(/[^\w-]/g, "-")}`;
    const head = h("div", { class: "cm-pop-head", "aria-hidden": "true" });
    const body = h("div", { class: "cm-pop-body" }, [list, k.el]);
    const inner = h("div", { class: "cm-pop-in" }, [head, body]);
    // 材料（白底、阴影）画在框自己身上（::before，透明度跟着样子），里面的东西被 clip 那一层按框此刻的大小裁着：
    // 阴影在框外面，不能和内容一起被裁掉。
    const el = h("div", { class: "cm-pop", id, role: "dialog", "aria-label": "这一句的评论", tabindex: -1, "data-comments-ui": true }, [
      h("div", { class: "cm-pop-clip" }, [inner]),
    ]);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(true);
      }
    });
    return { el, inner, head, body };
  };

  const open = (key: string, keyboard: boolean, text?: string) => {
    let o = live.get(key);
    if (!o) {
      const r = render(key, text);
      const pin = marks.pinBox(key);
      if (!r || !pin) return;
      const lent = marks.lend(key);
      if (!lent) return;
      // 标记里的图标和数借过来当标题：同一个东西，一路贴着框的左上角。
      r.head.append(...lent.nodes);
      p.body.append(r.el);
      o = {
        key,
        ...r,
        x: new Spring(pin.x),
        y: new Spring(pin.y),
        w: new Spring(lent.size.w),
        h: new Spring(lent.size.h),
        look: new Spring(0),
        goal: 1,
        to: { x: pin.x, y: pin.y, w: lent.size.w, h: lent.size.h },
        lent: lent.nodes,
        focusPin: false,
        rest: false,
      };
      live.set(key, o);
      o.to = target(o) ?? o.to;
      // 同一帧就画：标记已经藏起来了，框不画就空一帧。
      paint(o);
    } else {
      // 正在缩回去：从此刻掉头，瞄准点从此刻出发（框还是原来那个，字都在里面）。又算开着了；缩回去的这一会儿
      // 有没发出去的记进了草稿，拿回这个框里、当场说。
      const c = composers.get(key);
      if (c) {
        p.boxes.set(key, c);
        const d = takeDraft(p, key);
        if (d && !c.value().includes(d)) c.append(d);
        if (p.failed.has(key)) {
          c.failed(p.failed.get(key), true);
          p.failed.delete(key);
        }
      }
      for (const sp of [o.x, o.y, o.w, o.h, o.look]) sp.release(sp.v);
      o.goal = 1;
      o.focusPin = false;
      o.to = target(o) ?? o.to;
      delete o.el.dataset.closing;
      // 缩回去的这一会儿里面的心没点上：那句话记下了，现在又看着它了，当场说。
      changed(p, { kind: "recall" });
    }
    if (current && current !== o) shut(current);
    current = o;
    const pinEl = marks.pin(key);
    pinEl?.setAttribute("aria-expanded", "true");
    pinEl?.setAttribute("aria-controls", o.el.id);
    marks.hot(key);
    if (keyboard) o.el.focus({ preventScroll: true });
    run(tick);
  };

  const shut = (o: Open) => {
    // 收起时写着的字记成草稿，再打开这一句（评论框、小条）时放回去；正在发的那个框不记（写着的就是正在发的）。
    // 收起了就不算开着：这时这一句早先发的没发出去，记进草稿、下次打开时说（不说给正在缩回去的框）。
    const c = composers.get(o.key);
    if (c && !p.sending.has(c)) putDraft(p, o.key, c.value());
    if (c && p.boxes.get(o.key) === c) p.boxes.delete(o.key);
    if (o.rest) {
      // 开足时高度是 auto：从此刻量到的高度起步。
      o.h.hold(o.el.getBoundingClientRect().height);
      o.rest = false;
    }
    for (const sp of [o.x, o.y, o.w, o.h, o.look]) sp.release(sp.v);
    o.goal = 0;
    // 正在缩回去：读者已经不看它了，这时候里面的心没点上，话不说在这里（list.ts 的 heartButton 记下来，再打开时说）。
    o.el.dataset.closing = "";
    run(tick);
  };

  const close = (focusPin = false) => {
    if (!current) return;
    current.focusPin = focusPin;
    shut(current);
    current = null;
    marks.hot(null);
  };

  // 点在外面就关（点在标记上由标记自己管：开、换一个）。缩回途中点在框上（它就是那个标记）：从此刻掉头。
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!(e.target instanceof Node)) return;
      const closing = [...live.values()].find((o) => o.goal === 0 && o.el.contains(e.target as Node));
      if (closing) {
        open(closing.key, false);
        return;
      }
      if (!current) return;
      if (current.el.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest(".cm-pin")) return;
      close();
    },
    { capture: true, signal: p.signal },
  );
  addEventListener(
    "resize",
    () => {
      for (const o of live.values()) {
        if (o.goal !== 1) continue;
        const to = target(o);
        if (!to) continue;
        // 开足了停着的：从此刻的样子追过去（不一下跳到新位置）。
        if (o.rest) {
          o.h.hold(o.el.getBoundingClientRect().height);
          o.rest = false;
        }
        o.to = to;
      }
      run(tick);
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
      for (const o of live.values()) {
        marks.giveBack(o.key, o.lent);
        o.el.remove();
      }
      live.clear();
      current = null;
    },
  };
}
