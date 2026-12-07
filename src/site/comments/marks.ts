// 有人喜欢、有人评论的句子：下面一道虚线；有评论的，句末右下再挂一个小标记（气泡和条数）。
//
// 线不改正文：画在正文上面单独一层（.cm-layer），按那一句每一行的矩形（Range.getClientRects）摆，Ctrl F、选字、
// 读屏都照常。喜欢和评论是同一种淡虚线（都是「有人对这一句有态度」；实线是链接的样子），画在字框底下，离字底几像素，
// 不贴着字（用户指出过）。手放在那一句上、放在它的标记上，线和标记一起深一点：看得出这一句能点、标记是哪一句的。
//
// 评论的标记像知乎那样：挂在句末那个字的右下，比虚线略低，落在行和行之间的空隙里，不占位置、不推正文的字（评论比正文
// 晚到，插进正文会把正读着的字推开）。只有评论有标记：评论有内容要看；喜欢只是一个数，点这一句、在小条上看。
// 点标记，是标记自己长成这一句的评论框（pop.ts），关上时缩回标记。
//
// 读进来时已经有的：安静地淡出来，线是画好的（常用的东西少动）。读者自己刚发的、刚喜欢的：线从句首往句尾画出来，
// 标记从句末那一点长出来，看得见挂在了哪一句、从哪到哪。

import { COMMENT, MARK, boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import { bubble, h } from "./dom.ts";
import { likeCount, type Anchor, type Page } from "./page.ts";
import { rangeOf } from "./text.ts";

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
  /** 这一句的字号：字的底在字框中线往下半个字号（字框比字高，高多少看字体，不能按字框的底边量）。 */
  fs: number;
  /** 标记多宽（量的时候记下，借走以后标记里空了量不出来）。 */
  pinW: number;
  /** 读进来的、这一帧才画出来：线和标记安静地淡出来（下一帧拿掉）。记在句子自己身上：只有人喜欢的句子没有标记。 */
  enter: boolean;
  /** 评论的标记（只有有评论的句子才有）。 */
  pin: HTMLElement | null;
  /** 标记里的数：一个元素，数写在属性里由 CSS 画（复制、Ctrl F、阅读模式不带上它）。标记长成评论框时连同图标一起被借走。 */
  num: HTMLElement | null;
  /** 标记长出来到几成（读者自己发的第一条：从句末那一点长出来）。 */
  pinS: Spring;
  /** 线画到几成（0 到 1）。 */
  draw: Spring;
  drawGoal: number;
  /** 上一次画的是哪种（comment / like / none）：从 none 变出来的，线才从头画。 */
  kindShown: string;
}

export interface Marks {
  /**
   * 数据变了：加上新的句子，去掉没了的，数换成新的。loaded：这是读进来的（安静地淡出来、线是画好的）；
   * 不然是读者刚做的（新出现的线从句首画到句尾、新的标记从句末长出来，已经画着的不动、只换数）。
   */
  refresh(loaded?: boolean): void;
  /** 重新量、重新摆（窗口变了、字体到了、折叠块开收了）。 */
  layout(): void;
  /** 这一句评论的标记（没有评论的句子没有）。 */
  pin(key: string): HTMLElement | null;
  /** 标记此刻在哪（相对 .post-body；借给评论框时标记里空了，宽高按借走之前的）。 */
  pinBox(key: string): Line | null;
  /** 那一句最后一行（相对 .post-body）。 */
  lastLine(key: string): Line | null;
  /** 点在 (x, y)（相对视口）是哪一句有虚线的句子；不是返回 null。 */
  at(x: number, y: number): string | null;
  hot(key: string | null): void;
  /**
   * 评论框借走标记里的零件（图标和数）当标题（pop.ts）：同一个东西，不另画一个。记下借走之前的大小（缩回去的目标），
   * 标记藏起来；还回来再露出来。
   */
  lend(key: string): { nodes: Node[]; size: { w: number; h: number } } | null;
  giveBack(key: string, nodes: Node[]): void;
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
  let hotKey: string | null = null;
  /** 标记被借走时（长成了评论框）记下的大小：缩回去的目标。 */
  const lentSize = new Map<string, { w: number; h: number }>();

  const kind = (m: Mark) => (m.a.thread.commentCount ? "comment" : likeCount(p, m.a.key) ? "like" : "none");

  const makePin = (m: Mark) => {
    const key = m.a.key;
    const num = h("span", { class: "cm-pin-n" });
    const pin = h("button", { type: "button", class: "cm-pin", "data-press": true, "aria-expanded": "false", "data-key": key }, [bubble(), num]);
    pressable(pin);
    pin.addEventListener("click", () => open(key));
    pin.addEventListener("pointerenter", () => setHot(key));
    pin.addEventListener("pointerleave", () => setHot(null));
    m.pin = pin;
    m.num = num;
    layer.append(pin);
  };

  /** 标记里的数、读屏的名字（借走了也照样改：数跟着那个元素走）。没有评论了：标记收掉。 */
  const paintPin = (m: Mark, loaded: boolean) => {
    const n = m.a.thread.commentCount;
    if (!n) {
      if (m.pin && !lentSize.has(m.a.key)) {
        m.pin.remove();
        m.pin = null;
        m.num = null;
      }
      return;
    }
    if (!m.pin) {
      makePin(m);
      // 读进来的：淡出来；读者自己发的第一条：从句末那一点长出来。
      if (loaded) {
        m.pin!.dataset.enter = "";
        m.pinS.hold(1);
      } else m.pinS.hold(0);
    }
    m.num!.dataset.n = String(n);
    m.pin!.setAttribute("aria-label", `这一句有 ${n} 条评论`);
  };

  const add = (a: Anchor, loaded: boolean): Mark => {
    const m: Mark = {
      a,
      lines: [],
      rects: [],
      fs: 16,
      pinW: 0,
      enter: loaded,
      pin: null,
      num: null,
      pinS: new Spring(1),
      draw: new Spring(loaded ? 1 : 0),
      drawGoal: loaded ? 1 : 0,
      kindShown: "none",
    };
    marks.set(a.key, m);
    paintPin(m, loaded);
    m.kindShown = kind(m);
    return m;
  };

  // ---- 摆 ----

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

  /** 一行字的底（相对 .post-body）：字框中线往下半个字号。 */
  const inkBottom = (r: Line, fs: number) => r.y + r.h / 2 + fs / 2;

  /** 屏幕右边在哪（相对 .post-body）：量的时候记下。 */
  let edge = Infinity;

  /**
   * 标记挂在哪：左边贴着句末那个字的右边，竖着比虚线低一点（在行和行之间，不压上下两行的字）。窄屏上句子正好在行尾
   * 结束时，标记会伸出屏幕被裁掉半个数：往左收进屏幕（它在两行之间，和句末那个字上下错开，不压字）。
   */
  const pinHome = (m: Mark): { x: number; y: number } | null => {
    const last = m.rects[m.rects.length - 1];
    if (!last) return null;
    return { x: Math.min(last.x + last.w + MARK.gap, edge - m.pinW - MARK.gap), y: inkBottom(last, m.fs) + MARK.under - MARK.drop };
  };

  const paintPinPlace = (m: Mark) => {
    if (!m.pin) return;
    const home = pinHome(m);
    m.pin.hidden = !home;
    if (!home) return;
    const s = Math.min(Math.max(m.pinS.x, 0), 1);
    m.pin.style.transform = `translate(${home.x.toFixed(2)}px, ${home.y.toFixed(2)}px)`;
    // 读者自己发的第一条：从左上（句末那个字旁边）那一点长出来。
    m.pin.style.scale = s < 1 ? String(COMMENT.grow + (1 - COMMENT.grow) * s) : "";
    // 长出来时透明度每帧由弹簧写：CSS 的透明度过渡不再追一次（不然缩放到了，透明度还慢半拍）。
    m.pin.toggleAttribute("data-growing", s < 1);
    if (s < 1) m.pin.style.opacity = String(s);
    else m.pin.style.removeProperty("opacity");
  };

  const measure = () => {
    const box = p.body.getBoundingClientRect();
    edge = document.documentElement.clientWidth - box.left;
    for (const m of marks.values()) {
      if (m.pin && !lentSize.has(m.a.key)) m.pinW = m.pin.offsetWidth;
      const k = kind(m);
      const range = rangeOf(p.map, m.a.start, m.a.end);
      m.rects = k === "none" ? [] : linesOf(range, box);
      const at = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
      if (at) m.fs = parseFloat(getComputedStyle(at).fontSize) || m.fs;
      while (m.lines.length > m.rects.length) m.lines.pop()!.remove();
      while (m.lines.length < m.rects.length) {
        const l = h("div", { class: "cm-line" });
        if (m.draw.x >= 1 && m.enter) l.dataset.enter = "";
        layer.prepend(l);
        m.lines.push(l);
      }
      m.rects.forEach((r, i) => {
        const l = m.lines[i];
        l.style.transform = `translate(${r.x.toFixed(2)}px, ${(inkBottom(r, m.fs) + MARK.under).toFixed(2)}px)`;
        l.style.width = `${r.w.toFixed(2)}px`;
        l.toggleAttribute("data-hot", hotKey === m.a.key);
      });
      paintLines(m);
      paintPinPlace(m);
    }
  };

  // ---- 动 ----

  const tick = (dt: number): boolean => {
    const f = feel();
    const aim = f.aim / boost();
    let moving = false;
    for (const m of marks.values()) {
      // 线从句首往句尾画。
      if (!m.draw.settled(m.drawGoal, 0.001)) {
        m.draw.step(m.drawGoal, COMMENT.draw * boost(), dt, { aim });
        // 停住了就正好画到头（差的那千分之一在最后一行上是看得见的一截缺口）。
        if (m.draw.settled(m.drawGoal, 0.001)) m.draw.hold(m.drawGoal);
        else moving = true;
        paintLines(m);
      }
      if (m.pin && !m.pinS.settled(1, 0.002)) {
        m.pinS.step(1, f.move * boost(), dt, { aim });
        if (m.pinS.settled(1, 0.002)) m.pinS.hold(1);
        else moving = true;
        paintPinPlace(m);
      }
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
      m.pin?.toggleAttribute("data-hot", on);
      for (const l of m.lines) l.toggleAttribute("data-hot", on);
    }
  };

  /** 点在哪一句有虚线的句子上（视口坐标）：按那一句每一行的矩形认，上下各放宽一点（线画在字框底下）。 */
  const at = (cx: number, cy: number): string | null => {
    const box = p.body.getBoundingClientRect();
    const x = cx - box.left;
    const y = cy - box.top;
    for (const m of marks.values()) {
      if (m.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y - 2 && y <= inkBottom(r, m.fs) + MARK.under + 2)) return m.a.key;
    }
    return null;
  };

  /** 手在正文上：在哪一句的线上就那一句深。 */
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    setHot(at(e.clientX, e.clientY));
  };
  p.prose.addEventListener("pointermove", onMove, { signal: p.signal });
  p.prose.addEventListener("pointerleave", () => setHot(null), { signal: p.signal });

  const layout = () => {
    measure();
    run(tick);
  };

  const refresh = (loaded = false) => {
    const seen = new Set<string>();
    for (const a of p.anchors.values()) {
      seen.add(a.key);
      const m = marks.get(a.key);
      if (m) {
        m.a = a;
        paintPin(m, loaded);
        const now = kind(m);
        // 原来看不见（还没人评论、喜欢）的这一句现在有了：线从句首画出来；是读进来的，线是画好的、淡出来。已经画着的不动。
        if (m.kindShown === "none" && now !== "none") {
          m.draw.hold(loaded ? 1 : 0);
          m.drawGoal = 1;
          m.enter = loaded;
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
      m.pin?.remove();
      marks.delete(key);
    }
    layout();
    // 读进来的：下一帧拿掉 data-enter，CSS 让它们淡出来。
    requestAnimationFrame(() => {
      for (const el of layer.querySelectorAll<HTMLElement>("[data-enter]")) delete el.dataset.enter;
      for (const m of marks.values()) m.enter = false;
    });
  };

  const sized = new ResizeObserver(() => layout());
  sized.observe(p.prose);
  sized.observe(document.documentElement);
  document.fonts?.addEventListener?.("loadingdone", layout, { signal: p.signal } as AddEventListenerOptions);

  return {
    refresh,
    layout,
    pin: (key) => marks.get(key)?.pin ?? null,
    pinBox(key) {
      const m = marks.get(key);
      if (!m?.pin) return null;
      const home = pinHome(m);
      if (!home) return null;
      // 借走以后标记里空了，量出来没宽：用借走之前的。
      let size = lentSize.get(key);
      if (!size) size = { w: m.pin.offsetWidth, h: m.pin.offsetHeight };
      return { x: home.x, y: home.y, w: size.w, h: size.h };
    },
    lastLine: (key) => {
      const m = marks.get(key);
      if (!m) return null;
      if (!m.rects.length) m.rects = linesOf(rangeOf(p.map, m.a.start, m.a.end), p.body.getBoundingClientRect());
      return m.rects[m.rects.length - 1] ?? null;
    },
    at,
    hot: setHot,
    stop() {
      sized.disconnect();
      layer.remove();
    },
    lend(key) {
      const m = marks.get(key);
      if (!m?.pin) return null;
      const size = lentSize.get(key) ?? { w: m.pin.offsetWidth, h: m.pin.offsetHeight };
      lentSize.set(key, size);
      const nodes = [...m.pin.childNodes];
      m.pin.style.visibility = "hidden";
      return { nodes, size };
    },
    giveBack(key, nodes) {
      const m = marks.get(key);
      lentSize.delete(key);
      if (!m?.pin) return;
      m.pin.append(...nodes);
      m.pin.style.removeProperty("visibility");
      // 借着的时候评论删光了（少见）：现在收掉。
      if (!m.a.thread.commentCount) paintPin(m, true);
    },
  };
}
