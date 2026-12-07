// 评论区里的东西长高（评论框展开、回复框长出来、在这里发出去的那一条长出来、框里打字多一行）：照原样往下长，长完以后
// 会超出屏幕的那一截，把视角往上抬那么多，展开的东西整个露在屏幕里；放得下就一动不动，你点的东西留在手底下。
// 用户先要的是「滚轮一直停在最下面，然后它展开，并且会被往上挤。这样相当于我们把评论区的视角抬高了」（读到底就贴着底往上挤）；
// 回复框上那样挤会把「回复」带上去，再点一下点到的是回复框、收不回来，用户选了「只挤放不下的」；看了并排对比以后，
// 文末的框也选了「只挤放不下的」：要选的是展开时让谁出屏幕——贴底是正文末尾出去、下面的评论不动；只挤放不下的是
// 下面的评论被推下去、你点的地方不动。和到没到底无关，也就没有「差 2 像素结果完全相反」。
//
// 一程开始时定好这一程的高度变化有几成算到滚动上（k），中途不变：长高的东西的上沿、下沿，上面、下面的东西，速度都是
// 它长高的速度乘一个固定的数；它的速度连续，它们就都连续，不会走到一半一个突然停、另一个突然动。
// - 长高：k = 长完以后超出界线（屏幕底往上 RAISE.room）的那一截 / 长高的量。最多挤到要看得见的那一块（默认是长高的东西
//   自己；回复框是「回复」那一行，看得见在回谁）碰到顶栏下 RAISE.room，剩下的往下长。
//   页面还没比屏幕高（滚不动）是 0：滚动的上限要等页面撑满屏幕才开始涨，按比例跟会先被夹住、半路换方向。
// - 变矮：只落回不得不落的：离底的距离不够它缩的（不跟着往上滚，浏览器就要在半路把页面夹回底上，上面的东西突然开始往下掉），
//   k 就是差的那几成。原来挤上去一截的，收起时正好原路落回；离底够远就是 0，你点的东西留在原处。
// - 半路掉头（展开一半点到别处、收到一半又点回来）还是同一程：沿用一开始定的 k，来回几次都是同一个比例、原路走，
//   速度不突变。不按此刻重算：此刻离底多远已经被这一程自己挪过，第二次掉头会算成 0，上面的东西一帧里刹住。
// - 只管在页面里排着的东西：挂在浮层、小条里的（fixed、absolute）长高不撑长页面，不动滚动。
//   要看得见的那一块已经在顶栏底下（看不见）的不管：浏览器自己的滚动锚定会让看着的那一段不动。在屏幕下面看不见的，
//   只有刚压在屏幕底下 RAISE.room 以内的才抬，越往下抬得越少、连续地减到 0（远在屏幕外的不平白挪走读者手底下的东西）。
//   长着的东西不在页面上了（换页了）：这一程完了，不再滚新的这一页。
// - 页面同一时刻只有一个主人。这里每帧 scrollTo 一下，会把刚开始、头一帧还没挪的平滑滚动吞掉（点了、按了像没反应），
//   所以别人要滚页面的那一下本身就让路，不等位置变：
//   - 读者：滚轮滚的是页面（手底下的代码块、浮层还能往这个方向滚的不算）、翻页键滚的是页面（焦点在能打字的地方、
//     空格按在按钮上、焦点所在的框还能往这个方向滚的不算；页面自己拦下来的也不算）、按在页面的滚动条上：撒手。
//     别的滚法（手指拖、拖滚动条）一动就挪了位置：页面不在上一次放的地方，也撒手。浏览器把页面夹回新的底不算。
//   - 脚本（点轴跳到哪一节、点引文回到正文那一句、点顶栏回到顶上、同一页的锚点前进后退）：滚之前 yieldScroll，
//     正在跟的撒手，页面停下来以前新的一程也不跟（按下去的那一下让评论框收起，收起的那一程在点完以后才开始）。
// - 几个东西同时变（回复框收起、新的一条同时长出来）：各自那份加在一起。
// - 一下子长高的（框开好以后打字多了一行）：同一条规矩，同一帧跟上（nudge）。

import { RAISE } from "./feel.ts";
import { run } from "./loop.ts";

/** 想让页面滚到哪。不取整：页面实际滚到的地方按屏幕像素取整，取整的零头不累积。 */
let want = 0;
/** 上一次滚好以后页面实际在哪：再看到的不是这个，就是读者自己滚了。 */
let set = NaN;
/** 第几轮：读者一接手就换一轮，旧的那几程作废。 */
let round = 0;
/** 这一轮还在跟着的程数。 */
let live = 0;
/** 页面归别处了，还没停下来：新的一程不跟。 */
let quiet = false;
let last = NaN;
let still = 0;
let moved = false;

const root = () => document.documentElement;
/** 页面最多滚到哪。 */
const end = () => Math.max(root().scrollHeight - root().clientHeight, 0);
/** 差多少还算到了底：页面滚动按屏幕的物理像素取整，缩到 100% 以下时一步不止 1 像素。 */
const slack = () => Math.max(1, 1 / devicePixelRatio);
const headOf = () => parseFloat(getComputedStyle(root()).scrollPaddingTop) || 0;

/** 撒手：这一轮正在跟的几程都不再动滚动。 */
export function release(): void {
  if (!live) return;
  round++;
  live = 0;
}

/** 页面停下来了没有：挪过以后连着 RAISE.still 帧没动；一直没挪（要去的地方就是这里）等 RAISE.wait 帧。 */
const calm = (): boolean => {
  if (Math.abs(scrollY - last) > 0.5) {
    moved = true;
    still = 0;
    last = scrollY;
  } else still++;
  if (still < (moved ? RAISE.still : RAISE.wait)) return true;
  quiet = false;
  return false;
};

/** 脚本要滚页面了：正在跟的撒手，页面停下来以前新的一程也不跟。 */
export function yieldScroll(): void {
  release();
  quiet = true;
  last = scrollY;
  still = 0;
  moved = false;
  run(calm);
}

/** 这一刻页面在的地方是这里放的（窄屏上的轴不因为它醒过来：读者没滚）。 */
export function raisedHere(): boolean {
  return !Number.isNaN(set) && Math.abs(scrollY - set) < 0.5;
}

/** 读者自己滚了没有：页面不在上一次放的地方（浏览器夹回新的底不算），就是滚了，撒手。 */
function takenOver(): boolean {
  if (!live || Math.abs(scrollY - Math.min(set, end())) <= slack()) return false;
  release();
  return true;
}

/** 从 `from` 往上，往 `dir`（-1 上、1 下）这个方向，有没有自己还能滚、或者滚到头也不带着页面滚的东西：都没有，滚的就是页面。 */
function scrollsPage(from: Element | null, dir: number): boolean {
  for (let n = from; n && n !== document.body && n !== root(); n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.overflowY !== "auto" && cs.overflowY !== "scroll") continue;
    if (n.scrollHeight - n.clientHeight < 1) continue;
    if ((dir < 0 ? n.scrollTop : n.scrollHeight - n.clientHeight - n.scrollTop) > 1) return false;
    if (cs.overscrollBehaviorY !== "auto") return false;
  }
  return true;
}

/** 这一下按键往哪个方向滚页面（-1 上、1 下、0 不滚）。 */
function keyDir(e: KeyboardEvent): number {
  if (e.altKey || e.defaultPrevented) return 0;
  const t = document.activeElement;
  if (t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select"))) return 0;
  let dir = 0;
  if (e.key === " ") {
    // 空格按在按钮、折叠块标题上是按它；按在链接上是翻页（浏览器不拿空格点链接）。
    if (e.ctrlKey || e.metaKey || t?.closest("button, summary, [role=button]")) return 0;
    dir = e.shiftKey ? -1 : 1;
  } else if (e.key === "PageUp" || e.key === "Home" || e.key === "ArrowUp") dir = -1;
  else if (e.key === "PageDown" || e.key === "End" || e.key === "ArrowDown") dir = 1;
  return dir && scrollsPage(t, dir) ? dir : 0;
}

/** 读者要滚页面的那几下：挂一次就够，第一次有程要跟的时候挂。冒泡到窗口时再看，页面自己拦下来的不算。 */
let hooked = false;
function hook(): void {
  if (hooked) return;
  hooked = true;
  const on = { passive: true };
  addEventListener(
    "wheel",
    (e) => {
      if (live && !e.defaultPrevented && e.deltaY && !e.ctrlKey && scrollsPage(e.target instanceof Element ? e.target : null, Math.sign(e.deltaY)))
        release();
    },
    on,
  );
  addEventListener("keydown", (e) => live && keyDir(e) && release(), on);
  // 按在页面的滚动条上（点轨道、箭头也是平滑滚动）：落点在页面的可视区外面才是滚动条，html 露出来的空白不算。
  addEventListener(
    "pointerdown",
    (e) => live && e.target === root() && (e.clientX >= root().clientWidth || e.clientY >= root().clientHeight) && release(),
    on,
  );
}

/**
 * 这一程的高度变化有几成算到滚动上（0 到 1）。纯函数，测试用。
 * `d`：这一程变多少（长高是正的）；`top`：要看得见的那一块的上沿离顶栏底下多远；`over`：照原样长完以后，它的下沿超出
 * 界线（屏幕底往上 room）多少；`gap`：页面离底还有多远；`y`：页面滚到了哪；`hidden`：要看得见的那一块的上沿在屏幕底
 * 下面多远（看得见就是 0 或负的）。
 * - 长高：超出界线的那一截摊成这一程的比例，最多挤到要看得见的那一块碰到顶栏下 room；放得下就是 0。
 *   要看得见的那一块在屏幕下面看不见（发出去的那一条加在列表最后，列表很长）：只有刚压在屏幕底下 room 以内的才抬，
 *   按 1 − hidden / room 打折，越往下抬得越少，过了 room 就不抬（远在屏幕外的，抬了只是把读者手底下的东西平白挪走）。
 *   连续地减到 0，不在哪条线上一刀切：屏幕底以内 1 像素抬一整条、以外 1 像素一动不动，人眼分不出这两个位置。
 *   代价说实话：这 room 里靠下的那一段，可能抬了一点还露不出它（白抬最多不到 room）；换来起点差 1 像素，抬的量只差
 *   d / room 像素。打折的距离用 room，不用 d：用 d 的话白抬能到半条。
 *   页面还没比屏幕高（滚不动）也是 0：滚动的上限要等页面撑满屏幕才开始涨，按比例跟会先被夹住、半路换方向。
 * - 变矮：只落回不得不落的——离底的距离不够它缩的，浏览器就要在半路把页面夹回底上（上面的东西突然开始往下掉），
 *   k 就是差的那几成，最多滚回顶上。原来挤上去的，收起时正好原路落回；离底够远就是 0，你点的东西留在原处。
 */
export function shareOf(d: number, top: number, over: number, gap: number, y: number, room: number, hidden = 0): number {
  if (Math.abs(d) < 0.5 || top < 0) return 0;
  let k: number;
  if (d > 0) {
    if (y + gap < 1) return 0;
    k = Math.min(Math.max(Math.min(over, top - room) / d, 0), 1) * Math.max(1 - Math.max(hidden, 0) / room, 0);
  } else k = Math.min(1 - gap / -d, y / -d);
  return Math.min(Math.max(k, 0), 1);
}

/**
 * 变 d 时算到滚动上几成。`grown`：已经长了多少（一下子长高的已经长完了，传 d；一程一程长的还没长，传 0）。
 * el 长完以后的下沿 = 此刻的下沿 + d − grown + 它上面同一时刻还没走完的几程会把它挪的那一截。
 * 一下子长高的（打字多一行）：变之前下沿就已经在界线以外了，这一下没把原来看得见的东西挤出去，不挤，光标交给编辑器
 * 自己滚进来（不然在长评论的中间每打一行回车，正盯着的那一行就往上爬一行）。
 */
function kOf(el: HTMLElement, keep: HTMLElement, d: number, gap: number, y: number, grown = 0, shift = 0): number {
  const top = keep.getBoundingClientRect().top + ahead(keep) - headOf();
  // 要看得见的那一块的上沿在屏幕底下面多远（看得见是负的）：刚压在下面的少抬、再远就不抬（shareOf 的 hidden）。
  // 按屏幕底算，不按界线：压在屏幕底边、还看得见的「回复」，点开以后照样挤。
  const hidden = top + headOf() - root().clientHeight;
  const line = root().clientHeight - RAISE.room;
  const bottom = el.getBoundingClientRect().bottom + ahead(el);
  // 变之前的下沿：此刻的减去长出来的，再加回编辑器刚把光标滚进屏幕的那一截（shift）。
  // 差不到一像素算正好在界线上（上一下刚挤到这儿，下沿按屏幕像素取整，量到 670.2 对 670）：接着挤。
  if (grown > 0 && bottom + shift - grown > line + slack()) return 0;
  return shareOf(d, top, bottom + d - grown - line, gap, y, RAISE.room, hidden);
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
 * 这里管着的一程期间，关掉浏览器的滚动锚定（overflow-anchor）。锚点落在长高的东西下面时，浏览器会自己让下面的不动、
 * 把上面的往上推，和这里定的比例叠在一起：量到回复框只该挤 100 的挤了 200，这里还把浏览器那一下当成读者接手、撒了手。
 * 只在要看得见的那一块和长高的东西都在屏幕里时关（这里说了算）；在屏幕外的，照旧交给浏览器的锚定，让读者正看着的那一段
 * 不动。几程同时管着就等最后一程放开；一程完了（到了、掉头、东西不在页面上了）就放开，不会一直关着。
 */
let pins = 0;
const applyPins = () => root().style.setProperty("overflow-anchor", pins > 0 ? "none" : "");
function pin(): () => void {
  pins++;
  applyPins();
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    pins--;
    applyPins();
  };
}

/** 同一时刻还没走完的几程（不管跟不跟滚动）：估别的东西长完以后在哪，要算上它们。 */
const runs = new Set<Raise>();

/** 它上面同一时刻还没走完的几程，走完以后会把 `el` 在屏幕上挪多少（变矮是往上，负的）：页面挪 remain，滚动跟走其中 k 成。 */
function ahead(el: HTMLElement): number {
  let s = 0;
  for (const r of runs) s += r.moves(el);
  return s;
}

/**
 * 一程长高或变矮：从静止起步时 new 一个，之后每帧把此刻的高报给 at，到了调 done。半路掉头时 following() 还是 true
 * 就接着用这一个（同一程），不然 done 掉、按此刻 new 一个。
 */
export class Raise {
  private k = 0;
  private h: number;
  private to: number;
  private round = -1;
  private el: HTMLElement;
  private unpin = () => {};

  /** `el` 这一程从 `from` 高变到 `to` 高，`keep` 是要看得见的那一块（默认 el）。在页面变之前调。 */
  constructor(el: HTMLElement, from: number, to: number, keep: HTMLElement = el) {
    this.h = from;
    this.to = to;
    this.el = el;
    const d = to - from;
    if (Math.abs(d) < 0.5 || !inFlow(el)) return;
    const r = el.getBoundingClientRect();
    // 关锚定只看长高的东西自己此刻在不在屏幕里（不像 kOf 那样按 keep、算上别的程）：在屏幕下面的，浏览器挑的锚点在
    // 屏幕里、在它上面，它长高时锚定不会挪页面，用不着关；在屏幕里的才可能有锚点落在它下面。
    if (keep.getBoundingClientRect().top >= headOf() && r.top < root().clientHeight) this.unpin = pin();
    if (!quiet) this.k = kOf(el, keep, d, end() - scrollY, scrollY);
    runs.add(this);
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

  /** 这一程走完以后会把 `el` 在屏幕上挪多少：它在 el 前面（不包着 el）才挪。 */
  moves(el: HTMLElement): number {
    if (el === this.el || !this.el.isConnected || this.el.contains(el)) return 0;
    if (!(this.el.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return 0;
    const k = this.round === round ? this.k : 0;
    return (this.to - this.h) * (1 - k);
  }

  /** 还在跟着（这一程算到了滚动上，读者也没接手）：半路掉头时接着用它，不重新定。 */
  following(): boolean {
    return this.k > 0 && this.round === round && !takenOver();
  }

  /** 同一程掉头了，要去的高换成 `to`（估别的东西会被挪多少时用）。 */
  retarget(to: number): void {
    this.to = to;
  }

  /** 此刻高 `h`（已经写进页面了）：滚动跟上这一程的那一份。 */
  at(h: number): void {
    const dh = h - this.h;
    this.h = h;
    if (!this.k || this.round !== round) return;
    if (!this.el.isConnected) return this.done();
    if (takenOver()) return;
    want += this.k * dh;
    want = Math.min(Math.max(want, 0), end());
    window.scrollTo({ top: want, behavior: "instant" });
    set = scrollY;
  }

  /** 这一程完了。 */
  done(): void {
    if (this.k && this.round === round) live--;
    this.k = 0;
    runs.delete(this);
    this.unpin();
    this.unpin = () => {};
  }
}

/**
 * `el` 刚一下子长高了 `d`（已经写进页面了，比如打字多了一行）：同一帧跟上，和一程一程长高同一条规矩。
 * `keep`：要看得见的那一块（默认 el；回复框是「回复」那一行）。
 * 挪多少、从哪挪都按此刻：编辑器打字时会自己把光标滚进屏幕（ProseMirror 的 scrollIntoView），那一下要留着（试过按打字前
 * 的位置放：回车、粘贴出来的那一行被拉回屏幕底下）。可「变之前在不在界线外」要按变之前答：`shift` 是编辑器
 * 这一下替它滚了多少（打字前、或者上一次处理完长高时记下的位置，到此刻），判断时加回去。不然同一个起点，打一行停在屏幕底、粘贴一大段却被多挤一截。
 * 浏览器的滚动锚定这时不来叠加：焦点所在的编辑区就是它挑的锚点，往下长、上沿不动
 * （量过：文末的框、只挤放不下的回复框，打字时都没多挪）。
 */
export function nudge(el: HTMLElement, d: number, keep: HTMLElement = el, shift = 0): void {
  if (d < 0.5 || quiet || !inFlow(el)) return;
  const e = end();
  const y = scrollY - shift;
  const k = kOf(el, keep, d, e - d - y, y, d, shift);
  if (!k) return;
  const before = scrollY;
  window.scrollTo({ top: Math.min(scrollY + k * d, e), behavior: "instant" });
  // 记下是这里放的：窄屏上的轴不因为它醒过来。正在跟的那几程也接着从这里算（记实际挪了多少，被夹住的不算）。
  if (live) want += scrollY - before;
  set = scrollY;
}
