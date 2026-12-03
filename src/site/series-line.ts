// 一组文章的那条线：在组里的文章上，顶栏下沿那条「读到哪了」的细线分成一段一段，一段一篇（文件夹里的先后）。
//
// 推（BUILD-LOG 第 9 节）：原来想用墨色有多长同时表示「整组读到哪」和「现在在哪一篇」。用户点第三章，墨色却停在第二段
// 末尾（第三篇读了 0），被点的那一段一点没变，看着像没点上（第 2、6 条）。所以拆开：
// - 「现在在哪一篇」自己有样子：当前那一段是一道 4 像素的粗条（和左边轴上「读到哪了」那一横同一个说法）。点另一段，
//   被点的那一段同一帧按下去变深，粗条从原来那一段滑过去，是同一个东西挪过去（第 1 条）。
// - 墨色只管「这一篇读到哪了」，只在粗条里从左往右长，跟着滚动一比一走。
// - 前面几段不自动填满：跳着读时，没读的那篇不能假装读过。真读完过（正文底边进过屏幕）的那一段留一道浅色，记在本机。
// - 手放到线上，那一段变粗，底下长出篇名；点它，长出来的篇名就是新一页的大标题，飞过去（借给换页，src/motion/morph.ts）。
//
// 段和篇名由文章页自己给（[slug].astro 里的 <template data-series>，没有 JS 时不出现）；这里把它放进顶栏。
// 同一组里换篇，线留着、粗条滑过去；去了别的组、不在组里的文章、列表，整条淡掉。读屏读到的是一个以组名命名的导航。

import { boost, feel } from "../motion/feel.ts";
import { run, type Tick } from "../motion/loop.ts";
import { lendSource } from "../motion/morph.ts";
import { initPress } from "../motion/press.ts";
import { pageKey, shouldHandle } from "../motion/route.ts";
import { Spring } from "../motion/spring.ts";
import { readFraction } from "./progress.ts";

/** 读完过的文章（本机记着）。 */
const READ_KEY = "anchorite:read";
function readIds(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(READ_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
function markRead(id: string): void {
  const ids = readIds();
  if (ids.has(id)) return;
  ids.add(id);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify([...ids]));
  } catch {
    // 本机存不了（隐私模式满了）：不记，下次来不显示读过，不影响读。
  }
}

interface Line {
  nav: HTMLElement;
  group: string;
  segs: HTMLAnchorElement[];
  ids: string[];
  here: HTMLElement;
  fill: HTMLElement;
  /** 粗条的左边（相对这条线）。 */
  x: Spring;
  /** 墨色占粗条的几成。 */
  f: Spring;
  cur: number;
  /** 正在换篇：粗条在滑、墨色用弹簧走；走完了再交回给滚动。 */
  moving: boolean;
  /** 这一次淡出的记号：掉头回来时清掉，上一次淡出留下的计时器认不出就不动它。 */
  leaving: object | null;
}

let line: Line | null = null;
/** 正在淡出的那几条：淡完之前又回到那一组，就是那一条从此刻的透明度掉头回来，不另做一条。 */
const fading = new Set<Line>();

const template = () => document.querySelector<HTMLTemplateElement>("main[data-swap] template[data-series]");
const prose = () => document.querySelector("main[data-swap] .prose");

/** 这一篇读了几成（和 progress.ts 同一个算法）。 */
function fraction(): number {
  const p = prose();
  if (!p) return 0;
  return readFraction(scrollY, p.getBoundingClientRect().bottom + scrollY, innerHeight);
}

/** 正文的底边进过屏幕，就算读完过。 */
function checkRead(L: Line): void {
  const p = prose();
  if (!p || p.getBoundingClientRect().bottom > innerHeight) return;
  markRead(L.ids[L.cur]);
  L.segs[L.cur]?.setAttribute("data-read", "");
}

/** 段从这一页的 template 里换新的（篇名每一页都重新拿：上一程飞走的那个篇名留在这里的只是个替身）。 */
function fill(L: Line, t: HTMLTemplateElement): void {
  for (const s of L.segs) s.remove();
  L.here.before(t.content.cloneNode(true));
  L.segs = [...L.nav.querySelectorAll<HTMLAnchorElement>("a.seg")];
  L.ids = L.segs.map((a) => a.dataset.id ?? "");
  const read = readIds();
  L.segs.forEach((a, i) => {
    if (read.has(L.ids[i])) a.setAttribute("data-read", "");
  });
  L.cur = Number(t.dataset.cur ?? 0);
  initPress(L.nav);
}

function build(t: HTMLTemplateElement, head: HTMLElement): Line {
  const nav = document.createElement("nav");
  nav.className = "read-group";
  nav.dataset.hidden = "";
  head.append(nav);
  const here = document.createElement("span");
  here.className = "read-here";
  here.setAttribute("aria-hidden", "true");
  const fillEl = document.createElement("span");
  fillEl.className = "read-here-fill";
  here.append(fillEl);
  nav.append(here);
  const L: Line = { nav, group: "", segs: [], ids: [], here, fill: fillEl, x: new Spring(0), f: new Spring(0), cur: 0, moving: false, leaving: null };
  adopt(L, t);
  L.x.hold(L.segs[L.cur]?.offsetLeft ?? 0);
  // 进来时淡出来（列表上没有这条线，没有来处）；下一帧再拿掉，才有过渡。
  requestAnimationFrame(() => delete nav.dataset.hidden);

  // 点一段：借出它长出来的篇名，换页时它飞去当大标题。只借看得见的（触屏没有悬停，篇名没长出来，就不飞）。
  // 和路由同样的条件：带修饰键、中键（开新标签页）不借。
  nav.addEventListener(
    "click",
    (e) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a.seg") : null;
      if (!a || a.hasAttribute("aria-current")) return;
      const url = shouldHandle(
        { button: e.button, meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, defaultPrevented: e.defaultPrevented },
        { href: a.href, target: a.target, download: false },
        location.href,
      );
      if (!url || pageKey(url) === pageKey(new URL(location.href))) return;
      const label = a.querySelector<HTMLElement>(".seg-label");
      const title = label?.querySelector<HTMLElement>("[data-morph]");
      if (label && title && Number(getComputedStyle(label).opacity) > 0.5) lendSource([title]);
    },
    true,
  );
  return L;
}

function adopt(L: Line, t: HTMLTemplateElement): void {
  L.group = t.dataset.group ?? "";
  L.nav.setAttribute("aria-label", t.dataset.title ?? "这一组");
  fill(L, t);
}

function paint(L: Line): void {
  const seg = L.segs[L.cur];
  if (!seg) return;
  L.here.style.width = `${seg.offsetWidth}px`;
  L.here.style.translate = `${L.x.x.toFixed(2)}px 0`;
  L.fill.style.scale = `${Math.min(Math.max(L.f.x, 0), 1).toFixed(4)} 1`;
}

const tick: Tick = (dt) => {
  const L = line;
  if (!L || !L.nav.isConnected) return false;
  const seg = L.segs[L.cur];
  if (!seg) return false;
  const f = feel();
  const fr = f.move * boost();
  const aim = f.aim / boost();
  const tx = seg.offsetLeft;
  L.x.step(tx, fr, dt, { aim });
  // 粗条滑到了，墨色才从 0 长到这一篇该有的那么多（后退回读到一半的文章）；滑的路上是空的，墨色属于这一篇。
  const there = L.x.settled(tx, 0.5);
  const to = there ? fraction() : 0;
  L.f.step(to, fr, dt, { aim });
  paint(L);
  if (there && L.f.settled(to, 0.002)) {
    L.x.hold(tx);
    L.f.hold(to);
    L.moving = false;
    paint(L);
    checkRead(L);
    return false;
  }
  return true;
};

/** 滚动、窗口变了：墨色一比一跟着；粗条贴着当前那一段。 */
function follow(): void {
  const L = line;
  if (!L || L.moving) return;
  L.x.hold(L.segs[L.cur]?.offsetLeft ?? 0);
  L.f.hold(fraction());
  paint(L);
  checkRead(L);
}

/** 淡多久（毫秒）：CSS 里 calm 那条曲线的时长（随手感变），再留一点余量。 */
function calmMs(): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--ms-calm");
  return (parseFloat(v) || 300) + 120;
}

function leave(L: Line): void {
  fading.add(L);
  const token = {};
  L.leaving = token;
  L.nav.dataset.hidden = "";
  L.nav.inert = true;
  const done = () => {
    if (L.leaving !== token) return;
    fading.delete(L);
    L.nav.remove();
  };
  // 只认这条线自己的透明度过渡：段、篇名的过渡结束也会冒泡上来，不能淡到一半就被拿掉。
  const end = (e: TransitionEvent) => {
    if (e.target !== L.nav || e.propertyName !== "opacity") return;
    L.nav.removeEventListener("transitionend", end);
    done();
  };
  L.nav.addEventListener("transitionend", end);
  setTimeout(done, calmMs());
}

/** 正在淡出的那一条又回来：拿掉「藏起来」，CSS 从此刻的透明度掉头。 */
function revive(L: Line): void {
  fading.delete(L);
  L.leaving = null;
  delete L.nav.dataset.hidden;
  L.nav.inert = false;
}

function sync(head: HTMLElement, first: boolean): void {
  const t = template();
  if (line && line.group !== t?.dataset.group) {
    leave(line);
    line = null;
  }
  if (!t) return;
  if (!line) {
    // 刚离开这一组、还没淡完又回来（回列表半路按前进，去了别的组又马上后退）：同一条线掉头，不另做一条。
    const back = [...fading].find((L) => L.group === t.dataset.group);
    if (back) {
      line = back;
      revive(back);
    }
  }
  if (line) {
    // 同一组里换篇：线留着，换新的段（篇名重新拿），粗条从原来那一段滑过去，墨色重新长。
    line.x.release(line.x.v);
    adopt(line, t);
  } else {
    line = build(t, head);
    if (first) {
      line.f.hold(fraction());
      paint(line);
      checkRead(line);
      return;
    }
  }
  line.moving = true;
  run(tick);
}

export function initSeriesLine(): void {
  const head = document.querySelector<HTMLElement>(".site-head");
  if (!head) return;
  sync(head, true);
  addEventListener("route", () => sync(head, false));
  addEventListener("scroll", follow, { passive: true });
  addEventListener("resize", follow);
  const body = document.querySelector(".site-body");
  if (body) new ResizeObserver(follow).observe(body);
}
