// 读到底了，底下的东西长高（评论框展开、回复框长出来、新的一条长出来）：页面的底一直贴着屏幕的底，长出来的那一截
// 把上面的东西往上挤，视角跟着抬高，展开的东西整个露在屏幕里，不往屏幕底下长（用户：「滚轮一直停在最下面，然后它展开，
// 并且会被往上挤。这样相当于我们把评论区的视角抬高了」）。没读到底就照浏览器的来：往下长，下面的东西被推下去。
// 变矮是同一条路倒着走：原来挤上去多少，就落回来多少；到了底的，上面的东西落下来，页面的底还贴着屏幕的底。
//
// 一程开始时定好这一程的高度变化有几成算到滚动上（k），中途不变：长高的东西的上沿、下沿，上面、下面的东西，速度都是
// 它长高的速度乘一个固定的数；它的速度连续，它们就都连续，不会走到一半一个突然停、另一个突然动。
// - 长高：到了底，k = 1。一直贴着底会把它的上沿挤到顶栏底下 RAISE.room 以内（它本来就靠近顶栏）：只挤到那儿，
//   k 按能挤多少折算，剩下的往下长，正在写的那一行不被挤出屏幕。没到底，k = 0。
// - 变矮：离底的距离不够它缩的（不跟着往上滚，浏览器就要在半路把页面夹回底上，上面的东西突然开始往下掉），k 就是差的
//   那几成：到了底是 1；原来挤上去一部分的，正好是那一部分，原路回去。离底够远就是 0。
// - 只管在页面里排着的东西：挂在浮层、小条里的（fixed、absolute）长高不撑长页面，不动滚动。
// - 上沿已经在顶栏底下（看不见）的不管：浏览器自己的滚动锚定会让看着的那一段不动。
// - 半路掉头（展开一半点到别处、收到一半又点回来）还是同一程：沿用一开始定的 k，来回几次都是同一个比例、原路走，
//   速度不突变。不按此刻重算：此刻离底多远已经被这一程自己挪过，第二次掉头会算成 0，上面的东西一帧里刹住。
// - 半路读者自己滚了（滚轮、手指、键盘、拖滚动条、点了跳到哪一句）：撒手，页面归读者，正在跟的这几程都不再动滚动。
//   平滑滚动头一帧可能还没挪，这里再 scrollTo 一下就把它吞了，所以要滚页面的那一下本身就撒手，不等位置变：
//   滚轮（滚的是页面，不是代码块这类自己能滚的东西）、键盘的翻页键（焦点不在能打字的地方）、按在页面的滚动条上。
//   脚本要滚页面（点轴跳到哪一节、点引文回到正文那一句、点顶栏回到顶上、同一页的锚点前进后退、换页）：先 release，
//   不然两边都把对方当成读者，点了像没点。变矮时浏览器自己把页面夹回新的底，那不算读者滚了。
//   长着的东西不在页面上了（换页了）：这一程完了，不再滚新的这一页。
// - 几个东西同时变（回复框收起、新的一条同时长出来）：各自那份加在一起。

import { RAISE } from "./feel.ts";

/** 想让页面滚到哪。不取整：页面实际滚到的地方按屏幕像素取整，取整的零头不累积。 */
let want = 0;
/** 上一次滚好以后页面实际在哪：再看到的不是这个，就是读者自己滚了。 */
let set = NaN;
/** 第几轮：读者一接手就换一轮，旧的那几程作废。 */
let round = 0;
/** 这一轮还在跟着的程数。 */
let live = 0;

/** 页面最多滚到哪。 */
const end = () => Math.max(document.documentElement.scrollHeight - document.documentElement.clientHeight, 0);

/** 撒手：这一轮正在跟的几程都不再动滚动（读者转了滚轮、别处要接着滚页面）。 */
export function release(): void {
  if (!live) return;
  round++;
  live = 0;
}

/** 这一下滚轮滚的是页面：往这个方向，手底下没有自己还能滚的东西（代码块、表格、宽的图、目录）。 */
function wheelsPage(e: WheelEvent): boolean {
  const dy = e.deltaY;
  if (!dy || e.ctrlKey) return false;
  for (let n = e.target instanceof Element ? e.target : null; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.overflowY !== "auto" && cs.overflowY !== "scroll") continue;
    if (n.scrollHeight - n.clientHeight < 1) continue;
    if ((dy < 0 ? n.scrollTop : n.scrollHeight - n.clientHeight - n.scrollTop) > 1) return false;
    // 滚到头了还接着转：不带着页面滚的（overscroll-behavior）也不是在滚页面。
    if (cs.overscrollBehaviorY !== "auto") return false;
  }
  return true;
}

/** 键盘上滚页面的键。 */
const KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);

/** 这一下按键滚的是页面：焦点不在能打字的地方；空格按在按钮、链接、折叠块标题上是按它，不是翻页。 */
function keysPage(e: KeyboardEvent): boolean {
  if (!KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target instanceof HTMLElement ? e.target : null;
  if (t && (t.isContentEditable || t.closest("input, textarea, select"))) return false;
  if (e.key === " " && t?.closest("button, a[href], summary")) return false;
  return true;
}

/** 读者要滚页面的那几下：挂一次就够，第一次有程要跟的时候挂。 */
let hooked = false;
function hook(): void {
  if (hooked) return;
  hooked = true;
  const on = { passive: true, capture: true };
  addEventListener("wheel", (e) => wheelsPage(e) && release(), on);
  addEventListener("keydown", (e) => keysPage(e) && release(), on);
  // 按在页面的滚动条上（点轨道、箭头也是平滑滚动）。
  addEventListener("pointerdown", (e) => e.target === document.documentElement && release(), on);
}

/** 读者自己滚了没有：页面不在上一次放的地方（浏览器夹回新的底不算），就是滚了，撒手。 */
function takenOver(): boolean {
  if (!live || Math.abs(scrollY - Math.min(set, end())) <= 1) return false;
  release();
  return true;
}

/**
 * 这一程的高度变化有几成算到滚动上（0 到 1）。`d`：这一程变多少（长高是正的）；`top`：它的上沿离顶栏底下多远；
 * `gap`：页面离底还有多远。纯函数，测试用。
 */
export function shareOf(d: number, top: number, gap: number, room: number): number {
  if (Math.abs(d) < 0.5 || top < 0) return 0;
  const k = d > 0 ? (gap > 1 ? 0 : (top - room) / d) : 1 - gap / -d;
  return Math.min(Math.max(k, 0), 1);
}

/** 在页面里排着（长高会撑长页面），不是挂在浮层、小条这种叠在上面的东西里。 */
function inFlow(el: HTMLElement): boolean {
  for (let e: HTMLElement | null = el; e && e !== document.body; e = e.parentElement) {
    const p = getComputedStyle(e).position;
    if (p === "fixed" || p === "absolute") return false;
  }
  return true;
}

/**
 * 一程长高或变矮：从静止起步时 new 一个，之后每帧把此刻的高报给 at，到了调 done。半路掉头时 following() 还是 true
 * 就接着用这一个（同一程），不然 done 掉、按此刻 new 一个。
 */
export class Raise {
  private k = 0;
  private h: number;
  private round = -1;
  private el: HTMLElement;

  /** `el` 这一程从 `from` 高变到 `to` 高。在页面变之前调。 */
  constructor(el: HTMLElement, from: number, to: number) {
    this.h = from;
    this.el = el;
    const d = to - from;
    if (Math.abs(d) < 0.5 || !inFlow(el)) return;
    const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    this.k = shareOf(d, el.getBoundingClientRect().top - head, end() - scrollY, RAISE.room);
    if (!this.k) return;
    takenOver();
    if (!live) {
      want = scrollY;
      set = scrollY;
    }
    live++;
    this.round = round;
    hook();
  }

  /** 还在跟着（这一程算到了滚动上，读者也没接手）：半路掉头时接着用它，不重新定。 */
  following(): boolean {
    return this.k > 0 && this.round === round && !takenOver();
  }

  /** 此刻高 `h`（已经写进页面了）：滚动跟上这一程的那一份。 */
  at(h: number): void {
    if (!this.k || this.round !== round) return;
    if (!this.el.isConnected) return this.done();
    if (takenOver()) return;
    want += this.k * (h - this.h);
    this.h = h;
    want = Math.min(Math.max(want, 0), end());
    window.scrollTo({ top: want, behavior: "instant" });
    set = scrollY;
  }

  /** 这一程完了。 */
  done(): void {
    if (this.k && this.round === round) live--;
    this.k = 0;
  }
}
