// 换页时的形变：两页里 data-morph 相同的元素是同一个东西，保留节点挪过去，一路变到新位置、新字号。
//
// 标题被切成一段一段（data-seg，见 src/lib/segments.ts），每一段各自是一个会动的东西：换行变了的时候，
// 每段各自走到新的行上，而不是整块重排一下跳过去。没切段的（日期）整个一起动。
//
// 每段的状态放在文档坐标里（左上角的 x、y，字号 s），各一根弹簧；目标是它在新页面里排好的位置和字号。
// 每一帧：先把每段的字号设成此刻的 s（字是真的按这个字号排出来的，不是缩放的图，所以一直清楚），再量出每段
// 按这个字号排在哪，用相对定位把它从排好的地方挪到此刻该在的 x、y。
// 段所在的那一块（文章页的标题、列表里的那一行标题）在动的时候锁成它最后的宽高：段在里面怎么折行，外面的内容都不动。
// 段是普通的行内元素：Ctrl F 能跨段搜到整句，读屏也连着念。
// 换页、滚动、半路再换页，弹簧的状态都不变，只换目标（或者换坐标系），所以随时可打断、速度不断。

import { boost, feel, ROUTE } from "./feel.ts";
import { run } from "./loop.ts";
import { Spring } from "./spring.ts";

interface Mover {
  el: HTMLElement;
  /** 它所在的那一块：动的时候锁住宽高。 */
  box: HTMLElement | null;
  x: Spring;
  y: Spring;
  s: Spring;
  /** 不挪、不改字号时它排在哪（文档坐标），字号多大：弹簧的目标。 */
  lx: number;
  ly: number;
  ls: number;
  /** 此刻加上去的相对定位偏移。 */
  ox: number;
  oy: number;
}

/** 正在离开的一页：整块留在屏幕上原来的地方淡掉。半路又要回到这一页，就把它拿回来，不再导入一份新的。 */
interface Leaving {
  layer: HTMLElement;
  main: HTMLElement;
  o: Spring;
  taken: boolean;
}

/** 正在动的每一段，按「data-morph 的值 + 第几段」认。 */
const movers = new Map<string, Mover>();
/** 正在离开的页面，按页面认。 */
const leavingPages = new Map<string, Leaving>();

/**
 * 相对定位要加多少：此刻该在 `want`，量到的位置是 `measured`（已经带着偏移 `current`）。纯函数，测试用。
 */
export function offsetFor(want: number, measured: number, current: number): number {
  return want - (measured - current);
}

/** 会动的那几段：切过段的是每一段，没切的就是它自己。 */
function partsOf(el: HTMLElement): HTMLElement[] {
  const segs = [...el.querySelectorAll<HTMLElement>("[data-seg]")];
  return segs.length ? segs : [el];
}

/** 段所在的那一块：往上找第一个不是行内的祖先（文章页的 h1、列表里的那一行标题、日期外面那个 time）。 */
function boxOf(el: HTMLElement): HTMLElement | null {
  let b: HTMLElement | null = el;
  while (b && getComputedStyle(b).display === "inline") b = b.parentElement;
  return b;
}

function unlock(box: HTMLElement): void {
  for (const p of ["width", "height", "box-sizing"]) box.style.removeProperty(p);
}

/** 此刻画出来的样子：正在动的用它弹簧的状态，没在动的（或者弹簧属于已经丢掉的节点）量一下。 */
function capture(el: HTMLElement, key: string): { mover: Mover; resting: boolean } {
  const m = movers.get(key);
  if (m && m.el === el) return { mover: m, resting: false };
  if (m) {
    release(m);
    movers.delete(key);
  }
  const r = el.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
  const mover: Mover = {
    el,
    box: null,
    x: new Spring(r.left + scrollX),
    y: new Spring(r.top + scrollY),
    s: new Spring(fs),
    lx: 0,
    ly: 0,
    ls: fs,
    ox: 0,
    oy: 0,
  };
  movers.set(key, mover);
  return { mover, resting: true };
}

/**
 * 量它们不挪、不改字号时排在哪（弹簧的目标），再把各自所在的那一块锁成这时的宽高。
 * 先把样式全拿掉再一起量，只触发一次排版。
 */
function measureTargets(ms: Mover[]): void {
  for (const m of ms) {
    if (m.box) unlock(m.box);
    for (const p of ["font-size", "left", "top"]) m.el.style.removeProperty(p);
    m.ox = 0;
    m.oy = 0;
  }
  for (const m of ms) m.box = boxOf(m.el);
  const sizes = new Map<HTMLElement, DOMRect>();
  for (const m of ms) {
    const r = m.el.getBoundingClientRect();
    m.lx = r.left + scrollX;
    m.ly = r.top + scrollY;
    m.ls = parseFloat(getComputedStyle(m.el).fontSize) || m.ls;
    if (m.box && !sizes.has(m.box)) sizes.set(m.box, m.box.getBoundingClientRect());
  }
  for (const [box, r] of sizes) {
    box.style.boxSizing = "border-box";
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
  }
}

/** 按弹簧此刻的状态画：先写字号，再一起量排在哪，最后写偏移。一帧只触发一次排版。 */
function paint(ms: Mover[]): void {
  for (const m of ms) {
    m.el.style.position = "relative";
    m.el.style.fontSize = `${m.s.x.toFixed(3)}px`;
  }
  const rects = ms.map((m) => m.el.getBoundingClientRect());
  ms.forEach((m, i) => {
    m.ox = offsetFor(m.x.x, rects[i].left + scrollX, m.ox);
    m.oy = offsetFor(m.y.x, rects[i].top + scrollY, m.oy);
    m.el.style.left = `${m.ox.toFixed(2)}px`;
    m.el.style.top = `${m.oy.toFixed(2)}px`;
  });
}

/** 一段落定（或者被丢掉）：拿掉它的样式；它所在的那一块没有别的段还在动，就解锁。 */
function release(m: Mover): void {
  for (const p of ["position", "font-size", "left", "top"]) m.el.style.removeProperty(p);
  const box = m.box;
  if (box && ![...movers.values()].some((o) => o !== m && o.box === box)) unlock(box);
}

const tick = (dt: number): boolean => {
  const f = feel();
  const fr = f.move * boost();
  const live: Mover[] = [];
  for (const [key, m] of movers) {
    if (!m.el.isConnected) {
      movers.delete(key);
      continue;
    }
    m.x.step(m.lx, fr, dt, { aim: f.aim });
    m.y.step(m.ly, fr, dt, { aim: f.aim });
    m.s.step(m.ls, fr, dt, { aim: f.aim });
    if (m.x.settled(m.lx, 0.05) && m.y.settled(m.ly, 0.05) && m.s.settled(m.ls, 0.01)) {
      movers.delete(key);
      release(m);
    } else {
      live.push(m);
    }
  }
  if (live.length) paint(live);
  return movers.size > 0;
};

/** 排版可能变了（窗口变了、字体或晚到的样式表到了）：重新量目标，从此刻的样子接着画。 */
export function relayout(): void {
  const all = [...movers.values()].filter((m) => m.el.isConnected);
  if (!all.length) return;
  measureTargets(all);
  paint(all);
}

if (typeof window !== "undefined") {
  addEventListener("resize", relayout);
  document.fonts?.addEventListener?.("loadingdone", relayout);
}

export interface SwapOptions {
  /** 正在离开的这一页、要去的那一页（pageKey）。 */
  leaving: string;
  coming: string;
  /** 新页面该滚到哪（换好内容的同一帧里滚过去）。拿回来的页面不用它：放回它原来在屏幕上的位置。 */
  scroll: () => number;
}

/**
 * 把 oldMain 换成新页面（`make` 造一个；要去的那一页如果还在淡出，就拿回它）。
 * 两页里 data-morph 相同的元素：旧的那个节点挪进新页面占位的地方（属性照新页面的来），从此刻的样子变过去；
 * 它原来的位置留一个看不见的替身，旧页面剩下的内容不会因为少了它而重排。
 * 旧页面原地淡掉；新页面里标了 data-enter 的东西升上来（拿回来的页面从此刻的透明度接着变回来）。
 * 返回挪过去的那些元素。
 */
export function morphSwap(oldMain: HTMLElement, make: () => HTMLElement, opts: SwapOptions): HTMLElement[] {
  const oldX = scrollX;
  const oldY = scrollY;

  // 0. 要去的那一页还在淡出：拿回来。
  const back = leavingPages.get(opts.coming);
  let backTop = 0;
  let newMain: HTMLElement;
  if (back) {
    leavingPages.delete(opts.coming);
    back.taken = true;
    newMain = back.main;
    backTop = newMain.getBoundingClientRect().top;
    newMain.style.opacity = String(Math.max(back.o.x, 0));
    for (const p of ["position", "left", "top", "width", "margin"]) newMain.style.removeProperty(p);
    newMain.setAttribute("data-swap", "");
  } else {
    newMain = make();
  }

  // 1. 记下同一个东西此刻的样子（每一段），节点挪进新页面占位的地方，原处留一个看不见的替身。
  const olds = new Map<string, HTMLElement>();
  for (const el of oldMain.querySelectorAll<HTMLElement>("[data-morph]:not([data-ghost])")) {
    olds.set(el.dataset.morph ?? "", el);
  }
  const moved: HTMLElement[] = [];
  const moving: { mover: Mover; resting: boolean }[] = [];
  for (const slot of newMain.querySelectorAll<HTMLElement>("[data-morph]")) {
    const id = slot.dataset.morph ?? "";
    const el = olds.get(id);
    if (!el) continue;
    partsOf(el).forEach((part, i) => moving.push(capture(part, `${id}\u0000${i}`)));
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.style.visibility = "hidden";
    ghost.setAttribute("aria-hidden", "true");
    ghost.dataset.ghost = "";
    el.replaceWith(ghost);
    // 样式归属（class、Astro 的作用域属性）照新页面的来。
    for (const a of [...el.attributes]) if (a.name !== "style") el.removeAttribute(a.name);
    for (const a of [...slot.attributes]) {
      if (a.name !== "style" && a.name !== "aria-hidden" && a.name !== "data-ghost") el.setAttribute(a.name, a.value);
    }
    slot.replaceWith(el);
    moved.push(el);
  }
  // 拿回来的页面里没被换掉的替身（它的真身不在这一页）：让它重新看得见，不能有标题一直隐着。
  for (const g of newMain.querySelectorAll<HTMLElement>("[data-ghost]")) {
    g.style.removeProperty("visibility");
    g.removeAttribute("aria-hidden");
    delete g.dataset.ghost;
    for (const part of [g, ...partsOf(g)]) {
      for (const p of ["position", "font-size", "left", "top", "width", "height", "box-sizing"]) part.style.removeProperty(p);
    }
  }

  // 2. 旧页面整块留在屏幕上原来的地方，原地淡掉。
  const rect = oldMain.getBoundingClientRect();
  oldMain.replaceWith(newMain);
  back?.layer.remove();
  leavingPages.get(opts.leaving)?.layer.remove();
  const layer = document.createElement("div");
  layer.className = "route-leaving";
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  oldMain.removeAttribute("data-swap");
  oldMain.style.position = "absolute";
  oldMain.style.left = `${rect.left}px`;
  oldMain.style.top = `${rect.top}px`;
  oldMain.style.width = `${rect.width}px`;
  oldMain.style.margin = "0";
  layer.append(oldMain);
  document.body.append(layer);
  const gone: Leaving = { layer, main: oldMain, o: new Spring(1), taken: false };
  leavingPages.set(opts.leaving, gone);
  leave(gone, opts.leaving);

  // 3. 量好挪过来的东西最后排在哪、锁住它们所在的块（这样文档已经是最后的高度），再滚到新位置。
  //    拿回来的页面滚到让它留在屏幕上原来的地方。
  const list = moving.map((m) => m.mover);
  measureTargets(list);
  if (back) window.scrollTo(0, newMain.getBoundingClientRect().top + scrollY - backTop);
  else window.scrollTo(0, opts.scroll());

  // 4. 换坐标系：所有正在动的东西（包括留在离开的那一页里还在飞的）都跟着滚动换算，屏幕上看到的位置不变。
  const dx = scrollX - oldX;
  const dy = scrollY - oldY;
  if (dx || dy) {
    for (const m of movers.values()) {
      m.x.shift(dx);
      m.y.shift(dy);
      m.lx += dx;
      m.ly += dy;
    }
  }
  measureTargets(list);
  const f = feel();
  const fr = f.move * boost();
  for (const { mover, resting } of moving) {
    // 从静止起步、又没有手速：出手（一起步最快）。正在动的保留此刻的速度。
    if (resting) {
      mover.x.launch(mover.lx, fr);
      mover.y.launch(mover.ly, fr);
      mover.s.launch(mover.ls, fr);
    }
  }
  paint(list);
  run(tick);

  // 5. 新页面的内容升上来；拿回来的页面从此刻的透明度接着变回来。挪过去的东西（和包着它的）不算。
  if (back) {
    appear(newMain, back.o);
  } else {
    for (const el of newMain.querySelectorAll<HTMLElement>("[data-enter]")) {
      if (moved.some((m) => el === m || el.contains(m))) continue;
      enter(el);
    }
  }
  return moved;
}

function leave(gone: Leaving, key: string): void {
  run((dt) => {
    if (gone.taken) return false;
    gone.o.step(0, ROUTE.leave * boost(), dt, { aim: 0 });
    gone.layer.style.opacity = String(Math.max(gone.o.x, 0));
    if (gone.o.x < 0.01) {
      gone.layer.remove();
      if (leavingPages.get(key) === gone) leavingPages.delete(key);
      return false;
    }
    return true;
  });
}

/** 拿回来的一页：透明度从此刻（连同速度）接着变回 1。 */
function appear(main: HTMLElement, o: Spring): void {
  run((dt) => {
    o.step(1, ROUTE.leave * boost(), dt, { aim: 0 });
    if (o.settled(1, 0.002)) {
      main.style.removeProperty("opacity");
      return false;
    }
    main.style.opacity = String(Math.min(Math.max(o.x, 0), 1));
    return true;
  });
}

/** 升上来：淡入，同时从下面升上来。行内的东西（不能 translate，也不该变成行内块挡住 Ctrl F）只淡入。 */
function enter(el: HTMLElement): void {
  const rise = getComputedStyle(el).display !== "inline";
  const o = new Spring(0);
  const y = new Spring(rise ? ROUTE.rise : 0);
  el.style.opacity = "0";
  if (rise) el.style.translate = `0 ${ROUTE.rise}px`;
  run((dt) => {
    const f = feel();
    o.step(1, f.calm, dt, { aim: f.aim });
    y.step(0, f.move * boost(), dt, { aim: f.aim });
    if (o.settled(1, 0.002) && y.settled(0, 0.05)) {
      el.style.removeProperty("opacity");
      el.style.removeProperty("translate");
      return false;
    }
    el.style.opacity = String(Math.min(Math.max(o.x, 0), 1));
    if (rise) el.style.translate = `0 ${y.x.toFixed(2)}px`;
    return true;
  });
}
