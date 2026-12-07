// 有评论、有人喜欢的句子：下面一道线，句尾一个气泡。
//
// 线不改正文：画在正文上面单独一层（.cm-layer），按那一句每一行的矩形（Range.getClientRects）摆，Ctrl F、选字、
// 读屏都照常。有评论的是虚线，只有人喜欢的是淡的实线。手放在那一句上、放在它的气泡上，线和气泡一起深一点：
// 看得出哪个气泡是哪一句的。
//
// 气泡：宽屏挂在正文右边的空白里（和左边的轴对着，离正文一样远），和那一句最后一行对齐，正文一个字都不挪。
// 窄屏右边没地方：跟在句尾，插进正文里，宽度从 0 长出来，后面的字被它推开（看得见是谁推的，不是一下跳开）。
// 气泡里是评论数；还没有评论、只有人喜欢的，是心和喜欢的人数。点气泡，那一句的评论从气泡里长出来（pop.ts）。
//
// 读进来时已经有的：安静地淡出来，线是画好的（常用的东西少动）。读者自己刚发的、刚喜欢的：线从句首往句尾画出来，
// 看得见评论挂在了哪一句、从哪到哪。

import { COMMENT, boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import { bubble, h, heart } from "./dom.ts";
import { likeCount, type Anchor, type Page } from "./page.ts";
import { buildMap, rangeOf } from "./text.ts";

interface Line {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Mark {
  a: Anchor;
  lines: HTMLElement[];
  rects: Line[];
  pin: HTMLElement;
  /** 窄屏：气泡跟在句尾的那个插槽。 */
  slot: HTMLElement | null;
  /** 插槽的宽（窄屏，从 0 长出来）。 */
  slotW: Spring;
  /** 线画到几成（0 到 1）。 */
  draw: Spring;
  drawGoal: number;
  /** 正在飞过来的东西（发出去的那个按钮）：到了才算数。 */
  fly: { el: HTMLElement; x: Spring; y: Spring; w: Spring; merge: boolean; tw: number } | null;
  /** 气泡上显示的数：飞着的时候还是旧的，到了才换。 */
  shown: string;
  /** 上一次画的是哪种（comment / heart / none）：从 none 变出来的，线才从头画。 */
  kindShown: string;
  /** 窄屏的插槽要不要从 0 长出来：读者自己做的（发了、喜欢了）才长；读进来的、换了窗口宽的直接占好位置，正文不被推着动。 */
  grow: boolean;
}

export interface Marks {
  /**
   * 数据变了：加上新的句子，去掉没了的，数换成新的。loaded：这是读进来的（安静地淡出来、线是画好的）；
   * 不然是读者刚做的（新出现的线从句首画到句尾，已经画着的线不动、只换样子）。
   */
  refresh(loaded?: boolean): void;
  /** 重新量、重新摆（窗口变了、字体到了、折叠块开收了）。 */
  layout(): void;
  pin(key: string): HTMLElement | null;
  /** 那一句最后一行（相对 .post-body）：浮层从它下面出来。 */
  lastLine(key: string): Line | null;
  /** 气泡挂在栏外（宽屏）还是句尾（窄屏）。 */
  wide(): boolean;
  /** 发出去的那个按钮飞到这一句的气泡上：新的句子它就变成气泡，已有气泡的落到气泡上、数加一。 */
  land(key: string, el: HTMLElement): void;
  /**
   * 小条要往这一句发东西了：数据先变（发出去就回来了），但这一句的气泡、数要等按钮飞到了才变，新的句子也不要
   * 自己淡出一个气泡来（那个按钮就是它的气泡）。没发出去就 cancel。
   */
  expect(key: string): void;
  cancel(key: string): void;
  hot(key: string | null): void;
  stop(): void;
}

function linesOf(range: Range, box: DOMRect): Line[] {
  const out: Line[] = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1) continue;
    const y = r.top - box.top;
    const b = r.bottom - box.top;
    const l = out.find((o) => Math.abs(o.y + o.h - b) < 4);
    if (l) {
      const x2 = Math.max(l.x + l.w, r.right - box.left);
      l.x = Math.min(l.x, r.left - box.left);
      l.w = x2 - l.x;
      l.y = Math.min(l.y, y);
      l.h = b - l.y;
    } else out.push({ x: r.left - box.left, y, w: r.width, h: r.height });
  }
  return out;
}

export function makeMarks(p: Page, open: (key: string) => void): Marks {
  const layer = h("div", { class: "cm-layer", "data-comments-ui": true, "aria-hidden": "false" });
  p.body.append(layer);
  const marks = new Map<string, Mark>();
  let wide = true;
  let hotKey: string | null = null;
  const expecting = new Set<string>();

  const label = (m: Mark) => {
    const t = m.a.thread;
    return t.commentCount ? `这一句有 ${t.commentCount} 条评论` : `${likeCount(p, t.key)} 人喜欢这一句`;
  };
  const kind = (m: Mark) => (m.a.thread.commentCount ? "comment" : likeCount(p, m.a.key) ? "heart" : "none");

  /** 气泡里的图标和数（飞着的不换）。 */
  const paintPin = (m: Mark) => {
    if (m.fly) return;
    const t = m.a.thread;
    const text = t.commentCount ? String(t.commentCount) : String(likeCount(p, t.key));
    const k = kind(m);
    if (m.shown === `${k}:${text}`) return;
    m.shown = `${k}:${text}`;
    // 数写在属性里、由 CSS 画（::after）：窄屏上气泡插在正文里，数要是文字，复制、Ctrl F、阅读模式都会带上它。
    m.pin.replaceChildren(k === "heart" ? heart() : bubble(), h("span", { class: "cm-pin-n", "data-n": text }));
    m.pin.dataset.kind = k;
    m.pin.setAttribute("aria-label", label(m));
    for (const l of m.lines) l.dataset.kind = k;
  };

  const makePin = (key: string) => {
    const pin = h("button", { type: "button", class: "cm-pin", "data-press": true, "aria-expanded": "false", "data-key": key });
    pressable(pin);
    pin.addEventListener("click", () => open(key));
    pin.addEventListener("pointerenter", () => setHot(key));
    pin.addEventListener("pointerleave", () => setHot(null));
    return pin;
  };

  const add = (a: Anchor, quiet: boolean): Mark => {
    const m: Mark = {
      a,
      lines: [],
      rects: [],
      pin: makePin(a.key),
      slot: null,
      slotW: new Spring(0),
      draw: new Spring(quiet ? 1 : 0),
      drawGoal: quiet ? 1 : 0,
      fly: null,
      shown: "",
      kindShown: "none",
      grow: !quiet,
    };
    if (quiet) m.pin.dataset.enter = "";
    marks.set(a.key, m);
    paintPin(m);
    m.kindShown = kind(m);
    return m;
  };

  // ---- 窄屏的插槽：插进正文，把文本节点切开，之后重建那一串字（位置不变：插槽不算字） ----

  const mountSlots = () => {
    const want = [...marks.values()].filter((m) => !m.slot && kind(m) !== "none").sort((a, b) => b.a.end - a.a.end);
    if (!want.length) return;
    for (const m of want) {
      const r = rangeOf(p.map, m.a.start, m.a.end);
      const slot = h("span", { class: "cm-slot", "data-comments-ui": true });
      const end = r.endContainer;
      if (end instanceof Text && r.endOffset < end.length) end.parentNode!.insertBefore(slot, end.splitText(r.endOffset));
      else if (end instanceof Text) end.parentNode!.insertBefore(slot, end.nextSibling);
      else end.insertBefore(slot, end.childNodes[r.endOffset] ?? null);
      m.slot = slot;
      if (!m.fly) slot.append(m.pin);
      // 读者自己做的、正在飞过来的：从 0 长出来，看得见是它推开了后面的字。别的直接占好位置。
      const w = m.grow || m.fly ? 0 : m.pin.offsetWidth + 4;
      m.slotW.hold(w);
      slot.style.width = `${w}px`;
    }
    p.map = buildMap(p.prose);
  };

  const unmountSlots = () => {
    let any = false;
    for (const m of marks.values()) {
      if (!m.slot) continue;
      const parent = m.slot.parentNode;
      m.slot.remove();
      parent?.normalize();
      m.slot = null;
      any = true;
    }
    if (any) p.map = buildMap(p.prose);
  };

  // ---- 摆 ----

  const pinSize = (m: Mark) => ({ w: m.pin.offsetWidth, h: m.pin.offsetHeight || 22 });

  /** 宽屏上气泡该在哪（相对 .post-body）：正文右边 margin 远，和最后一行竖着居中；同一行有几个就往右排。 */
  const homes = new Map<string, { x: number; y: number }>();
  const placeWide = () => {
    homes.clear();
    const width = p.body.clientWidth;
    const rows: { y: number; x: number }[] = [];
    const sorted = [...marks.values()].filter((m) => m.rects.length && kind(m) !== "none").sort((a, b) => a.a.end - b.a.end);
    for (const m of sorted) {
      const last = m.rects[m.rects.length - 1];
      const { w, h: ph } = pinSize(m);
      const y = last.y + last.h / 2 - ph / 2;
      const row = rows.find((r) => Math.abs(r.y - y) < ph);
      const x = row ? row.x : width + COMMENT.margin;
      if (row) row.x += w + COMMENT.pinGap;
      else rows.push({ y, x: x + w + COMMENT.pinGap });
      homes.set(m.a.key, { x, y });
    }
  };

  const paintLines = (m: Mark) => {
    const total = m.rects.reduce((s, r) => s + r.w, 0);
    const reach = Math.min(Math.max(m.draw.x, 0), 1) * total;
    let before = 0;
    m.rects.forEach((r, i) => {
      const f = r.w > 0 ? Math.min(Math.max((reach - before) / r.w, 0), 1) : 0;
      m.lines[i].style.clipPath = `inset(-2px ${((1 - f) * 100).toFixed(2)}% -2px 0)`;
      before += r.w;
    });
  };

  const measure = () => {
    const box = p.body.getBoundingClientRect();
    for (const m of marks.values()) {
      const k = kind(m);
      m.rects = k === "none" ? [] : linesOf(rangeOf(p.map, m.a.start, m.a.end), box);
      while (m.lines.length > m.rects.length) m.lines.pop()!.remove();
      while (m.lines.length < m.rects.length) {
        const l = h("div", { class: "cm-line", "data-kind": k });
        if (m.pin.dataset.enter !== undefined) l.dataset.enter = "";
        layer.prepend(l);
        m.lines.push(l);
      }
      m.rects.forEach((r, i) => {
        const l = m.lines[i];
        l.style.transform = `translate(${r.x.toFixed(2)}px, ${(r.y + r.h - 1).toFixed(2)}px)`;
        l.style.width = `${r.w.toFixed(2)}px`;
        l.dataset.kind = k;
        l.toggleAttribute("data-hot", hotKey === m.a.key);
      });
      paintLines(m);
    }
    if (wide) placeWide();
    for (const m of marks.values()) {
      if (m.fly) continue;
      const home = homes.get(m.a.key);
      if (wide) {
        m.pin.hidden = !home;
        if (home) m.pin.style.transform = `translate(${home.x.toFixed(2)}px, ${home.y.toFixed(2)}px)`;
      }
    }
  };

  // ---- 动 ----

  const tick = (dt: number): boolean => {
    const f = feel();
    const fr = f.move * boost();
    const aim = f.aim / boost();
    let moving = false;
    let reflow = false;
    for (const m of marks.values()) {
      // 线从句首往句尾画。
      if (!m.draw.settled(m.drawGoal, 0.001)) {
        m.draw.step(m.drawGoal, COMMENT.draw * boost(), dt, { aim });
        // 停住了就正好画到头（差的那千分之一在最后一行上是看得见的一截缺口）。
        if (m.draw.settled(m.drawGoal, 0.001)) m.draw.hold(m.drawGoal);
        else moving = true;
        paintLines(m);
      }
      // 窄屏：插槽长到气泡那么宽，后面的字被推开。
      if (m.slot) {
        // 气泡本来多宽（飞着的那个按钮还在收窄，按它变成气泡以后的宽让位置）。
        const to = kind(m) === "none" ? 0 : (m.fly && !m.fly.merge ? m.fly.tw : m.pin.offsetWidth) + 4;
        if (!m.slotW.settled(to, 0.2)) {
          m.slotW.step(to, fr, dt, { aim });
          m.slot.style.width = `${Math.max(0, m.slotW.x).toFixed(2)}px`;
          reflow = true;
          moving = true;
        } else if (m.slot.style.width !== `${to}px`) {
          m.slot.style.width = `${to}px`;
          reflow = true;
        } else if (!m.fly) m.grow = false;
      }
    }
    // 插槽变宽了，后面的字挪了：线跟着重摆。
    if (reflow) measure();
    const box = p.body.getBoundingClientRect();
    for (const m of marks.values()) {
      const fl = m.fly;
      if (!fl) continue;
      // 飞过来的按钮追的是气泡此刻该在的地方（窄屏上插槽还在长，那里在挪）。
      let tx: number;
      let ty: number;
      const target = fl.merge ? m.pin : m.slot ?? null;
      if (target && (fl.merge || !wide)) {
        const r = target.getBoundingClientRect();
        tx = r.left - box.left + (fl.merge || !m.slot ? 0 : 4);
        ty = r.top - box.top + (r.height - fl.el.offsetHeight) / 2;
      } else {
        const home = homes.get(m.a.key) ?? { x: fl.x.x, y: fl.y.x };
        tx = home.x;
        ty = home.y;
      }
      const tw = fl.merge ? m.pin.offsetWidth : fl.tw;
      fl.x.step(tx, fr, dt, { aim });
      fl.y.step(ty, fr, dt, { aim });
      fl.w.step(tw, fr, dt, { aim });
      fl.el.style.transform = `translate(${fl.x.x.toFixed(2)}px, ${fl.y.x.toFixed(2)}px)`;
      fl.el.style.width = `${Math.max(fl.w.x, 0).toFixed(2)}px`;
      if (fl.x.settled(tx, 0.5) && fl.y.settled(ty, 0.5) && fl.w.settled(tw, 0.5)) {
        // 到了：落到气泡上（已有的数加一），或者自己就是这一句的气泡，从这里开始画线。
        m.fly = null;
        fl.el.style.removeProperty("width");
        if (fl.merge) fl.el.remove();
        else {
          m.pin = fl.el;
          if (m.slot) {
            m.pin.style.removeProperty("transform");
            m.slot.append(m.pin);
          }
        }
        m.shown = "";
        paintPin(m);
        m.drawGoal = 1;
        measure();
      }
      moving = true;
    }
    return moving;
  };

  // ---- 对外 ----

  const setHot = (key: string | null) => {
    if (hotKey === key) return;
    const prev = hotKey ? marks.get(hotKey) : null;
    hotKey = key;
    for (const m of [prev, key ? marks.get(key) : null]) {
      if (!m) continue;
      const on = hotKey === m.a.key;
      m.pin.toggleAttribute("data-hot", on);
      for (const l of m.lines) l.toggleAttribute("data-hot", on);
    }
  };

  /** 手在正文上：在哪一句的线上就那一句深。 */
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const box = p.body.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    let found: string | null = null;
    for (const m of marks.values()) {
      if (m.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y - 2 && y <= r.y + r.h + 4)) {
        found = m.a.key;
        break;
      }
    }
    setHot(found);
  };
  p.prose.addEventListener("pointermove", onMove, { signal: p.signal });
  p.prose.addEventListener("pointerleave", () => setHot(null), { signal: p.signal });

  const decideMode = () => {
    const room = document.documentElement.clientWidth - p.body.getBoundingClientRect().right;
    const next = room >= COMMENT.room;
    if (next === wide && marks.size === 0) return;
    if (next !== wide) {
      wide = next;
      layer.toggleAttribute("data-narrow", !wide);
      // 换了窗口宽：插槽直接占好位置，读者早先做过什么都不再算「刚做的」（只有正在飞过来的还从 0 长）。
      for (const m of marks.values()) if (!m.fly) m.grow = false;
      if (wide) {
        unmountSlots();
        for (const m of marks.values()) if (!m.fly) layer.append(m.pin);
      } else {
        for (const m of marks.values()) m.pin.style.removeProperty("transform");
      }
    }
    if (!wide) mountSlots();
    for (const m of marks.values()) if (wide && !m.fly && m.pin.parentNode !== layer) layer.append(m.pin);
  };

  const layout = () => {
    decideMode();
    measure();
    // 窄屏刚插进去的插槽从 0 长到气泡宽：交给弹簧。
    run(tick);
  };

  const refresh = (loaded = false) => {
    const seen = new Set<string>();
    for (const a of p.anchors.values()) {
      seen.add(a.key);
      if (expecting.has(a.key)) continue;
      const m = marks.get(a.key);
      if (m) {
        m.a = a;
        paintPin(m);
        const now = kind(m);
        // 原来看不见（还没人评论、喜欢）的这一句现在有了：线从句首画出来。已经画着的不动。
        if (m.kindShown === "none" && now !== "none" && !loaded) {
          m.draw.hold(0);
          m.drawGoal = 1;
          m.grow = true;
        }
        m.kindShown = now;
      } else {
        const n = add(a, loaded);
        if (!loaded) n.drawGoal = 1;
      }
    }
    for (const [key, m] of marks) {
      if (seen.has(key)) continue;
      for (const l of m.lines) l.remove();
      m.pin.remove();
      m.slot?.remove();
      marks.delete(key);
    }
    layout();
    // 读进来的：下一帧拿掉 data-enter，CSS 让它们淡出来。
    requestAnimationFrame(() => {
      for (const el of layer.querySelectorAll<HTMLElement>("[data-enter]")) delete el.dataset.enter;
      for (const m of marks.values()) delete m.pin.dataset.enter;
    });
  };

  const sized = new ResizeObserver(() => layout());
  sized.observe(p.prose);
  sized.observe(document.documentElement);
  document.fonts?.addEventListener?.("loadingdone", layout, { signal: p.signal } as AddEventListenerOptions);

  return {
    refresh,
    layout,
    wide: () => wide,
    pin: (key) => marks.get(key)?.pin ?? null,
    lastLine: (key) => {
      const m = marks.get(key);
      if (!m) return null;
      if (!m.rects.length) m.rects = linesOf(rangeOf(p.map, m.a.start, m.a.end), p.body.getBoundingClientRect());
      return m.rects[m.rects.length - 1] ?? null;
    },
    expect(key) {
      expecting.add(key);
    },
    cancel(key) {
      expecting.delete(key);
      refresh();
    },
    land(key, el) {
      expecting.delete(key);
      const a = p.anchors.get(key);
      if (!a) {
        el.remove();
        return;
      }
      let m = marks.get(key);
      const merge = !!m && !!m.shown && !m.shown.startsWith("none") && !m.fly;
      if (m) m.a = a;
      else {
        m = add(a, false);
        m.shown = "";
      }
      // 按钮从此刻的位置换进这一层（换坐标系，画出来的位置不变），追到气泡上。
      const box = p.body.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      el.className = "cm-pin";
      el.removeAttribute("aria-busy");
      el.dataset.key = key;
      el.dataset.flying = "";
      el.style.transform = `translate(${r.left - box.left}px, ${r.top - box.top}px)`;
      el.style.width = `${r.width}px`;
      layer.append(el);
      const fx = new Spring(r.left - box.left);
      const fy = new Spring(r.top - box.top);
      const fw = new Spring(r.width);
      if (!merge) {
        // 它要变成这一句的气泡：图标和数先换成气泡的，宽度由弹簧从按钮宽收到气泡宽。
        const old = m.pin;
        m.pin = el;
        el.replaceChildren(bubble(), h("span", { class: "cm-pin-n", "data-n": String(a.thread.commentCount || likeCount(p, a.key)) }));
        el.setAttribute("aria-label", label(m));
        el.setAttribute("aria-expanded", "false");
        el.onclick = () => open(key);
        el.onpointerenter = () => setHot(key);
        el.onpointerleave = () => setHot(null);
        old.remove();
      }
      // 变成气泡以后本来多宽：拿掉锁着的宽量一次，再锁回按钮的宽，由弹簧收过去。
      el.style.width = "";
      const tw = el.offsetWidth;
      el.style.width = `${r.width}px`;
      m.fly = { el, x: fx, y: fy, w: fw, merge, tw };
      delete el.dataset.flying;
      m.drawGoal = 0;
      layout();
    },
    hot: setHot,
    stop() {
      sized.disconnect();
      unmountSlots();
      layer.remove();
    },
  };
}
