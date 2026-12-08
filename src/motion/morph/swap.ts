// 换页时的形变：两页里 data-morph 相同的元素是同一个东西，保留节点挪过去，一路变到新位置、新字号。
//
// 看着同时出发、同时到：一个整体（data-whole，年份和月日）的各部分，路长不一样。同一个手感下，路长的一起步
// 位移就大、先看得出在动；路短的先只剩下几像素、先看着到了。所以路短的那部分调两个旋钮：瞄准点跟得快一点，
// 起步干脆；频率低一点，收尾慢。让各部分「动了超过 1 像素」和「剩下不到 1 像素」的那两刻都相同。
// 这两刻按真的弹簧（连瞄准点的低通一起）一步步算，不用闭式解。半路被打断以后，按各部分此刻的状态往下推，
// 按平常手感最晚停住的那部分不变，别的放慢去等它（最多慢到 ROUTE.slack 倍，太软会刹不住、往外飘）。
// 接手和对时的算法在 whole.ts（只动弹簧、不碰页面），文章里的日期舞台用的是同一份。
//
// 两头都看得见才飞：换页那一刻它在旧页上、落定时它在新页上，都要有一半以上露在顶栏下面、屏幕里面（feel.ts 的
// ROUTE.seen）。读到一半回列表时标题早滚出屏幕了，用户没看见它，它就不是「已经显示着的」，从屏幕外飞进来是凭空冒出来的；
// 浏览器前进回到读到一半的文章是同一件事倒过来，终点看不见也不飞（来去同路）。不飞的当没配上对：旧的随旧页面淡掉，
// 新的随新页面升上来。正在飞的接着飞。一个整体（日期）两头都按每一部分算：起点看不见的那部分在看得见的同伴旁边
// 淡出来、跟着走；终点看不见的那部分倒过来，留在离开的那一页上跟着同伴走、随那一页淡掉。
//
// 段和弹簧、标题换行的走法、手感、慢半拍、半路被接手、排版变了怎么接着走，在 engine.ts 开头。

import { boost, flyAim, flyFreq, ROUTE, SIDE } from "../feel.ts";
import { headOf } from "../head.ts";
import { run } from "../loop.ts";
import { shiftOf, slideTo } from "../slide.ts";
import { Spring, SUB } from "../spring.ts";
import { matchPart, paceTo, settleTime, slowTo, stopOf } from "../whole.ts";
import {
  capture,
  companions,
  flying,
  keep,
  measureTargets,
  movers,
  paint,
  partsOf,
  release,
  replan,
  takeOver,
  tick,
  type Mover,
} from "./engine.ts";
import { appear, enter, leave, leavingPages, showing, type Leaving } from "./fade.ts";
import { roll } from "./unroll.ts";
import { viaIn, type Via } from "./via.ts";

/** 借给下一次换页的来源（lendSource）借出去多久（毫秒）还没换页就作废。 */
const LEND_TTL = 10_000;

export interface SwapOptions {
  /** 正在离开的这一页、要去的那一页（pageKey）。 */
  leaving: string;
  coming: string;
  /** 离开的这一页是从哪一处走的（这一下点的，或者前进时这一页那一条历史记着的）：同一个东西有好几处时，先挑它。 */
  leftBy?: Via;
  /** 后退回去的那一页当初是从哪一处离开的（它那一条历史记着的）：同一个东西有好几处时，先落回它。 */
  cameBy?: Via;
  /** 新页面该滚到哪（换好内容的同一帧里滚过去）。拿回来的页面不用它：放回它原来在屏幕上的位置。 */
  scroll: () => number;
  /**
   * 要去的那一页在顶栏上在这一页的哪边：1 右边，-1 左边，0 同一个栏目。换栏目时两页没有共同的东西，
   * 整页按这个方向横着挪（src/motion/slide.ts）；有东西变过去的，方向由那些东西说，不再整页挪。
   */
  side?: number;
}

/**
 * 新页面放进文档之前，把它摆成这一程该有的样子（比如列表上哪几组开着，src/site/groups.ts）。配对、量位置都在这之后，
 * 所以要飞回去的那一行已经露出来了。拿回来的页面（离开不到一眨眼又回去）不用摆：它就是刚才的样子。
 * `leaving` 是正在离开的那一页（pageKey），`old` 是它的内容。
 */
export type Arrive = (main: HTMLElement, from: { leaving: string; old: HTMLElement }) => void;

/**
 * 借给下一次换页的来源：页面内容（main）以外、用户刚点的那个东西身上的 data-morph（顶栏那条线上长出来的篇名）。
 * 换页只在两页的内容之间配对，顶栏不换、不在里面；点下去的那一刻借出来，下一次换页把它当旧页面上的一个候选，
 * 而且排在最前面（用户点的那个东西飞过去）。只给下一次用；借了 LEND_TTL 还没换页（比如开在了新标签页）就作废。
 */
let lent: { els: HTMLElement[]; at: number } | null = null;
export function lendSource(els: HTMLElement[]): void {
  lent = { els, at: performance.now() };
}
const arrivals: Arrive[] = [];
export function onArrive(fn: Arrive): void {
  arrivals.push(fn);
}

/** 配上对的一对：旧页面上的 el 挪进了新页面 slot 的位置，原处留着替身 ghost。拆开时照这里放回去。 */
interface Pair {
  /** data-morph。 */
  id: string;
  el: HTMLElement;
  slot: HTMLElement;
  ghost: HTMLElement;
  /** el 在旧页面上的属性（style 以外）。 */
  attrs: [string, string][];
  /** 它的每一段在 movers 里的键、弹簧。 */
  keys: string[];
  movers: Mover[];
  /** 换页时停着（不是正在飞）。 */
  resting: boolean;
  whole: string | undefined;
}

/** 看得见的那一条（屏幕坐标）：顶栏底下（html 的 scroll-padding-top，跳锚点也让开它）到屏幕底。 */
function band(): [number, number] {
  return [headOf(), document.documentElement.clientHeight];
}

/**
 * 竖着占 `top` 到 `bottom` 的东西，有没有至少 `share` 成露在 `from` 到 `to` 之间（看得见的那一条）。
 * 没有高度的算看不见。纯函数，测试用。
 */
export function inView(top: number, bottom: number, from: number, to: number, share: number): boolean {
  const h = bottom - top;
  if (!(h > 0)) return false;
  return Math.min(bottom, to) - Math.max(top, from) >= h * share - 1e-6;
}

/**
 * 按整体分组：同一个整体（data-whole）、在旧页面或新页面上排在同一处（同一个父元素，比如文章页的一串日期）的几对
 * 是一组，别的各自一组。
 */
function groupsOf(pairs: Pair[]): Pair[][] {
  const groups: Pair[][] = [];
  for (const p of pairs) {
    const near = (q: Pair) =>
      p.whole !== undefined &&
      q.whole === p.whole &&
      (q.ghost.parentElement === p.ghost.parentElement || q.el.parentElement === p.el.parentElement);
    const hit = groups.filter((g) => g.some(near));
    const merged = [p, ...hit.flat()];
    for (const g of hit) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups;
}

/**
 * 拆开一对：它的弹簧拿掉（锁住的块没别人在用就解锁），新页面放回它自己的那一个，el 带着原来的属性回到旧页面的替身那里。
 * 两边排出来的大小一样，两页都不重排。新页面的那一个如果是拿回来的页面里的替身，让它重新看得见。
 */
function unpair(p: Pair): void {
  for (const k of p.keys) {
    const m = movers.get(k);
    if (!m) continue;
    movers.delete(k);
    release(m);
  }
  p.el.replaceWith(p.slot);
  for (const a of [...p.el.attributes]) if (a.name !== "style") p.el.removeAttribute(a.name);
  for (const [name, value] of p.attrs) p.el.setAttribute(name, value);
  p.ghost.replaceWith(p.el);
  if (p.slot.dataset.ghost !== undefined) reveal(p.slot);
}

/**
 * 一对换一处落脚（新页面上同一个东西的另一处）：原来那一处放回去，el 的属性换成新这一处的，挪进去。
 * 慢不慢半拍、属于哪个整体也照新这一处。
 */
function moveSlot(p: Pair, to: HTMLElement): void {
  p.el.replaceWith(p.slot);
  for (const a of [...p.el.attributes]) if (a.name !== "style") p.el.removeAttribute(a.name);
  for (const a of [...to.attributes]) {
    if (a.name !== "style" && a.name !== "aria-hidden" && a.name !== "data-ghost") p.el.setAttribute(a.name, a.value);
  }
  to.replaceWith(p.el);
  p.slot = to;
  p.whole = to.dataset.whole;
  for (const m of p.movers) {
    m.lag = to.dataset.lag !== undefined;
    m.whole = p.whole;
  }
}

/**
 * 旧页面上的 el 和新页面上的 slot 是不是同一串里的同一部分：slot 身边同一个整体的同伴（同一个父元素里，比如同一行的
 * 月日），在 el 身边也有（按 data-morph 认；已经配走的留着替身，替身也带着 data-morph）。
 */
function besideMate(el: HTMLElement, slot: HTMLElement): boolean {
  const w = slot.dataset.whole;
  for (const s of slot.parentElement?.querySelectorAll<HTMLElement>(":scope > [data-morph]") ?? []) {
    if (s === slot || s.dataset.whole !== w) continue;
    const m = s.dataset.morph ?? "";
    if (el.parentElement?.querySelector(`:scope > [data-morph="${CSS.escape(m)}"]`)) return true;
  }
  return false;
}

/**
 * 跟着同伴走的那部分（一个整体里没配上对的，比如按文件夹的列表上每一行的「2026 年」）在弹簧表里的名字。
 * 同名的可能有好几处（同一年的每一行都叫 year:2026），只按自己的名字记会互相顶掉：被顶掉的那几个画在起点、
 * 再也没人推，年份一直错在半路。按同伴（同一行的月日，名字是唯一的）记，一行一个。
 */
function besideKey(id: string, i: number, mate: Mover): string {
  return `${id}\u0000${i}\u0000${mate.el.dataset.morph ?? ""}`;
}

/** 换页时临时打上的属性：记「原来的属性」时不算，拆开放回去时不带回去。 */
const TRANSIENT = new Set(["style", "data-tinting", "data-arriving", "data-flying"]);

/** 正在从换页那一刻的样子渐变过去的：这一程的记号。又换了一程，旧的那一程的过渡结束时不去拿掉新这一程的 data-tinting。 */
const tinting = new WeakMap<HTMLElement, object>();

/**
 * 交给新页面的样式以后，颜色、箭头的过渡只在这一程里有（data-tinting）：平时挂着过渡，系统切深浅色时组名会比同一行的
 * 「几篇」慢半拍变色，那一下不是读者在这一行上做了什么。这一程的过渡都走完（或被换掉）就拿掉；没有要渐变的就当场拿掉。
 */
function tint(el: HTMLElement): void {
  const token = {};
  tinting.set(el, token);
  el.dataset.tinting = "";
  const done = () => {
    if (tinting.get(el) !== token) return;
    tinting.delete(el);
    delete el.dataset.tinting;
  };
  const runs = el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition);
  if (!runs.length) return done();
  void Promise.allSettled(runs.map((a) => a.finished)).then(done);
}

/** 在收着的 <details> 里（不是它的标题那一行）：排出来看不见。 */
function folded(el: HTMLElement): boolean {
  for (let d = el.parentElement?.closest("details"); d; d = d.parentElement?.closest("details")) {
    if (!d.open && !d.querySelector(":scope > summary")?.contains(el)) return true;
  }
  return false;
}

/** 替身重新当真身：看得见、读屏读得到，拿掉它从真身那里抄来的挪动、锁住的样式。 */
function reveal(g: HTMLElement): void {
  g.style.removeProperty("visibility");
  g.removeAttribute("aria-hidden");
  delete g.dataset.ghost;
  for (const part of [g, ...partsOf(g)]) {
    for (const p of ["position", "font-size", "left", "top", "width", "height", "box-sizing"]) part.style.removeProperty(p);
  }
}

/** 这一程要飞的一段：它的弹簧，和换页那一刻它是不是停着。 */
type Flight = { mover: Mover; resting: boolean };

/** 留在离开的那一页上、贴着同伴走的一段（终点看不见被拆开的，或者旧页面上没配上对的）。 */
type Leaver = { part: HTMLElement; key: string; mate: Mover; whole: string | undefined };

/** 这一程换页的账：morphSwap 的各步之间传的就是它。 */
interface Trip {
  oldMain: HTMLElement;
  newMain: HTMLElement;
  /** 要去的那一页还在淡出、被拿回来的：它那一层。新造的页面没有。 */
  back: Leaving | undefined;
  /** 此刻看得见：露在顶栏下面、屏幕里面，不在收着的 <details> 里。 */
  seen: (el: HTMLElement) => boolean;
  pairs: Pair[];
  /** 挪进新页面的那些元素。 */
  moved: HTMLElement[];
  /** 这一程要飞的每一段。 */
  moving: Flight[];
  /** 这一程要量目标、要画的弹簧。 */
  list: Mover[];
  /** 新页面里没配上对的：到最后升上来。 */
  lone: HTMLElement[];
  /** 挪进新页面的那些：第一帧照此刻的颜色、箭头的样子画，下一帧交给新页面的样式。 */
  arriving: { el: HTMLElement; parts: HTMLElement[] }[];
  /** 新页面上同一个东西的另外几处：第一处不在画面上时换过去。 */
  spare: Map<string, HTMLElement[]>;
  /** 旧页面上一个整体里没配上对、看得见的那部分。 */
  unmatched: HTMLElement[];
}

/** 要去的那一页：还在淡出就拿回来（连同它此刻在屏幕上的位置），不然造一个、摆成这一程该有的样子。 */
function incoming(oldMain: HTMLElement, make: () => HTMLElement, opts: SwapOptions): { newMain: HTMLElement; back: Leaving | undefined; backTop: number } {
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
    for (const fn of arrivals) fn(newMain, { leaving: opts.leaving, old: oldMain });
  }
  return { newMain, back, backTop };
}

/** 配对：两页里同一个东西，旧的那个节点挪进新页面占位的地方，原处留替身。 */
function pairUp(oldMain: HTMLElement, newMain: HTMLElement, opts: SwapOptions): Pick<Trip, "seen" | "pairs" | "moved" | "moving" | "lone" | "arriving" | "spare" | "unmatched"> {
  // 1. 记下同一个东西此刻的样子（每一段），节点挪进新页面占位的地方，原处留一个看不见的替身。
  //    停着的东西此刻不在画面上（读到一半回列表，标题早滚出屏幕了）就不飞，当没配上对：旧的随旧页面淡掉，新的随新页面
  //    升上来。用户没看见它，它就不是「已经显示着的」；从屏幕外飞进来，看到的是凭空冒出来的东西。正在飞的接着飞（正看着它）。
  //    同一个东西在一页上可能出现在两处（文章页上一组的目录里有下一篇，文末的「下一篇」也是它）：一程只飞一个。
  //    旧页面上挑正在飞的那一处（正看着它），不然挑用户从那儿走的那一处（leftBy：点的就是它，它变成大标题，因果看得见），
  //    它看不见再挑别的看得见的。新页面上先给当初从那儿离开的那一处（cameBy：后退回来落回原处，来去同路），再给收着的
  //    <details> 外面的那一处（收着的看不见），排好以后它不在画面上、另一处在，就换到那一处（4½）。没轮上的那几处当没配上对。
  const leftAt = viaIn(oldMain, opts.leftBy);
  const olds = new Map<string, HTMLElement[]>();
  for (const el of oldMain.querySelectorAll<HTMLElement>("[data-morph]:not([data-ghost])")) {
    const id = el.dataset.morph ?? "";
    const list = olds.get(id);
    if (list) list.push(el);
    else olds.set(id, [el]);
  }
  for (const list of olds.values()) list.sort((a, b) => Number(!!leftAt?.contains(b)) - Number(!!leftAt?.contains(a)));
  if (lent && performance.now() - lent.at < LEND_TTL) {
    for (const el of lent.els) {
      if (!el.isConnected || oldMain.contains(el)) continue;
      const id = el.dataset.morph ?? "";
      olds.set(id, [el, ...(olds.get(id) ?? [])]);
    }
  }
  lent = null;
  const [from, to] = band();
  // 收着的 <details> 里的不画出来，量出来的位置却照样在那儿（文章页上收着的组目录，量到它的一行在屏幕上）：不算看得见。
  // 只看位置的话，点文末的「下一篇」，飞上去的是收着的目录里那一行，大标题从顶上凭空冒出来。
  const seen = (el: HTMLElement) => {
    if (folded(el)) return false;
    const r = el.getBoundingClientRect();
    return inView(r.top, r.bottom, from, to, ROUTE.seen);
  };
  let moved: HTMLElement[] = [];
  let moving: { mover: Mover; resting: boolean }[] = [];
  // 新页面里没配上对的（旧页面没有这个东西，比如去同一年的另一篇，年份配上了，标题和月日是新的）：到第 5 步升上来。
  const lone: HTMLElement[] = [];
  const pairs: Pair[] = [];
  // 挪进新页面的那些：第一帧照此刻的颜色、箭头的样子画（data-arriving 加上 --arrive-o、--arrive-r），下一帧交给新页面的样式（见下面）。
  const arriving: { el: HTMLElement; parts: HTMLElement[] }[] = [];
  // 新页面上同一个东西的另外几处（见上面）：4½ 里第一处不在画面上时换过去。
  const spare = new Map<string, HTMLElement[]>();
  const cameAt = viaIn(newMain, opts.cameBy);
  const slots = [...newMain.querySelectorAll<HTMLElement>("[data-morph]")].sort(
    (a, b) => Number(!!cameAt?.contains(b)) - Number(!!cameAt?.contains(a)),
  );
  const hidden = new Set(slots.filter(folded));
  // 一个整体里的一部分（data-whole，比如一串日期里的年份）在一页上可能有好几处同名的（按文件夹的列表上，同一年的
  // 每一行都写着「2026 年」）：只认和同伴排在一处的那一个，也就是旧的那个所在的那一串里，有新这一个身边的同伴
  // （同一行里的月日）；认不出就不配对（年份标题和一行里的年份不是一回事，两个方向都不配）。只有一处对一处时不要求
  // （年份标题飞去文章页的日期）。
  const slotCount = new Map<string, number>();
  for (const s of slots) slotCount.set(s.dataset.morph ?? "", (slotCount.get(s.dataset.morph ?? "") ?? 0) + 1);
  for (const slot of [...slots.filter((s) => !hidden.has(s)), ...hidden]) {
    const id = slot.dataset.morph ?? "";
    if (pairs.some((p) => p.id === id)) {
      // 一个整体的一部分、一页上有好几处同名的（同一年每一行的「2026 年」）：别的行不是它的落脚处，不进备用的，
      // 不然 4½ 里会把年份换到另一行去、月日却回自己那一行。
      if (slot.dataset.whole === undefined) spare.set(id, [...(spare.get(id) ?? []), slot]);
      lone.push(slot);
      continue;
    }
    const keyOf = (i: number) => `${id}\u0000${i}`;
    // 正在飞：按节点认，不按名字（跟着同伴出现的那部分是按同伴记的，见 besideKey）。
    const flyingOf = (el: HTMLElement) => partsOf(el).some((part) => [...movers.values()].some((m) => m.el === part));
    let cands = olds.get(id) ?? [];
    if (slot.dataset.whole !== undefined && (cands.length > 1 || (slotCount.get(id) ?? 0) > 1)) {
      cands = cands.filter((el) => besideMate(el, slot));
    }
    const el = cands.find(flyingOf) ?? cands.find(seen);
    if (!el) {
      lone.push(slot);
      continue;
    }
    const parts = partsOf(el);
    const keys = parts.map((_, i) => keyOf(i));
    const flying = flyingOf(el);
    // 谁慢半拍由要去的那一页定：打开文章时标题后到，回列表时年份和月日后到（倒过来放，最后到的最先走）。
    const lag = slot.dataset.lag !== undefined;
    const whole = slot.dataset.whole;
    const got = parts.map((part, i) => {
      const g = capture(part, keys[i]);
      // 配上了对、作为同一个东西挪进新页面：从这一刻起它就是那一页上的它，不再是跟着同伴出现的那部分。
      companions.delete(g.mover);
      g.mover.lag = lag;
      g.mover.whole = whole;
      return g;
    });
    moving.push(...got);
    // 颜色、样子是状态，归 CSS 管：换成新页面的样式那一刻，先照此刻的样子画一帧，再交给新页面的样式，由它的过渡接着变
    // （组那一行飞到文章页上的组名：这一组在两页上开没开不一样，后面的箭头从此刻的朝向转过去）。节点挪了父亲，浏览器不算它
    // 「变了」，不先这样画一帧，过渡不会起来。此刻的样子要趁它还在旧页面上量（拿下来以后量不到）；capture 刚量过，不多排一次版。
    // 量的是此刻画出来的值，不是哪一页声明的值：正在淡、正在转的箭头半路掉头，从这一刻的透明度、朝向接着变。
    // 箭头是伪元素，写不了行内样式：透明度、朝向记成变量（--arrive-o、--arrive-r），新页面在 [data-arriving] 里按它画这一帧。
    const tints = parts.map((part) => getComputedStyle(part).color);
    const after = getComputedStyle(el, "::after");
    const bare = after.content === "none" || after.content === "normal" || after.content === "";
    const look = { o: bare ? "0" : after.opacity, r: bare || after.rotate === "none" ? "0deg" : after.rotate };
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.style.visibility = "hidden";
    ghost.setAttribute("aria-hidden", "true");
    ghost.dataset.ghost = "";
    el.replaceWith(ghost);
    // 样式归属（class、Astro 的作用域属性）照新页面的来。原来的先记下，第 4 步拆开时放回去。
    // 这一程临时打上的记号（正在渐变、出发那一帧、飞的路上）不算它原来的属性：拆开放回去时带回去，就没人再拿掉了
    // （data-tinting 留着，组名平时也挂着颜色过渡，切深浅色时慢半拍）。
    const attrs = [...el.attributes]
      .filter((a) => !TRANSIENT.has(a.name))
      .map((a): [string, string] => [a.name, a.value]);
    for (const [name] of attrs) el.removeAttribute(name);
    for (const a of [...slot.attributes]) {
      if (a.name !== "style" && a.name !== "aria-hidden" && a.name !== "data-ghost") el.setAttribute(a.name, a.value);
    }
    slot.replaceWith(el);
    el.dataset.arriving = "";
    el.style.setProperty("--arrive-o", look.o);
    el.style.setProperty("--arrive-r", look.r);
    parts.forEach((part, i) => (part.style.color = tints[i]));
    arriving.push({ el, parts });
    moved.push(el);
    pairs.push({ id, el, slot, ghost, attrs, keys, movers: got.map((g) => g.mover), resting: !flying, whole });
  }
  // 旧页面上一个整体里没配上对、看得见的那部分（组的目录里从 2026 年的一篇换到 2025 年的一篇：旧的「2026 年」在新页面
  // 上没有对应的，月日却飞进目录里那一行）：4½ 里找到同伴后贴着同伴走、随旧页面淡掉，一串日期不拆成两半。
  // 和新页面多出来的那部分在同伴旁边淡出来（下面的 fresh）是同一件事倒过来。配上对的已经换成替身，剩下的就是没配上的。
  const unmatched = [...oldMain.querySelectorAll<HTMLElement>("[data-morph][data-whole]:not([data-ghost])")].filter(seen);
  // 拿回来的页面里没被换掉的替身（它的真身不在这一页）：让它重新看得见，不能有标题一直隐着。
  for (const g of newMain.querySelectorAll<HTMLElement>("[data-ghost]")) reveal(g);
  return { seen, pairs, moved, moving, lone, arriving, spare, unmatched };
}

/** 旧页面留在屏幕上原来的地方淡掉。`side`：换栏目时它往哪边让开（0 不让）。 */
function leaveOld(oldMain: HTMLElement, newMain: HTMLElement, back: Leaving | undefined, opts: SwapOptions, side: number): void {
  // 2. 旧页面整块留在屏幕上原来的地方，原地淡掉。换栏目时它同时往要去的反方向让开。
  //    量到的位置带着它此刻横着挪的那一点（还在挪进来的一页又要离开）：放的时候扣掉，挪的那一点照旧由它的弹簧画。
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
  oldMain.style.left = `${rect.left - shiftOf(oldMain)}px`;
  oldMain.style.top = `${rect.top}px`;
  oldMain.style.width = `${rect.width}px`;
  oldMain.style.margin = "0";
  layer.append(oldMain);
  document.body.append(layer);
  // 它自己的透明度还在变（刚进来、刚拿回来）：交给离开的那一层从此刻接着变，连同速度，不会两处一起管、先亮一下再暗。
  const own = showing.get(oldMain);
  showing.delete(oldMain);
  oldMain.style.removeProperty("opacity");
  const o = new Spring(own ? own.x : 1);
  if (own) o.v = own.v;
  layer.style.opacity = String(Math.max(o.x, 0));
  const gone: Leaving = { layer, main: oldMain, o, taken: false };
  leavingPages.set(opts.leaving, gone);
  leave(gone, opts.leaving);
  if (side) slideTo(oldMain, -side * SIDE);
}

/** 换坐标系：页面滚了 dx、dy，所有正在动的东西跟着换算，屏幕上看到的位置不变。 */
function rebase(dx: number, dy: number): void {
  if (dx || dy) {
    for (const m of movers.values()) {
      m.x.shift(dx);
      m.y.shift(dy);
      m.lx += dx;
      m.ly += dy;
    }
  }
}

/** 终点也要看得见：落定时不在画面上的换一处落脚，没有别处就拆开。返回拆开的那几对，和留在旧页面上贴着同伴走的那几段。 */
function checkEnds(t: Trip): { undone: Set<Pair>; leavers: Leaver[] } {
  const { pairs, seen, spare, lone, unmatched } = t;
  let { moving, moved, list } = t;
  // 4½. 终点也要看得见：落定时不在画面上的（浏览器前进，回到读到一半的文章，标题的家在屏幕上面），也不飞，
  //     和读到一半回列表是同一件事倒过来（来去同路）。拆开这一对：节点放回旧页面原处，新页面放回它自己的那一个，
  //     和第 1 步没配上对一样。一个整体（日期）和起点一样按每一部分算：只有一部分看不见（列表里年份标题滚出了屏幕，
  //     那一行还看得见），只拆这部分，它留在离开的那一页上跟着看得见的同伴走、随那一页淡掉（下面的 leavers）。
  //     去程是它在同伴旁边淡出来、跟着走，回程倒过来。正在飞的不拆。
  const undone = new Set<Pair>();
  const leavers: { part: HTMLElement; key: string; mate: Mover; whole: string | undefined }[] = [];
  for (const group of groupsOf(pairs)) {
    if (group.some((p) => !p.resting)) continue;
    // 新页面上同一个东西还有一处在画面上（后退回到读到底的那一篇：目录里的那一行在屏幕上面，文末的「下一篇」看得见）：
    // 换到那一处，不拆。
    for (const p of group) {
      if (seen(p.el)) continue;
      const alt = spare.get(p.id)?.find(seen);
      if (!alt) continue;
      const at = lone.indexOf(alt);
      if (at >= 0) lone.splice(at, 1, p.slot);
      else lone.push(p.slot);
      spare.set(p.id, [...(spare.get(p.id) ?? []).filter((s) => s !== alt), p.slot]);
      moveSlot(p, alt);
      measureTargets(p.movers);
    }
    const out = group.filter((p) => !seen(p.el));
    const stay = group.filter((p) => !out.includes(p));
    for (const p of out) {
      // 同伴：同一串里留下来飞的、在旧页面上和它排在一处的那一个（文章页上同一个 <time> 里的月日）。
      const home = p.ghost.parentElement;
      const mate = stay.find((q) => q.ghost.parentElement === home)?.movers[0];
      unpair(p);
      undone.add(p);
      lone.push(p.slot);
      if (mate) partsOf(p.el).forEach((part, i) => leavers.push({ part, key: p.keys[i], mate, whole: p.whole }));
    }
  }
  for (const el of unmatched) {
    const whole = el.dataset.whole;
    const mate = pairs.find((p) => !undone.has(p) && p.whole === whole && p.ghost.parentElement === el.parentElement);
    if (!mate) continue;
    const id = el.dataset.morph ?? "";
    partsOf(el).forEach((part, i) => leavers.push({ part, key: besideKey(id, i, mate.movers[0]), mate: mate.movers[0], whole }));
  }
  if (undone.size) {
    const gone = new Set([...undone].flatMap((p) => p.movers));
    moving = moving.filter((g) => !gone.has(g.mover));
    moved = moved.filter((el) => ![...undone].some((p) => p.el === el));
    list = moving.map((m) => m.mover);
  }
  Object.assign(t, { moving, moved, list });
  return { undone, leavers };
}

/** 上一程跟着同伴出现的那部分：同伴被这一程接走了，它跟着同伴走。 */
function followMates(t: Trip): void {
  const { oldMain, newMain, back, moving, list } = t;
  // 上一程跟着同伴一起出现的那部分（见下面），还在要离开的那一页上，同伴却被这一程接走了（飞到一半后退，或者又点了
  // 同一年的另一篇）：跟着同伴一起掉头，去同伴新目标旁边它该在的地方，一边随那一页淡掉（和它出现时的叠化对称）。
  // 不然同伴掉头了，它还自己朝原来的方向飞，一串日期在半空分成两半。
  for (const [m, c] of companions) {
    if (!m.el.isConnected || ![...movers.values()].includes(m)) {
      companions.delete(m);
      continue;
    }
    // 慢不慢半拍跟着同伴这一程的（回列表、回目录那一行时月日慢半拍，再前进回去又不慢）：不然同一个手感、不同的
    // 瞄准点，两个一边飞一边拉开。下面两条路都要。
    if (moving.some((g) => g.mover === c.mate)) m.lag = c.mate.lag;
    // 它所在的那一页被拿回来了（离开不到一眨眼又回去），同伴也回来了：它是这一页上的它，回自己排着的地方。
    if (back && newMain.contains(m.el) && moving.some((g) => g.mover === c.mate)) {
      companions.delete(m);
      measureTargets([m]);
      moving.push({ mover: m, resting: false });
      list.push(m);
      continue;
    }
    // 在要离开的这一页上，或者还留在更早离开的那一层上（拆开的那部分，见下面的 leavers）：都跟着同伴的新目标走。
    const leaving = oldMain.contains(m.el) || !!m.el.closest(".route-leaving");
    if (!leaving || !moving.some((g) => g.mover === c.mate)) continue;
    m.lx = c.mate.lx + c.rx;
    m.ly = c.mate.ly + c.ry;
    moving.push({ mover: m, resting: false });
  }
}

/** 这一程拆开的那部分：留在离开的那一页上，贴着同伴走。 */
function leaveBeside(t: Trip, leavers: Leaver[]): void {
  const { moving, list } = t;
  // 这一程拆开的那部分（4½）：留在离开的那一页上，按此刻和同伴的相对位置贴着同伴走，随那一页淡掉。
  // 之后被打断（同伴又被接走）就走上面那段，跟着同伴一起掉头。
  for (const { part, key, mate, whole } of leavers) {
    // 上面已经跟着同伴掉头的（上一程在同伴旁边淡出来、飞到一半又后退）：交给上面那段，不再当一个停着的重算一遍。
    if (moving.some((g) => g.mover.el === part)) continue;
    const { mover: m } = capture(part, key);
    m.lag = mate.lag;
    m.whole = whole;
    const rx = m.x.x - mate.x.x;
    const ry = m.y.x - mate.y.x;
    m.lx = mate.lx + rx;
    m.ly = mate.ly + ry;
    m.ls = m.s.x;
    companions.set(m, { mate, rx, ry });
    moving.push({ mover: m, resting: true });
    list.push(m);
  }
}

/** 一个整体里这一页新有的那部分：在同伴旁边出现、和同伴一起到。拿回来的页面不这样。 */
function arriveBeside(t: Trip): void {
  const { back, lone, moving, list } = t;
  // 一个整体里没配上对、这一页新有的那部分（去同一年的另一篇：年份配上了、飞过去，月日是新的）：也当一个飞的东西，
  // 起点按同伴此刻离它目标的位移倒推（在同伴旁边它该在的地方），连同速度，和同伴一个整体一起到，一边淡入（第 5 步）。
  // 这样一串日期不会一半飞过来、一半原地出现；之后被打断、掉头、拿回来，都和别的飞的东西一样处理。
  // 拿回来的页面不这样：那一页上的它一直在原处看得见，不能挪开。
  // 「同一串」看是不是和同伴在同一个父元素里（文章页上年份和月日都在一个 <time> 里）：data-whole 是「日期」这一类的
  // 名字，列表上每一行的月日、每个年份标题都标着它，回列表时不能把它们全当成这一串新有的那部分飞进来。
  if (!back) {
    const fresh: { mover: Mover; resting: boolean; mate: Mover }[] = [];
    for (const slot of lone) {
      const w = slot.dataset.whole;
      const mate = w ? moving.find((g) => g.mover.whole === w && g.mover.el.parentElement === slot.parentElement) : undefined;
      if (!mate) continue;
      partsOf(slot).forEach((part, i) => {
        const got = capture(part, besideKey(slot.dataset.morph ?? "", i, mate.mover));
        got.mover.lag = slot.dataset.lag !== undefined;
        got.mover.whole = w;
        fresh.push({ mover: got.mover, resting: mate.resting, mate: mate.mover });
      });
    }
    if (fresh.length) {
      measureTargets(fresh.map((g) => g.mover));
      for (const { mover: m, mate } of fresh) {
        // 和同伴是同一个运动状态：位置、速度、瞄准点连同前面几级都照抄同伴的，整体挪开两者目标之差。只抄位置和速度的话，
        // 它的瞄准点全堆在此刻的位置上，同伴被接手接着飞时它却像从此刻出发、一出现就急刹，一串日期在半空拉开。
        // 这一程的频率倍数、瞄准点倍数、慢不慢半拍也照抄：同一个瞄准点按不同的角频率读，加速度就不一样，
        // 开头几帧会和同伴拉开再合上。
        [m.pace, m.aimK, m.lag] = [mate.pace, mate.aimK, mate.lag];
        ([[m.x, mate.x, m.lx - mate.lx], [m.y, mate.y, m.ly - mate.ly]] as const).forEach(([sp, of, d]) => {
          sp.x = of.x + d;
          sp.v = of.v;
          sp.aim = of.aim + d;
          sp.pre = of.pre.map((q) => q + d);
        });
        m.s.hold(m.ls);
        companions.set(m, { mate, rx: m.lx - mate.lx, ry: m.ly - mate.ly });
      }
      moving.push(...fresh.map(({ mover, resting }) => ({ mover, resting })));
      list.push(...fresh.map((g) => g.mover));
    }
  }
}

/** 定每一段这一程怎么走：从静止起步还是半路接手；一个整体的各部分对齐动起来、停住的那两刻。 */
function timeWholes(moving: Flight[]): void {
  const fr = flyFreq();
  // 一个整体的各部分对齐「看着动起来」和「看着停住」的那两刻。整个整体都从静止起步时两刻都对齐（matchPart）；
  // 有部分半路被接手（掉头，或者年份正在回列表又点开了同一年的另一篇）：各部分按平常的手感从此刻往下推，
  // 最晚停住的那一刻当共同时刻，别的放慢去等它，谁都不加速；起步不用对齐，正在飞的已经在动了。
  const wholes = new Map<string, { mover: Mover; resting: boolean }[]>();
  for (const got of moving) {
    if (!got.mover.whole) continue;
    const ms = wholes.get(got.mover.whole) ?? [];
    ms.push(got);
    wholes.set(got.mover.whole, ms);
  }
  // 先定每一段这一程怎么接着走：从静止起步的先按平常的手感，半路被接手的在 takeOver 里接手，下面再按整体调。
  const now = performance.now();
  for (const { mover, resting } of moving) {
    // 从静止起步的不出手：弹簧从静止追目标，瞄准点低通，起步慢、中间快、快到了减速，像真的有质量的东西，
    // 看得清它从哪来、到哪去（按下那一帧的「收到了」由按下的样子给，不靠这里抢第一帧）。正在动的保留此刻的速度。
    // 从静止起步的记下这一刻：它的第一帧只算这以后过去的时间（上一程还在飞、循环一直在跑时，上一帧到这一帧隔着换页那一大段活）。
    if (resting) [mover.pace, mover.aimK, mover.born] = [1, 1, now];
    takeOver(mover, resting, fr * mover.pace);
  }
  // 再按整体调。还剩多远：到目标的直线距离。
  const left = (m: Mover): number => Math.hypot(m.lx - m.x.x, m.ly - m.y.x);
  for (const ms of wholes.values()) {
    // 一个整体的各部分慢不慢半拍是一样的（同一页给的 data-lag），瞄准点按这一程的取。
    const aim = flyAim(ms[0].mover.lag);
    if (ms.some((g) => !g.resting)) {
      // 有部分半路被接手：各部分按平常的手感（频率、瞄准点都是平常的）从此刻往下推，最晚停住的那一刻当共同的停住
      // 时刻；别的放慢去等它（正在飞的最多慢到 slack 倍，从静止起步的只放慢）。谁都不加速。
      for (const { mover: m } of ms) [m.pace, m.aimK] = [1, 1];
      const own = ms.map(({ mover: m, resting }) => (resting ? settleTime(left(m), fr, aim, ROUTE.still) : stopOf(flying(m), fr, aim, ROUTE.still)));
      const stop = Math.max(...own);
      ms.forEach(({ mover: m, resting }, i) => {
        if (own[i] >= stop - SUB) return;
        m.pace = resting ? paceTo(left(m), stop, ROUTE.still, fr, aim, 1) : slowTo(flying(m), stop, fr, aim, ROUTE.still, ROUTE.slack);
      });
      continue;
    }
    const far = ms.map(({ mover: m }) => left(m));
    const most = Math.max(...far);
    ms.forEach(({ mover: m }, i) => {
      [m.pace, m.aimK] = matchPart(far[i], most, ROUTE.still, fr, aim, ROUTE.sharp / boost());
    });
  }
  // 频率倍数都定下来了：半路被接手、接着走的那几根按最后的倍数摆瞄准点，接手那一刻的加速度接得上。
  for (const { mover } of moving) keep(mover, fr * mover.pace);
}

/** 挪进新页面的东西：这一帧照原来的样子画过了，下一帧交给新页面的样式。 */
function handOverLook(arriving: Trip["arriving"]): void {
  // 照原来的样子画过这一帧了（paint 量位置时浏览器已经按它算过样式）：下一帧交给新页面的样式，有过渡的从这里渐变过去。
  if (arriving.length) {
    run(() => {
      for (const { el, parts } of arriving) {
        delete el.dataset.arriving;
        el.style.removeProperty("--arrive-o");
        el.style.removeProperty("--arrive-r");
        for (const part of parts) part.style.removeProperty("color");
        tint(el);
      }
      return false;
    });
  }
}

/** 新页面的内容出来：升上来、整页挪进来，或者（拿回来的页面）从此刻的透明度接着变回来。 */
function bringIn(t: Trip, side: number, titled: boolean): void {
  const { newMain, back, moved, lone } = t;
  // 5. 新页面的内容升上来；拿回来的页面从此刻的透明度接着变回来。挪过去的东西（和包着它的）不算。
  //    换栏目：整页一起从那一边挪进来、淡进来（方向只有一个，不再各自从下面升上来）；拿回来的从此刻接着回到原处。
  if (side && !back) {
    const fade = new Spring(0);
    fade.launch(1, ROUTE.leave * boost());
    newMain.style.opacity = "0";
    appear(newMain, fade);
    slideTo(newMain, 0, side * SIDE);
  } else if (back) {
    appear(newMain, back.o);
    slideTo(newMain, 0, shiftOf(newMain));
  } else {
    // 要出来的：标了 data-enter 的；没配上对的 data-morph（这一页新有的标题、日期），有没有别的东西变过去都一样；
    // 什么都没变过去时（比如从一篇点到另一年的一篇），没有标题可以跟着卷，要卷开的也升上来。不能有一部分原地冒出来。
    // 行内的东西不能升，换成包着它、又不包着变过去的东西的那一块（标题就是整个 h1 升上来，和正文一样）；
    // 找不到这样的一块（月日和飞过去的年份在同一行里）就只淡入。父子两层都选上的只动外面那层：不然里面那层透明度
    // 乘了两次，同一行里慢一截。自己平时就是透明的不动：一动反而闪出来一下。（窄屏上淡着的轴淡在 .rail-inner 上，
    // 升上来的是外面的 .rail，两层透明度相乘，动了也看不见。）
    const holds = (el: HTMLElement) => moved.some((m) => el === m || el.contains(m));
    const picked = new Set<HTMLElement>();
    const sel = titled ? "[data-enter]" : "[data-enter], [data-unroll]";
    for (const el of [...newMain.querySelectorAll<HTMLElement>(sel), ...lone]) {
      if (!el.isConnected || holds(el)) continue;
      let box = el;
      while (getComputedStyle(box).display === "inline" && box.parentElement && box.parentElement !== newMain && !holds(box.parentElement)) {
        box = box.parentElement;
      }
      picked.add(box);
    }
    for (const el of picked) {
      if ([...picked].some((p) => p !== el && p.contains(el))) continue;
      if (getComputedStyle(el).opacity === "0") continue;
      enter(el);
    }
  }
}

/**
 * 把 oldMain 换成新页面（`make` 造一个；要去的那一页如果还在淡出，就拿回它）。
 * 两页里 data-morph 相同的元素：旧的那个节点挪进新页面占位的地方（属性照新页面的来），从此刻的样子变过去；
 * 它原来的位置留一个看不见的替身，旧页面剩下的内容不会因为少了它而重排。两头有一头不在画面上的不挪（见文件开头）。
 * 旧页面原地淡掉；新页面里标了 data-enter 的东西升上来（拿回来的页面从此刻的透明度接着变回来）。
 * 换栏目（`side`）而且没有东西变过去：两页整页按顶栏的方向一起横着挪一小段，同时淡出、淡入。
 * 返回挪过去的那些元素。
 */
export function morphSwap(oldMain: HTMLElement, make: () => HTMLElement, opts: SwapOptions): HTMLElement[] {
  const oldX = scrollX;
  const oldY = scrollY;

  const { newMain, back, backTop } = incoming(oldMain, make, opts);
  const t: Trip = { oldMain, newMain, back, list: [], ...pairUp(oldMain, newMain, opts) };
  const side = t.moved.length ? 0 : Math.sign(opts.side ?? 0);
  leaveOld(oldMain, newMain, back, opts, side);

  // 3. 量好挪过来的东西最后排在哪、锁住它们所在的块（这样文档已经是最后的高度），再滚到新位置。
  //    拿回来的页面滚到让它留在屏幕上原来的地方。
  t.list = t.moving.map((m) => m.mover);
  measureTargets(t.list);
  if (back) window.scrollTo(0, newMain.getBoundingClientRect().top + scrollY - backTop);
  else window.scrollTo(0, opts.scroll());

  // 4. 换坐标系：所有正在动的东西（包括留在离开的那一页里还在飞的）都跟着滚动换算，屏幕上看到的位置不变。
  rebase(scrollX - oldX, scrollY - oldY);
  measureTargets(t.list);
  const { undone, leavers } = checkEnds(t);
  // 正文从标题底下卷开，只在标题变过去时（从列表那一行飞来、飞回去）：标题没变过去（去同一年的另一篇，只有年份配上了；
  // 标题不在画面上），卷开的原因不在屏幕上，正文就和标题一起升上来。
  const titled =
    t.moved.some((m) => newMain.contains(m) && m.closest("[data-unroll-from]")) || !!oldMain.querySelector("[data-unroll-from] [data-ghost]");
  followMates(t);
  leaveBeside(t, leavers);
  arriveBeside(t);
  timeWholes(t.moving);
  // 标题换行的走法（见 engine.ts 开头）：一个标题的各段一起规划。这一程拆开了的不管（它们已经放回去了）。
  for (const p of t.pairs) if (!undone.has(p) && p.movers.length > 1) replan(p.movers, p.resting);
  paint(t.list);
  run(tick);
  handOverLook(t.arriving);
  bringIn(t, side, titled);
  // 卷开：标题变过去（从那一行飞来、飞回）时，正文跟着标题从它底下卷开，回去时卷回去。
  // 去文章页：标题慢半拍，卷开也跟着慢半拍（同一个手感，进度和标题一样）；回列表：标题先走，正文跟着先卷回去。
  if (titled) {
    roll(oldMain, 0, false);
    roll(newMain, 1, true);
  }
  return t.moved;
}
