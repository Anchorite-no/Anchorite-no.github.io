// 换页时的形变：两页里 data-morph 相同的元素是同一个东西，保留节点挪过去，一路变到新位置、新字号。
//
// 标题被切成一段一段（data-seg，见 src/lib/segments.ts），每一段各自是一个会动的东西：换行变了的时候，
// 每段各自走到新的行上，而不是整块重排一下跳过去。没切段的（日期）整个一起动。
// 换行的位置变了，各段走直线会互相穿过（行尾那截去下一行行首，横穿正往右让的下一行开头）：一个标题当一个整体规划，
// 要换行的那截先沉进两行之间的缝、横着滑过去、再落进去，缝不够时只在这两行之间临时撑开（src/motion/reflow.ts）。
// 一个标题的各段同一程从静止起步、同一根手感，弹簧又是线性的，所以任何时刻都正好走到同样几成，几成就从字号读出来；
// 走法只是叠在直线位置上的偏移（两头是 0），弹簧照旧管位置、速度、打断。半路掉头回到这一程的起点（或掉头以后又往前），
// 同一条路倒着走；半路改去第三处、窗口变了，偏移在那一刻并进弹簧（画出来的位置不变），这一程按直线走。
//
// 每段的状态放在文档坐标里（左上角的 x、y，字号 s），各一根弹簧；目标是它在新页面里排好的位置和字号。
// 每一帧：先把每段的字号设成此刻的 s（字是真的按这个字号排出来的，不是缩放的图，所以一直清楚），再量出每段
// 按这个字号排在哪，用相对定位把它从排好的地方挪到此刻该在的 x、y。
// 段所在的那一块（文章页的标题、列表里的那一行标题）在动的时候锁成它最后的宽高：段在里面怎么折行，外面的内容都不动。
// 段是普通的行内元素：Ctrl F 能跨段搜到整句，读屏也连着念。
// 换页、滚动、半路再换页，弹簧的状态都不变，只换目标（或者换坐标系），所以随时可打断、速度不断。
//
// 绕着走（引擎留着这个能力，现在没有元素用：月日原先绕标题右上角走，用户判断动作很快，绕路只会多走一大段、
// 和走直线的年份不像一起的，就改回了直线）：两页里它和旁边东西的相对位置变了，走直线会从旁边那个
// 东西身上斜切过去，非绕不可时走一条拐弯的路：从起点先朝拐角去，再转向终点（贝塞尔曲线）。拐角由两页各自声明
// （data-corner）：一页说「拐角的横坐标取我这里」，另一页说「纵坐标取我这里」，所以去和回是同一个拐角、同一条路。
// 走到路上哪儿由一根弹簧管（进度 0 到 1），和别的东西同一个手感；半路掉头就把进度镜像过去，还在这条路上倒着走。
// 进度按路长算：进度一半就是走了这条路的一半。和它一起走直线的东西（年份）每一帧也走完自己那段的同样几成，
// 所以看上去同步出发、同步到达；按曲线参数算的话，先上升的那一小段会占掉一大截进度，它就显得比年份慢。
//
// 手感：飞的东西都用 feel.ts 的 FLY（瞄准点过四级低通，速度曲线是钟形：起步慢、中间快、快到了减速），不用全站那根
// 一下冲到最快的；从静止起步、看得清从哪到哪。卷开正文的进度和标题同一个手感。
//
// 慢半拍：一起动的东西如果节奏一模一样，看着就是一组。要去的那一页给后到的那组标 data-lag，它的瞄准点跟得慢一点
// （同一个频率，最外面那一级多 feel.ts 的 ROUTE.lag），起步晚、到得晚。打开文章时年份和月日一起先拼好、标题后到；回列表时倒过来。
//
// 半路被接手（掉头、又去了别处）：位置和速度原样接着。掉头（新目标在背后）时瞄准点从此刻的位置重新出发（和松手一样）。
// 瞄准点是落后于目标、还在往原目标走的那个点；留着它，掉头以后弹簧还会把东西往原处拉一阵，看着刹不住、冲出去一大截再回来
// （用户指出过；打开第 5 帧就返回时，月日要多冲 100 多像素）。真实的东西被叫回来的那一刻就开始刹，只靠惯性滑出去一点。
// 新目标还在前面（又去了别处、大体同向）就不刹：瞄准点各级原样接着（它们就是「正往前去」的真实状态，连正在加速的劲都在），
// 越过新目标的那几级截到新目标，不冲过头再回来（瞄准点有四级，全从此刻出发的话正在快飞的东西会被拉住、几乎停下再重新加速）。
// 横、竖、字号三根弹簧各看各的。一个整体被接手后会重定频率倍数，定完再按最后的倍数摆瞄准点，接手那一刻的加速度接得上。
//
// 看着同时出发、同时到：一个整体（data-whole，年份和月日）的各部分，路长不一样。同一个手感下，路长的一起步
// 位移就大、先看得出在动；路短的先只剩下几像素、先看着到了。所以路短的那部分调两个旋钮：瞄准点跟得快一点，
// 起步干脆；频率低一点，收尾慢。让各部分「动了超过 1 像素」和「剩下不到 1 像素」的那两刻都相同。
// 这两刻按真的弹簧（连瞄准点的低通一起）一步步算，不用闭式解。半路被打断以后，按各部分此刻的状态往下推，
// 按平常手感最晚停住的那部分不变，别的放慢去等它（最多慢到 ROUTE.slack 倍，太软会刹不住、往外飘）。
//
// 两头都看得见才飞：换页那一刻它在旧页上、落定时它在新页上，都要有一半以上露在顶栏下面、屏幕里面（feel.ts 的
// ROUTE.seen）。读到一半回列表时标题早滚出屏幕了，用户没看见它，它就不是「已经显示着的」，从屏幕外飞进来是凭空冒出来的；
// 浏览器前进回到读到一半的文章是同一件事倒过来，终点看不见也不飞（来去同路）。不飞的当没配上对：旧的随旧页面淡掉，
// 新的随新页面升上来。正在飞的接着飞。一个整体（日期）两头都按每一部分算：起点看不见的那部分在看得见的同伴旁边
// 淡出来、跟着走；终点看不见的那部分倒过来，留在离开的那一页上跟着同伴走、随那一页淡掉。
//
// 正在飞的时候换页去了别处：另起一条路，开头顺着此刻的速度，后半段照旧朝拐角，速度接得上。
// 正在飞的时候排版变了、终点挪了一点：在此刻把路切开，剩下那段的终点跟着挪，路也只挪这么一点，弯度不突变。

import { boost, feel, flyAim, flyFreq, ROUTE, SIDE, UNROLL } from "./feel.ts";
import { run, since } from "./loop.ts";
import { planReflow, reflowOffsets, reflowProgress, sameEnds, type Reflow } from "./reflow.ts";
import { shiftOf, slideTo } from "./slide.ts";
import { Spring, type StepOptions } from "./spring.ts";

/** 瞄准点的时间常数各级都乘 `k`。 */
function scaled(o: StepOptions, k: number): StepOptions {
  return { ...o, aim: (o.aim ?? 0) * k, lead: (o.lead ?? 0) * k };
}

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
  /** 绕着走的路（没有就是直线，x、y 各走各的弹簧）。 */
  path: Path | null;
  /** 这一程两页声明的拐角：[起点那一页, 终点那一页]（data-corner）。 */
  corner: [string | undefined, string | undefined] | null;
  /** 这一程慢半拍（要去的那一页在它身上标了 data-lag）。 */
  lag: boolean;
  /** 属于哪一个整体（要去的那一页给的 data-whole）：一个整体的各部分对齐「看着停住」的那一刻。 */
  whole: string | undefined;
  /** 这一程的频率倍数：整体里路最长的那部分是 1，路短的小一点，晚一点到（见 matchPart）。 */
  pace: number;
  /** 这一程瞄准点时间常数的倍数：路短的那部分小一点，起步干脆（见 matchPart）。 */
  aimK: number;
  /** 落定后排出来是一行（量目标时记下）：飞的路上也保持一行（data-flying），本来就折行的照样折。 */
  oneLine: boolean;
  /** 起步时（从静止抓起来那一刻）、落定后的行距（像素）：标题换行的走法按它算缝有多宽。 */
  lh: number;
  llh: number;
  /** 换行的走法叠在直线位置上的偏移（见 reflows）。 */
  dx: number;
  dy: number;
  /** 这一程从静止起步的那一刻（performance.now()），第一帧用过就拿掉；正在动的没有。 */
  born?: number;
  /**
   * 半路被接手、照原来的劲接着走的那几根弹簧，接手那一刻的加速度（掉头的那根没有）。这一程的频率倍数定下来以后，
   * 按最终的倍数把瞄准点摆好，加速度才接得上（见 keep）。p 是沿路走的进度。
   */
  hand?: { x?: number; y?: number; s?: number; p?: number };
}

export type Pt = [number, number];

/** 一段三次贝塞尔：起点 a、两个控制点 c1 c2、终点 b（文档坐标），arc 是它的路长表。 */
export interface Seg {
  a: Pt;
  c1: Pt;
  c2: Pt;
  b: Pt;
  arc: Arc;
}

/**
 * 一条拐弯的路：一段或几段三次贝塞尔首尾相接。半路排版变了，路在此刻被切成两段，走过的那段留着，
 * 掉头时还能原路倒回去。len 是全长。进度 p 是一根弹簧，按路长算（0 到 1）。走的时候 x、y 由它算出来。
 * home 是起点所在的那一页（pageKey）：从某一页上的位置出发的路才记；从半空另起的路记 null，
 * 这样掉头时只有起点真在要回去的那一页上，才原路倒回去。
 */
interface Path {
  segs: Seg[];
  len: number;
  p: Spring;
  home: string | null;
}

/** 路长表：把曲线参数等分成 ARC_STEPS 段，cum[i] 是从起点走到第 i 个分点的路长，len 是全长。 */
export interface Arc {
  len: number;
  cum: number[];
}

const ARC_STEPS = 64;

/** 正在离开的一页：整块留在屏幕上原来的地方淡掉。半路又要回到这一页，就把它拿回来，不再导入一份新的。 */
interface Leaving {
  layer: HTMLElement;
  main: HTMLElement;
  o: Spring;
  taken: boolean;
}

/** 正在动的每一段，按「data-morph 的值 + 第几段」认。 */
const movers = new Map<string, Mover>();
/**
 * 跟着同伴一起出现的那部分（一个整体里这一页新有的，比如同一年换篇时新的月日）：它的同伴是谁，它的目标比同伴的目标
 * 偏了多少。下一程同伴被接走、它还留在离开的那一页上时，跟着同伴一起掉头（见 morphSwap）。
 */
const companions = new Map<Mover, { mate: Mover; rx: number; ry: number }>();
/** 正在离开的页面，按页面认。 */
const leavingPages = new Map<string, Leaving>();
/** 一个标题这一程的换行走法：它的各段（按顺序）共用一份。每段都按自己认。 */
interface Planned {
  plan: Reflow;
  parts: Mover[];
}
const reflows = new Map<Mover, Planned>();

/**
 * 相对定位要加多少：此刻该在 `want`，量到的位置是 `measured`（已经带着偏移 `current`）。纯函数，测试用。
 */
export function offsetFor(want: number, measured: number, current: number): number {
  return want - (measured - current);
}

/** 路上进度 t 处的位置（三次贝塞尔）。纯函数，测试用。 */
export function onCurve(a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [0, 1].map((i) => k[0] * a[i] + k[1] * c1[i] + k[2] * c2[i] + k[3] * b[i]) as Pt;
}

/** 进度每走 1，位置走多少（路的切向，乘上进度的速度就是位置的速度）。纯函数，测试用。 */
export function curveSlope(a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return [0, 1].map((i) => 3 * u * u * (c1[i] - a[i]) + 6 * u * t * (c2[i] - c1[i]) + 3 * t * t * (b[i] - c2[i])) as Pt;
}

/** 进度每走 1，切向变多少（路的二阶导，算拐弯的向心加速度用）。纯函数，测试用。 */
export function curveBend(a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt {
  return [0, 1].map((i) => 6 * (1 - t) * (c2[i] - 2 * c1[i] + a[i]) + 6 * t * (b[i] - 2 * c2[i] + c1[i])) as Pt;
}

/**
 * 从静止起步、路长 `d` 的东西，用频率 `freq`、瞄准点 `o` 的弹簧走，多久以后只剩不到 `still` 像素（秒）。
 * 按真的弹簧一小步一小步算，最后一步里按剩下的像素插值。纯函数，测试用。
 */
export function settleTime(d: number, freq: number, o: StepOptions, still: number): number {
  if (d <= still) return 0;
  const s = new Spring(0);
  const h = 1 / 240;
  for (let t = h; t < 10; t += h) {
    const before = (1 - s.x) * d;
    s.step(1, freq, h, o);
    const after = (1 - s.x) * d;
    if (after < still) return t - h + (h * (before - still)) / (before - after);
  }
  return 10;
}

/**
 * 从静止起步、路长 `d` 的东西，频率乘多少才在 `stop` 秒时只剩不到 `still` 像素（瞄准点 `o`）。
 * 倍数在 0.05 到 `max` 之间二分。纯函数，测试用。
 */
export function paceTo(d: number, stop: number, still: number, freq: number, o: StepOptions, max: number): number {
  if (d <= still) return 1;
  let lo = 0.05;
  let hi = max;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (settleTime(d, freq * mid, o, still) < stop) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * 正在动的这一段，照它此刻的状态（位置、速度、瞄准点连同前面几级，频率和瞄准点按它这一程的）往下走，多久以后只剩不到
 * `still` 像素（秒）。用弹簧的副本算，不动它本身。半路被接手、接着走的那几根，副本先按这个频率摆好瞄准点（和 keep 一样），
 * 推出来的才是真的会走的样子。
 */
function stopOf(m: Mover, fr: number, o: StepOptions, still: number): number {
  const h = 1 / 240;
  const P = m.path;
  const hand = m.hand;
  if (P) {
    const p = P.p.clone();
    aimAt(p, hand?.p, 1, fr);
    for (let t = 0; t < 10; t += h) {
      if ((1 - p.x) * P.len < still) return t;
      p.step(1, fr, h, o);
    }
    return 10;
  }
  const x = m.x.clone();
  const y = m.y.clone();
  aimAt(x, hand?.x, m.lx, fr);
  aimAt(y, hand?.y, m.ly, fr);
  for (let t = 0; t < 10; t += h) {
    if (Math.hypot(m.lx - x.x, m.ly - y.x) < still) return t;
    x.step(m.lx, fr, h, o);
    y.step(m.ly, fr, h, o);
  }
  return 10;
}

/** 正在动的这一段，频率乘多少（`least` 到 1 之间）才在 `stop` 秒时只剩不到 `still` 像素；够不着就停在 `least`。 */
function slowTo(m: Mover, stop: number, fr: number, o: StepOptions, still: number, least: number): number {
  if (stopOf(m, fr * least, o, still) <= stop) return least;
  let lo = least;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (stopOf(m, fr * mid, o, still) > stop) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 从静止起步、路长 `d` 的东西多久以后动了超过 `still` 像素（秒）。和 settleTime 一样一步步算。纯函数，测试用。 */
export function startTime(d: number, freq: number, o: StepOptions, still: number): number {
  if (d <= still) return 0;
  const s = new Spring(0);
  const h = 1 / 240;
  for (let t = h; t < 10; t += h) {
    const before = s.x * d;
    s.step(1, freq, h, o);
    const after = s.x * d;
    if (after > still) return t - h + (h * (still - before)) / (after - before);
  }
  return 10;
}

/**
 * 一个整体里，路长 `d` 的那部分怎么走，才和路最长（`far`）的那部分同一刻看着动起来、同一刻看着停住
 * （动了超过、剩下不到 `still` 像素）。返回 [频率倍数, 瞄准点时间常数的倍数]：
 * 先按「看着停住」对齐频率；再把瞄准点的各级一起往小调，让它起步干脆一点去对齐「看着动起来」，最外面那一级最低到 `floor`
 * 秒，够不着就停在那儿（尽量接近）。路最长的、只剩不到 `still` 的不用调。二分着找。纯函数，测试用。
 */
export function matchPart(d: number, far: number, still: number, freq: number, o: StepOptions, floor: number): [number, number] {
  if (d <= still || far <= d) return [1, 1];
  const start = startTime(far, freq, o, still);
  const stop = settleTime(far, freq, o, still);
  const paceAt = (k: number): number => paceTo(d, stop, still, freq, scaled(o, k), 1);
  const startsBy = (k: number): number => startTime(d, freq * paceAt(k), scaled(o, k), still);
  const outer = (o.aim ?? 0) + (o.lead ?? 0);
  let lo = outer > 0 ? Math.min(floor / outer, 1) : 1;
  let hi = 1;
  if (startsBy(lo) < start) {
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (startsBy(mid) < start) lo = mid;
      else hi = mid;
    }
  }
  return [paceAt(lo), lo];
}

/** 量一条路的路长表。纯函数，测试用。 */
export function arcOf(a: Pt, c1: Pt, c2: Pt, b: Pt): Arc {
  const cum = [0];
  let prev = a;
  for (let i = 1; i <= ARC_STEPS; i++) {
    const q = onCurve(a, c1, c2, b, i / ARC_STEPS);
    cum.push(cum[i - 1] + Math.hypot(q[0] - prev[0], q[1] - prev[1]));
    prev = q;
  }
  return { len: cum[ARC_STEPS], cum };
}

/** 走完全长的 s（0 到 1）时，曲线参数是多少。纯函数，测试用。 */
export function paramAt(arc: Arc, s: number): number {
  const f = Math.min(Math.max(s, 0), 1);
  if (arc.len <= 0) return f;
  const want = f * arc.len;
  let lo = 0;
  let hi = ARC_STEPS;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arc.cum[mid] < want) lo = mid;
    else hi = mid;
  }
  const seg = arc.cum[hi] - arc.cum[lo];
  return (lo + (seg > 0 ? (want - arc.cum[lo]) / seg : 0)) / ARC_STEPS;
}

/** 一段（带上路长表）。纯函数，测试用。 */
export function segOf(a: Pt, c1: Pt, c2: Pt, b: Pt): Seg {
  return { a, c1, c2, b, arc: arcOf(a, c1, c2, b) };
}

/** 几段接成一条路。 */
function pathOf(segs: Seg[], p: Spring, home: string | null): Path {
  return { segs, len: segs.reduce((n, g) => n + g.arc.len, 0), p, home };
}

const startOf = (P: Path): Pt => P.segs[0].a;
const endOf = (P: Path): Pt => P.segs[P.segs.length - 1].b;

/** 走完全长的 s（0 到 1）时在第几段、那一段的曲线参数是多少。纯函数，测试用。 */
export function locate(segs: Seg[], s: number): [number, number] {
  const len = segs.reduce((n, g) => n + g.arc.len, 0);
  const want = Math.min(Math.max(s, 0), 1) * len;
  let from = 0;
  for (let i = 0; i < segs.length; i++) {
    const L = segs[i].arc.len;
    if (want <= from + L || i === segs.length - 1) return [i, paramAt(segs[i].arc, L > 0 ? (want - from) / L : 0)];
    from += L;
  }
  return [0, 0];
}

/**
 * 进度 s 处的位置和走的方向（单位向量）。s 超出 0 到 1（带着速度冲过头）时，沿端点的方向往外延伸，
 * 不在端点停死。纯函数，测试用。
 */
export function placeOn(segs: Seg[], s: number): [Pt, Pt] {
  const [i, u] = locate(segs, s);
  const g = segs[i];
  const [x, y] = onCurve(g.a, g.c1, g.c2, g.b, u);
  let [kx, ky] = curveSlope(g.a, g.c1, g.c2, g.b, u);
  // 拐角和端点重合时那一头的切向是 0：退一步，取相邻控制点的方向（切向在那一头的极限方向）。
  if (Math.hypot(kx, ky) <= 1e-9) [kx, ky] = u < 0.5 ? [g.c2[0] - g.a[0], g.c2[1] - g.a[1]] : [g.b[0] - g.c1[0], g.b[1] - g.c1[1]];
  const k = Math.hypot(kx, ky);
  const t: Pt = k > 1e-9 ? [kx / k, ky / k] : [0, 0];
  const over = (s > 1 ? s - 1 : s < 0 ? s : 0) * segs.reduce((n, q) => n + q.arc.len, 0);
  return [[x + t[0] * over, y + t[1] * over], t];
}

/** 路上走完全长 s 的地方。纯函数，测试用。 */
export function pointAt(segs: Seg[], s: number): Pt {
  const [i, u] = locate(segs, s);
  const g = segs[i];
  return onCurve(g.a, g.c1, g.c2, g.b, u);
}

/**
 * 整条路平移 `d`（换坐标系）。每一段都换成新的点，不在原处改：切开的两段共用接点，原处改会把接点挪两次。
 * 平移不改路长，路长表照搬。纯函数，测试用。
 */
export function shifted(segs: Seg[], d: Pt): Seg[] {
  const mv = (q: Pt): Pt => [q[0] + d[0], q[1] + d[1]];
  return segs.map((g) => ({ a: mv(g.a), c1: mv(g.c1), c2: mv(g.c2), b: mv(g.b), arc: g.arc }));
}

/** 倒过来的路：段的次序和每一段都倒过来，经过的是同一串点。纯函数，测试用。 */
export function backward(segs: Seg[]): Seg[] {
  return segs
    .slice()
    .reverse()
    .map((g) => segOf(g.b, g.c2, g.c1, g.a));
}

/** 在曲线参数 t 处把一段切成两段（de Casteljau），两段接起来就是原来那段。纯函数，测试用。 */
export function split(a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): [[Pt, Pt, Pt, Pt], [Pt, Pt, Pt, Pt]] {
  const mix = (p: Pt, q: Pt): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const q0 = mix(a, c1);
  const q1 = mix(c1, c2);
  const q2 = mix(c2, b);
  const r0 = mix(q0, q1);
  const r1 = mix(q1, q2);
  const m = mix(r0, r1);
  return [
    [a, q0, r0, m],
    [m, r1, q2, b],
  ];
}

/** 切开后剩下的那一段 [此刻的位置, r1, r2, 终点]。纯函数，测试用。 */
export function rest(a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): [Pt, Pt, Pt, Pt] {
  return split(a, c1, c2, b, t)[1];
}

/**
 * 一程的两个控制点。从静止起步（`v` 不给）：就是从 a 朝拐角 c、再转向 b 的那条二次曲线（升成三次，同一条线）。
 * 正在动（`v` 是此刻的速度，`w` 是定远近的尺度，取弹簧的角频率）：第一个控制点顺着此刻的速度、离起点 |v|/(3w)，
 * 路的开头就朝着此刻在走的方向；第二个照旧朝拐角，后半程还是绕着走。纯函数，测试用。
 */
export function controls(a: Pt, b: Pt, c: Pt, v?: Pt, w = 1): [Pt, Pt] {
  const c2: Pt = [b[0] + (2 / 3) * (c[0] - b[0]), b[1] + (2 / 3) * (c[1] - b[1])];
  if (!v) return [[a[0] + (2 / 3) * (c[0] - a[0]), a[1] + (2 / 3) * (c[1] - a[1])], c2];
  return [[a[0] + v[0] / (3 * w), a[1] + v[1] / (3 * w)], c2];
}

/**
 * 拐角在哪：起点那一页声明 `from`、终点那一页声明 `to`（"x" 或 "y"：拐角的这个坐标取在我这一页的位置）。
 * 一页取横坐标、另一页取纵坐标才拐弯；否则返回 null，走直线。纯函数，测试用。
 */
export function corner(a: Pt, b: Pt, from?: string, to?: string): Pt | null {
  if (from === "x" && to === "y") return [a[0], b[1]];
  if (from === "y" && to === "x") return [b[0], a[1]];
  return null;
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
  // 同一个节点正在按别的名字飞（一串日期里跟着同伴出现的那部分按同伴认，见 besideKey）：换成这个名字接着飞，
  // 不另起一根弹簧。两根弹簧管同一个节点，会各画各的。
  for (const [k, o] of movers) {
    if (o.el !== el) continue;
    movers.delete(k);
    movers.set(key, o);
    return { mover: o, resting: false };
  }
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lh = parseFloat(cs.lineHeight) || fs * 1.2;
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
    path: null,
    corner: null,
    lag: false,
    whole: undefined,
    pace: 1,
    aimK: 1,
    oneLine: true,
    lh,
    llh: lh,
    dx: 0,
    dy: 0,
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
    // 量的是落定后的样子：飞的路上才有的样式（data-flying）先拿掉，每次量的都一样。
    m.el.removeAttribute("data-flying");
    m.ox = 0;
    m.oy = 0;
  }
  for (const m of ms) m.box = boxOf(m.el);
  const sizes = new Map<HTMLElement, DOMRect>();
  for (const m of ms) {
    const r = m.el.getBoundingClientRect();
    // 几行：按高度除以行高数（行内元素折行时有好几个矩形，弹性布局里的一项却是一整块，只能按高度数）。
    const cs = getComputedStyle(m.el);
    const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.2;
    m.oneLine = m.el.getClientRects().length <= 1 && r.height < lh * 1.5;
    m.lx = r.left + scrollX;
    m.ly = r.top + scrollY;
    m.ls = parseFloat(cs.fontSize) || m.ls;
    m.llh = parseFloat(cs.lineHeight) || m.ls * 1.2;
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
    // 正在飞、落定后是一行的：样式可以按这个挑（组名飞的路上不折行，它所在的那一行已经锁成最后的宽度、字还大，
    // 折行的话箭头会被挤下去）。落定后本来就折行的（窄屏上的长组名）不打，照样按折行飞，落定那一刻不跳。落定就拿掉。
    m.el.toggleAttribute("data-flying", m.oneLine);
  }
  const rects = ms.map((m) => m.el.getBoundingClientRect());
  ms.forEach((m, i) => {
    m.ox = offsetFor(m.x.x + m.dx, rects[i].left + scrollX, m.ox);
    m.oy = offsetFor(m.y.x + m.dy, rects[i].top + scrollY, m.oy);
    m.el.style.left = `${m.ox.toFixed(2)}px`;
    m.el.style.top = `${m.oy.toFixed(2)}px`;
  });
}

/** 一段落定（或者被丢掉）：拿掉它的样式；它所在的那一块没有别的段还在动，就解锁。 */
function release(m: Mover): void {
  reflows.delete(m);
  m.dx = m.dy = 0;
  for (const p of ["position", "font-size", "left", "top"]) m.el.style.removeProperty(p);
  m.el.removeAttribute("data-flying");
  const box = m.box;
  if (box && ![...movers.values()].some((o) => o !== m && o.box === box)) unlock(box);
}

const tick = (dt: number): boolean => {
  const fr = flyFreq();
  const live: Mover[] = [];
  const still = new Set<string>();
  for (const [key, m] of movers) {
    if (!m.el.isConnected) {
      movers.delete(key);
      reflows.delete(m);
      continue;
    }
    // 这一程慢半拍的（要去的那一页给它标了 data-lag）：同一个频率，瞄准点跟得慢一点。
    // 「减少动态效果」时频率乘了 boost，瞄准点的时间常数也一起除掉，整程按同样的倍数变快，先后的比例不变。
    const aim = flyAim(m.lag, m.aimK);
    const frm = fr * m.pace;
    // 这一帧才从静止起步的：只算起步以后过去的时间（见 morphSwap）。
    const d = m.born === undefined ? dt : since(m.born, dt);
    m.born = undefined;
    let there: boolean;
    if (m.path) {
      const P = m.path;
      P.p.step(1, frm, d, aim);
      walk(m, P);
      const end = endOf(P);
      there = Math.hypot(m.x.x - end[0], m.y.x - end[1]) < 0.05 && Math.hypot(m.x.v, m.y.v) < 0.5;
    } else {
      m.x.step(m.lx, frm, d, aim);
      m.y.step(m.ly, frm, d, aim);
      there = m.x.settled(m.lx, 0.05) && m.y.settled(m.ly, 0.05);
    }
    m.s.step(m.ls, frm, d, aim);
    if (there && m.s.settled(m.ls, 0.01)) still.add(key);
    live.push(m);
  }
  // 同一块里的各段一起落定（一起拿掉样式）：还在动的那几段字号带着小数，浏览器排行时把行高取整，每一行高出一点；
  // 先落定的那段要是先拿掉样式回到自己排的地方，上面还在动的几行把它往下顶几像素，等它们也落定又弹回来。
  // 先到的就停在终点等着（还画在那儿），最后一段到了一起拿掉。
  const moving = new Set<HTMLElement>();
  for (const [key, m] of movers) if (!still.has(key) && m.box) moving.add(m.box);
  for (const key of still) {
    const m = movers.get(key);
    if (!m || (m.box && moving.has(m.box))) continue;
    movers.delete(key);
    release(m);
    live.splice(live.indexOf(m), 1);
  }
  // 换行的走法：每个标题按它此刻的字号读出走到几成，算出各段的偏移。
  const done = new Set<Planned>();
  for (const m of live) {
    const pl = reflows.get(m);
    if (!pl || done.has(pl)) continue;
    done.add(pl);
    reflowInto(pl);
  }
  if (live.length) paint(live);
  return movers.size > 0;
};

/** 按这个标题此刻走到几成，把各段的偏移写进去。 */
function reflowInto(pl: Planned): void {
  const offs = reflowOffsets(pl.plan, reflowProgress(pl.plan, pl.parts[0].s.x));
  pl.parts.forEach((m, i) => {
    [m.dx, m.dy] = offs[i];
  });
}

/**
 * 这一程不再按换行的走法走（改去了第三处、两头的换行变了）：此刻的偏移连同它的速度、加速度一起并进弹簧，
 * 画出来的位置、速度、加速度都接得上（缝里正横着滑的那截不顿一下），之后按直线接着走。
 * 偏移跟着进度走，进度跟着字号走：偏移的速度 = 偏移对进度的变化率 × 进度的速度，加速度再加上二阶那一份；
 * 偏移对进度的变化率在此刻前后各取一点算。整根弹簧（连同瞄准点前面几级）先平移这么多，瞄准点再按 goStraight 的办法摆，
 * 让此刻的加速度正好是原来画出来的那么多；前面几级照旧往终点去，不往没偏移的地方拉。
 */
function bake(pl: Planned): void {
  const R = pl.plan;
  const s = pl.parts[0].s;
  const span = R.to.s - R.from.s;
  const q = reflowProgress(R, s.x);
  const w = 2 * Math.PI * flyFreq() * pl.parts[0].pace;
  const qv = s.v / span;
  const qa = (w * w * (s.aim - s.x) - 2 * w * s.v) / span;
  const e = 1e-3;
  const [lo, mid, hi] = [reflowOffsets(R, q - e), reflowOffsets(R, q), reflowOffsets(R, q + e)];
  pl.parts.forEach((m, i) => {
    [m.x, m.y].forEach((sp, k) => {
      const d1 = (hi[i][k] - lo[i][k]) / (2 * e);
      const d2 = (hi[i][k] - 2 * mid[i][k] + lo[i][k]) / (e * e);
      const a = w * w * (sp.aim - sp.x) - 2 * w * sp.v + d2 * qv * qv + d1 * qa;
      sp.shift(mid[i][k]);
      sp.v += d1 * qv;
      sp.aim = sp.x + (a + 2 * w * sp.v) / (w * w);
    });
    m.dx = m.dy = 0;
    reflows.delete(m);
  });
}

/**
 * 一个标题这一程怎么换行（见文件开头）。正在按一份走法走、这一程要去的是它的起点或终点（掉头，或者掉头后又往前）：
 * 接着用，同一条路。别的：旧的并进弹簧；各段都从静止起步、都走直线，就按两头的排版规划一份新的。
 */
function replan(ms: Mover[], resting: boolean): void {
  const old = reflows.get(ms[0]);
  if (old) {
    const same = old.parts.length === ms.length && old.parts.every((m, i) => m === ms[i]);
    if (same && sameEnds(old.plan, ms.map((m): [number, number] => [m.lx, m.ly]), ms[0].ls)) return;
    bake(old);
  }
  if (!resting || ms.length < 2 || ms.some((m) => m.path || reflows.has(m))) return;
  const plan = planReflow(
    ms.map((m): [number, number] => [m.x.x, m.y.x]),
    ms.map((m): [number, number] => [m.lx, m.ly]),
    ms[0].s.x,
    ms[0].ls,
    ms[0].lh,
    ms[0].llh,
  );
  if (!plan) return;
  const pl: Planned = { plan, parts: ms };
  for (const m of ms) reflows.set(m, pl);
  reflowInto(pl);
}

/** 按进度把位置和速度写进 x、y 两根弹簧：画的时候、改走直线的时候都从这里接着。 */
function walk(m: Mover, P: Path): void {
  // 进度冲过两头（带着速度换路时可能冲过一点再回来）：沿端点的方向往外延伸，不在端点停死，和直线走的一样。
  const [[x, y], [tx, ty]] = placeOn(P.segs, P.p.x);
  // 进度按路长算，所以速度大小就是全长乘进度的速度，方向沿着路。
  const speed = P.len * P.p.v;
  m.x.x = m.x.aim = x;
  m.y.x = m.y.aim = y;
  m.x.v = tx * speed;
  m.y.v = ty * speed;
}

/**
 * 此刻的加速度（像素每秒²）。直线走的按 x、y 两根弹簧算；沿路走的是沿路方向的那一份（进度弹簧的快慢变化）
 * 加上拐弯的向心那一份（路的弯度乘速度的平方；冲过两头、在延长线上时没有）。`w` 是弹簧的角频率。
 */
function accelOf(m: Mover, w: number): Pt {
  const P = m.path;
  if (!P) return [w * w * (m.x.aim - m.x.x) - 2 * w * m.x.v, w * w * (m.y.aim - m.y.x) - 2 * w * m.y.v];
  const s = P.p.x;
  const [i, u] = locate(P.segs, s);
  const g = P.segs[i];
  const [kx, ky] = curveSlope(g.a, g.c1, g.c2, g.b, u);
  const k = Math.hypot(kx, ky);
  if (k <= 1e-9) return [0, 0];
  const t: Pt = [kx / k, ky / k];
  const along = P.len * (w * w * (P.p.aim - s) - 2 * w * P.p.v);
  if (s <= 0 || s >= 1) return [t[0] * along, t[1] * along];
  // 曲线参数每秒走多少：路长按 |切向| 摊到参数上。二阶导去掉切向那一份，乘它的平方，就是向心加速度。
  const ud = (P.len * P.p.v) / k;
  const [bx, by] = curveBend(g.a, g.c1, g.c2, g.b, u);
  const bt = bx * t[0] + by * t[1];
  return [t[0] * along + (bx - bt * t[0]) * ud * ud, t[1] * along + (by - bt * t[1]) * ud * ud];
}

/** 换成直线走：瞄准点放在让此刻加速度正好是 `a` 的地方，位置、速度、加速度都接得上，不急刹也不猛蹬。 */
function goStraight(m: Mover, a: Pt, w: number): void {
  m.path = null;
  m.x.aim = m.x.x + (a[0] + 2 * w * m.x.v) / (w * w);
  m.y.aim = m.y.x + (a[1] + 2 * w * m.y.v) / (w * w);
  // 前面几级在沿路走时没人管（位置由进度算），留着的是旧的：从这个瞄准点出发，加速度照样接上。
  m.x.pre.fill(m.x.aim);
  m.y.pre.fill(m.y.aim);
}

/**
 * 给一段定这一程怎么走（目标 lx、ly 已经量好）。`from`、`to` 是两页声明的拐角（data-corner），没有就走直线。
 * - 正在一条路上、这一程要回到这条路的起点（半路掉头）：同一条路倒着走，进度镜像过去，位置和速度接得上，
 *   瞄准点从此刻出发，就是先减速、停住、再沿原路回去。半路排版变过也一样：切过的路走过的那段还留着。掉头按页面认：路的起点就在
 *   要去的那一页（`there`）上，不按坐标认；那一页重新排过版、原来的起点挪了，差的那点交给 shiftEnd 挪过去。
 *   起点在半空的路（飞到一半另起的）不算，走下面「从此刻起新路」。
 * - 否则从此刻画出来的地方起一条新路。从静止起步的，路就是绕拐角的那条，进度也从静止起步：慢慢起步、中间快、
 *   到了减速（和直线走的那些同一根弹簧、同一个手感）；正在动、而且大体朝着新终点的，路的开头顺着此刻的速度，
 *   后半段照旧朝拐角，进度的速度按此刻的速率取，位置和速度接得上，瞄准点从此刻出发。
 * - 正在动、却背着新终点在走（飞到一半去了别处）：沿曲线走就得原速急转一个发夹弯，不像有质量的东西；
 *   交给直线的弹簧，先减速、停住、再折回去。
 */
function route(m: Mover, resting: boolean, fr: number, here: string, there: string, from?: string, to?: string): void {
  const w = 2 * Math.PI * fr;
  const b: Pt = [m.lx, m.ly];
  const old = m.path;
  const o = flyAim(m.lag, m.aimK);
  // 此刻的加速度：沿路走的按路算（x、y 两根弹簧这时由进度摆着，算不出来）。下面接手、换路都要从它接着。
  const acc = accelOf(m, w);
  m.hand = undefined;
  if (!resting) {
    // 半路被接手（见文件开头「半路被接手」）：位置和速度接着。横、竖、字号各一根弹簧，各看新目标在哪：在背后（掉头）就
    // 从此刻出发、立刻开始刹；还在前面（又去了别处、大体同向）就照原来的劲接着走，越过新目标的截掉。沿路走的那一程里
    // 横、竖两根的瞄准点没人管，按此刻的速度、加速度摆（cruise）。
    const sa = w * w * (m.s.aim - m.s.x) - 2 * w * m.s.v;
    m.hand = {
      x: handOver(m.x, m.lx, acc[0], fr, o, !!old),
      y: handOver(m.y, m.ly, acc[1], fr, o, !!old),
      s: handOver(m.s, m.ls, sa, fr, o, false),
    };
  }
  if (old && old.home === there) {
    const home = startOf(old);
    const p = new Spring(1 - old.p.x);
    p.v = -old.p.v;
    // 瞄准点从此刻的位置重新出发：不留「还想往原处去」的那股劲（见文件开头「半路被接手」）。
    p.aim = p.x;
    // 倒过来以后，起点是原来的终点：那是正在离开的这一页上量出来的位置。
    m.path = pathOf(backward(old.segs), p, here);
    const d: Pt = [b[0] - home[0], b[1] - home[1]];
    if (d[0] || d[1]) shiftEnd(m, m.path, d, w);
    return;
  }
  const a: Pt = [m.x.x, m.y.x];
  const c = corner(a, b, from, to);
  if (!c) {
    m.path = null;
    return;
  }
  const p = new Spring(0);
  if (resting) {
    // 从静止起步的不出手。
    const [c1, c2] = controls(a, b, c);
    m.path = pathOf([segOf(a, c1, c2, b)], p, here);
    return;
  }
  const v: Pt = [m.x.v, m.y.v];
  if (v[0] * (b[0] - a[0]) + v[1] * (b[1] - a[1]) < 0) {
    // 背着新终点在走：沿曲线就得原速急转发夹弯，交给直线的弹簧先刹住再折回。
    m.path = null;
    return;
  }
  // 正在动、朝着新终点：路的开头顺着此刻的速度，进度的速度 = 此刻的速率 / 全长，位置的速度就接上；
  // 进度照此刻沿路的加速度接着走（和上面直线接手一样，不急刹）。进度是新的一根，瞄准点各级按此刻速度摆：刚起步就被接手时，
  // 原来那股「正在加速」的劲会丢一截。现在没有元素声明拐角，走不到这里；用上时照 shiftEnd 的 carry 把原来的各级换过去
  // （原来走直线的，把横竖两根的各级投影到新路开头的方向上）。
  const [c1, c2] = controls(a, b, c, v, w);
  m.path = pathOf([segOf(a, c1, c2, b)], p, null);
  const L = m.path.len;
  const speed = Math.hypot(v[0], v[1]);
  const along = L > 0 && speed > 0 ? (acc[0] * v[0] + acc[1] * v[1]) / speed / L : 0;
  p.cruise(L > 0 ? speed / L : 0, along, fr, o);
  p.clip(1);
  m.hand = { ...m.hand, p: along };
}

/**
 * 半路被接手的一根弹簧（目标 `target`，此刻加速度 `a`，之后按频率 `fr`、瞄准点 `o` 走）。
 * - 新目标在背后（掉头）：瞄准点从此刻出发、立刻开始刹，不往原处冲。返回 undefined。
 * - 还在前面：瞄准点各级原样接着，它们就是「正往前去」的真实状态，连正在加速的那股劲都在（全从此刻出发的话，四级要穿过
 *   四级才转得过来，正在飞的东西会被拉住、几乎停下再重新加速；按此刻速度重摆的话，刚起步时那股劲又丢了）。越过新目标的
 *   那几级截到新目标，不照原来的劲冲过头再回来。`stale`：各级没人管（沿路走时横竖两根），按此刻速度、加速度摆。
 *   返回接手那一刻的加速度，频率倍数定下来以后按它摆瞄准点（keep）。
 */
function handOver(sp: Spring, target: number, a: number, fr: number, o: StepOptions, stale: boolean): number | undefined {
  if (sp.v * (target - sp.x) < 0) {
    sp.release(sp.v);
    return undefined;
  }
  if (stale) sp.cruise(sp.v, a, fr, o);
  sp.clip(target);
  return a;
}

/** 按频率 `fr`（已经乘上这一程最后的倍数）把一根接着走的弹簧的瞄准点摆到让此刻加速度正好是 `a` 的地方，越过 `target` 的截掉。 */
function aimAt(sp: Spring, a: number | undefined, target: number, fr: number): void {
  if (a === undefined) return;
  const w = 2 * Math.PI * fr;
  sp.aim = sp.x + (a + 2 * w * sp.v) / (w * w);
  sp.clip(target);
}

/**
 * 这一程的频率倍数定下来了（一个整体被半路接手时会放慢去等最晚的那部分）：接着走的那几根按最后的倍数摆瞄准点，
 * 接手那一刻的加速度才接得上。倍数没变就是原样（摆出来就是原来的瞄准点）。
 */
function keep(m: Mover, fr: number): void {
  const h = m.hand;
  m.hand = undefined;
  if (!h) return;
  if (m.path) aimAt(m.path.p, h.p, 1, fr);
  else {
    aimAt(m.x, h.x, m.lx, fr);
    aimAt(m.y, h.y, m.ly, fr);
  }
  aimAt(m.s, h.s, m.ls, fr);
}

/**
 * 正在一条路上，终点挪了 `d`（排版变了，或者掉头回到的那一页重排过）：在此刻把路切成两段，走过的那段原样留着
 * （掉头还能原路回去），只把最后一段的终点和第二个控制点挪 `d`。此刻的位置和走的方向不变，前面的路也只挪 `d` 这么多。
 * 全长变了，进度换算过去：走过的路长不变，速度和瞄准点按新旧全长的比例换，沿路的速率和加速度都不变。
 * 位置和速度接得上，但前面那段路的弯度会跟着变：字体到了这类几像素的 d 看不出来，整页重排那种大的 d 看得出路弯了一下。
 * 还在起点外面（带着速度冲出起点的延长线上）：不切，只挪终点，进度按全长比例换算，延长线上的位置不变。
 * 已经快到终点、没有剩下的路可切了，就交给直线的弹簧接着走（加速度照样接上）。
 */
function shiftEnd(m: Mover, P: Path, d: Pt, w: number): void {
  const s0 = P.p.x;
  if (1 - s0 < 1e-4) {
    goStraight(m, accelOf(m, w), w);
    return;
  }
  const moveEnd = (segs: Seg[]): Seg[] => {
    const last = segs[segs.length - 1];
    const out = segs.slice();
    out[out.length - 1] = segOf(last.a, last.c1, [last.c2[0] + d[0], last.c2[1] + d[1]], [last.b[0] + d[0], last.b[1] + d[1]]);
    return out;
  };
  // 瞄准点连同前面几级都按新旧全长的比例换过去（离此刻差多少进度，换成同样的路长）。
  const carry = (p: Spring, r: number): void => {
    p.v = P.p.v * r;
    p.aim = p.x + (P.p.aim - s0) * r;
    p.pre = P.p.pre.map((a) => p.x + (a - s0) * r);
  };
  if (s0 <= 0) {
    const p = new Spring(0);
    m.path = pathOf(moveEnd(P.segs), p, P.home);
    const r = m.path.len > 0 ? P.len / m.path.len : 0;
    p.x = s0 * r;
    carry(p, r);
    return;
  }
  const [i, u] = locate(P.segs, s0);
  const g = P.segs[i];
  const [left, right] = split(g.a, g.c1, g.c2, g.b, u);
  const segs = moveEnd([...P.segs.slice(0, i), segOf(...left), segOf(...right), ...P.segs.slice(i + 1)]);
  const walked = segs.slice(0, i + 1).reduce((n, q) => n + q.arc.len, 0);
  const p = new Spring(0);
  m.path = pathOf(segs, p, P.home);
  const r = m.path.len > 0 ? P.len / m.path.len : 0;
  p.x = m.path.len > 0 ? walked / m.path.len : 0;
  carry(p, r);
}

/** 排版可能变了（窗口变了、字体或晚到的样式表到了）：重新量目标，从此刻的样子接着画。 */
export function relayout(): void {
  const all = [...movers.values()].filter((m) => m.el.isConnected);
  if (!all.length) return;
  measureTargets(all);
  // 排版变了：终点那一头的相对排版、字号一点没变（只是整体挪了位置，比如样式表晚到）就接着用原来的走法，偏移只看
  // 相对的排版；变了一点（窗口拖宽了、滚动条出来，大标题的字号跟着宽度变了零点几像素）也并进弹簧，这一程按直线接着走（画出来的位置、
  // 速度不变）。字号差一点都不能留：进度到不了 1，偏移落定时归不了零，拿掉样式那一刻跳回去。
  for (const pl of new Set(reflows.values())) {
    const to = pl.parts.map((m): [number, number] => [m.lx, m.ly]);
    if (!sameEnds(pl.plan, to, pl.parts[0].ls, 0.25, 1e-3)) bake(pl);
  }
  const w0 = 2 * Math.PI * flyFreq();
  for (const m of all) {
    const w = w0 * m.pace;
    // 目标没变（字体到了、排版没动这一段）就照原路走；变了就只把路的后半段跟着挪。
    if (!m.path) continue;
    const end = endOf(m.path);
    const d: Pt = [m.lx - end[0], m.ly - end[1]];
    if (Math.abs(d[0]) > 1e-3 || Math.abs(d[1]) > 1e-3) shiftEnd(m, m.path, d, w);
  }
  paint(all);
}

if (typeof window !== "undefined") {
  addEventListener("resize", relayout);
  document.fonts?.addEventListener?.("loadingdone", relayout);
}

/**
 * 离开一页时是从哪一处走的：被点的那个链接，按「这一页上同一个地址的第几个链接」记。同一页重新排出来，链接的先后不变，
 * 后退回来时照它找回同一处。同一个东西在一页上有两处时（文章页上组目录里的下一篇、文末的「下一篇」），用户点的那一处飞，
 * 回来也落回那一处（来去同路）。
 */
export interface Via {
  href: string;
  nth: number;
}

/** `hrefs` 里第 `i` 个是同一个地址的第几个（从 0 数）。纯函数，测试用。 */
export function nthSame(hrefs: string[], i: number): number {
  let n = 0;
  for (let j = 0; j < i; j++) if (hrefs[j] === hrefs[i]) n++;
  return n;
}

/** 这一页内容里被点的链接 `a` 记成 Via；不在内容里的（顶栏上的）不记。 */
export function viaOf(main: HTMLElement, a: HTMLAnchorElement): Via | undefined {
  const links = [...main.querySelectorAll<HTMLAnchorElement>("a[href]")];
  const i = links.indexOf(a);
  return i < 0 ? undefined : { href: a.href, nth: nthSame(links.map((l) => l.href), i) };
}

/** 照 Via 在这一页内容里找回那个链接。 */
function viaIn(main: HTMLElement, via: Via | undefined): HTMLAnchorElement | null {
  if (!via) return null;
  return [...main.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((l) => l.href === via.href)[via.nth] ?? null;
}

export interface SwapOptions {
  /** 正在离开的这一页、要去的那一页（pageKey）。 */
  leaving: string;
  coming: string;
  /** 离开的这一页是从哪一处走的（这一下点的，或者前进后退时那一条历史记着的）：同一个东西有好几处时，先挑它。 */
  leftBy?: Via;
  /** 要去的那一页当初是从哪一处离开的（后退回去时那一条历史记着的）：同一个东西有好几处时，先落回它。 */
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
 * 而且排在最前面（用户点的那个东西飞过去）。只给下一次用；借了 10 秒还没换页（比如开在了新标签页）就作废。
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
  const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  return [head, document.documentElement.clientHeight];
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
 * 慢不慢半拍、属于哪个整体、拐角也照新这一处。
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
    m.corner = [m.corner?.[0], to.dataset.corner];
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
  if (lent && performance.now() - lent.at < 10_000) {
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
    // 拐角是两页各自声明的：属性换成新页面的之前先记下旧页面那一份。
    const bend: [string | undefined, string | undefined] = [el.dataset.corner, slot.dataset.corner];
    // 谁慢半拍由要去的那一页定：打开文章时标题后到，回列表时年份和月日后到（倒过来放，最后到的最先走）。
    const lag = slot.dataset.lag !== undefined;
    const whole = slot.dataset.whole;
    const got = parts.map((part, i) => {
      const g = capture(part, keys[i]);
      // 配上了对、作为同一个东西挪进新页面：从这一刻起它就是那一页上的它，不再是跟着同伴出现的那部分。
      companions.delete(g.mover);
      g.mover.corner = bend;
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

  // 2. 旧页面整块留在屏幕上原来的地方，原地淡掉。换栏目时它同时往要去的反方向让开。
  //    量到的位置带着它此刻横着挪的那一点（还在挪进来的一页又要离开）：放的时候扣掉，挪的那一点照旧由它的弹簧画。
  const side = moved.length ? 0 : Math.sign(opts.side ?? 0);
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

  // 3. 量好挪过来的东西最后排在哪、锁住它们所在的块（这样文档已经是最后的高度），再滚到新位置。
  //    拿回来的页面滚到让它留在屏幕上原来的地方。
  let list = moving.map((m) => m.mover);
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
      if (m.path) m.path = { ...m.path, segs: shifted(m.path.segs, [dx, dy]) };
    }
  }
  measureTargets(list);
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
  // 正文从标题底下卷开，只在标题变过去时（从列表那一行飞来、飞回去）：标题没变过去（去同一年的另一篇，只有年份配上了；
  // 标题不在画面上），卷开的原因不在屏幕上，正文就和标题一起升上来。
  const titled =
    moved.some((m) => newMain.contains(m) && m.closest("[data-unroll-from]")) || !!oldMain.querySelector("[data-unroll-from] [data-ghost]");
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
  // 这一程拆开的那部分（4½）：留在离开的那一页上，按此刻和同伴的相对位置贴着同伴走，随那一页淡掉。
  // 之后被打断（同伴又被接走）就走上面那段，跟着同伴一起掉头。
  for (const { part, key, mate, whole } of leavers) {
    // 上面已经跟着同伴掉头的（上一程在同伴旁边淡出来、飞到一半又后退）：交给上面那段，不再当一个停着的重算一遍。
    if (moving.some((g) => g.mover.el === part)) continue;
    const { mover: m } = capture(part, key);
    m.corner = null;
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
        got.mover.corner = null;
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
        // 同伴正沿路走（横竖两根的瞄准点没人管）：按同伴此刻的速度、加速度摆（cruise）。这一程的频率倍数、瞄准点倍数、
        // 慢不慢半拍也照抄：同一个瞄准点按不同的角频率读，加速度就不一样，开头几帧会和同伴拉开再合上。
        [m.pace, m.aimK, m.lag] = [mate.pace, mate.aimK, mate.lag];
        const w = 2 * Math.PI * flyFreq() * mate.pace;
        const acc = mate.path ? accelOf(mate, w) : null;
        ([[m.x, mate.x, m.lx - mate.lx, 0], [m.y, mate.y, m.ly - mate.ly, 1]] as const).forEach(([sp, of, d, k]) => {
          sp.x = of.x + d;
          sp.v = of.v;
          sp.aim = of.aim + d;
          sp.pre = of.pre.map((q) => q + d);
          if (acc) sp.cruise(of.v, acc[k], flyFreq() * mate.pace, flyAim(mate.lag, mate.aimK));
        });
        m.s.hold(m.ls);
        companions.set(m, { mate, rx: m.lx - mate.lx, ry: m.ly - mate.ly });
      }
      moving.push(...fresh.map(({ mover, resting }) => ({ mover, resting })));
      list.push(...fresh.map((g) => g.mover));
    }
  }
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
  // 先定每一段这一程怎么走（路线）：从静止起步的先按平常的手感，半路被接手的在 route 里接手，下面再按整体调。
  const now = performance.now();
  for (const { mover, resting } of moving) {
    // 从静止起步的不出手：弹簧从静止追目标，瞄准点低通，起步慢、中间快、快到了减速，像真的有质量的东西，
    // 看得清它从哪来、到哪去（按下那一帧的「收到了」由按下的样子给，不靠这里抢第一帧）。正在动的保留此刻的速度。
    // 从静止起步的记下这一刻：它的第一帧只算这以后过去的时间（上一程还在飞、循环一直在跑时，上一帧到这一帧隔着换页那一大段活）。
    if (resting) [mover.pace, mover.aimK, mover.born] = [1, 1, now];
    route(mover, resting, fr * mover.pace, opts.leaving, opts.coming, mover.corner?.[0], mover.corner?.[1]);
  }
  // 再按整体调（路线定了，路长按真的路算：走曲线的按路长，走直线的按直线距离）。
  const left = (m: Mover): number => (m.path ? (1 - m.path.p.x) * m.path.len : Math.hypot(m.lx - m.x.x, m.ly - m.y.x));
  for (const ms of wholes.values()) {
    // 一个整体的各部分慢不慢半拍是一样的（同一页给的 data-lag），瞄准点按这一程的取。
    const aim = flyAim(ms[0].mover.lag);
    if (ms.some((g) => !g.resting)) {
      // 有部分半路被接手：各部分按平常的手感（频率、瞄准点都是平常的）从此刻往下推，最晚停住的那一刻当共同的停住
      // 时刻；别的放慢去等它（正在飞的最多慢到 slack 倍，从静止起步的只放慢）。谁都不加速。
      for (const { mover: m } of ms) [m.pace, m.aimK] = [1, 1];
      const own = ms.map(({ mover: m, resting }) => (resting ? settleTime(left(m), fr, aim, ROUTE.still) : stopOf(m, fr, aim, ROUTE.still)));
      const stop = Math.max(...own);
      ms.forEach(({ mover: m, resting }, i) => {
        if (own[i] >= stop - 1 / 240) return;
        m.pace = resting ? paceTo(left(m), stop, ROUTE.still, fr, aim, 1) : slowTo(m, stop, fr, aim, ROUTE.still, ROUTE.slack);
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
  // 标题换行的走法（见文件开头）：一个标题的各段一起规划。这一程拆开了的不管（它们已经放回去了）。
  for (const p of pairs) if (!undone.has(p) && p.movers.length > 1) replan(p.movers, p.resting);
  paint(list);
  run(tick);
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
  // 卷开：标题变过去（从那一行飞来、飞回）时，正文跟着标题从它底下卷开，回去时卷回去。
  // 去文章页：标题慢半拍，卷开也跟着慢半拍（同一个手感，进度和标题一样）；回列表：标题先走，正文跟着先卷回去。
  if (titled) {
    roll(oldMain, 0, false);
    roll(newMain, 1, true);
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

/** 每一页自己的透明度此刻由谁管（appear 的那根弹簧）：换了人，原来那个下一帧就退出，不会两个一起写。 */
const showing = new WeakMap<HTMLElement, Spring>();

/** 拿回来的一页（或者换栏目整页进来的一页）：透明度从此刻（连同速度）接着变到 1。 */
function appear(main: HTMLElement, o: Spring): void {
  showing.set(main, o);
  run((dt) => {
    if (showing.get(main) !== o) return false;
    o.step(1, ROUTE.leave * boost(), dt, { aim: 0 });
    if (o.settled(1, 0.002)) {
      main.style.removeProperty("opacity");
      showing.delete(main);
      return false;
    }
    main.style.opacity = String(Math.min(Math.max(o.x, 0), 1));
    return true;
  });
}

/** 一页里要卷开的东西：进度 p（0 是全卷着，1 是全展开）是一根弹簧，和标题同一个手感。 */
interface Roll {
  p: Spring;
  goal: number;
  /** 跟着慢半拍的标题（瞄准点多 ROUTE.lag）。 */
  lagged: boolean;
  els: HTMLElement[];
  /**
   * 整块一起出来的（data-unroll="whole"，文章左边回列表的 ‹ 和轴）：不是一截一截从上往下露，而是整块一起浮上来
   * （淡入、从下面 ROUTE.rise 升上来），‹ 和轴从头到尾是一个东西。它和正文同时出来，只是晚出发一点、慢一点：
   * 进度 q 追着正文的进度 p 走（同一个手感）。刚点进来是要读，回列表、跳到哪一节都不急。卷回去时直接回 0，和正文一起走。
   */
  whole: HTMLElement[];
  q: Spring;
  /** 这一程从静止起步的那一刻，第一帧用过就拿掉（同 Mover.born）。 */
  born?: number;
}

const rolls = new WeakMap<HTMLElement, Roll>();
const rolling = new Set<HTMLElement>();

/**
 * 卷开那条边在哪（像素，从这块的顶上量）：从这块在屏幕上看得见的那一段的上沿起（这块的顶在屏幕上面时，
 * 就是屏幕的顶），往下进度 `p` 乘上要卷开的高度（看得见的那一段，加上软边）。页面已经滚到一半时（前进到
 * 文章中间）也是从屏幕顶上往下卷，不会整个卷开过程都在屏幕外面、最后一下全冒出来。纯函数，测试用。
 */
export function rollEdge(p: number, top: number, height: number, viewport: number, soft: number): number {
  const from = Math.min(Math.max(0, -top), height);
  const reach = Math.max(0, Math.min(height - from, viewport - Math.max(top, 0))) + soft;
  return from + Math.min(Math.max(p, 0), 1) * reach;
}

/** 按进度画：卷开的边以上看得见，往下 soft 像素渐隐。全展开了就把遮罩拿掉。 */
function paintRoll(r: Roll): void {
  paintEls(r.els, r.p, r.goal);
  const done = r.goal === 1 && r.q.settled(1, 0.001);
  const q = Math.min(Math.max(r.q.x, 0), 1);
  for (const el of r.whole) {
    if (done) {
      el.style.removeProperty("opacity");
      el.style.removeProperty("translate");
      continue;
    }
    el.style.opacity = q.toFixed(3);
    el.style.translate = `0 ${(ROUTE.rise * (1 - q)).toFixed(2)}px`;
  }
}

function paintEls(els: HTMLElement[], p: Spring, goal: number): void {
  const open = goal === 1 && p.settled(1, 0.001);
  for (const el of els) {
    if (open) {
      el.style.removeProperty("mask-image");
      el.style.removeProperty("-webkit-mask-image");
      continue;
    }
    const top = el.getBoundingClientRect().top;
    const edge = rollEdge(p.x, top, el.offsetHeight, innerHeight, UNROLL.soft);
    const m = `linear-gradient(to bottom, #000 ${Math.max(0, edge - UNROLL.soft).toFixed(1)}px, transparent ${edge.toFixed(1)}px)`;
    el.style.setProperty("mask-image", m);
    el.style.setProperty("-webkit-mask-image", m);
  }
}

const rollTick = (dt: number): boolean => {
  const f = feel();
  for (const main of rolling) {
    const r = rolls.get(main);
    if (!r || !main.isConnected) {
      rolling.delete(main);
      continue;
    }
    // 正文的进度和标题同一个手感（FLY）；‹ 和轴的进度 q 追着它走，追的这一下用全站平常的手感，只晚一点、慢一点。
    const d = r.born === undefined ? dt : since(r.born, dt);
    r.born = undefined;
    r.p.step(r.goal, flyFreq(), d, flyAim(r.lagged));
    r.q.step(r.goal === 1 ? r.p.x : 0, f.move * boost(), d, { aim: f.aim / boost() });
    paintRoll(r);
    if (r.p.settled(r.goal, 0.001) && r.q.settled(r.goal, 0.001)) rolling.delete(main);
  }
  return rolling.size > 0;
};

/**
 * 这一页里标了 data-unroll 的东西卷向 `goal`（1 展开、0 卷回去）。第一次从全卷着起步（不出手，起步慢、中间快、
 * 快到了减速，和标题一样）；正在卷的半路被接手，从此刻的进度和速度掉头，瞄准点从此刻出发。当场先画一遍，
 * 不让新页面先露出全文再被盖上。
 */
function roll(main: HTMLElement, goal: number, lagged: boolean): void {
  let r = rolls.get(main);
  // 不在卷的（新的一页、早卷完了停着的）是从静止起步：记下这一刻（见 Mover.born）。
  const born = rolling.has(main) ? undefined : performance.now();
  if (!r) {
    const all = [...main.querySelectorAll<HTMLElement>("[data-unroll]")];
    if (!all.length) return;
    const whole = all.filter((el) => el.dataset.unroll === "whole");
    const els = all.filter((el) => !whole.includes(el));
    r = { p: new Spring(1 - goal), goal, lagged, els, whole, q: new Spring(1 - goal) };
    rolls.set(main, r);
  } else {
    r.p.release(r.p.v);
    r.q.release(r.q.v);
    r.goal = goal;
    r.lagged = lagged;
  }
  r.born = born;
  paintRoll(r);
  rolling.add(main);
  run(rollTick);
}

/**
 * 升上来：淡入，同时从下面升上来。行内的东西（不能 translate，也不该变成行内块挡住 Ctrl F）只淡入。
 * 透明度和离开的那一页用同一个快慢、出手起步：离开的是 (1 + ωt)e^(-ωt)，进来的是 1 - e^(-ωt)，
 * 两边加起来任何时刻都不少于 1，交接的时候页面不会空一下。
 */
function enter(el: HTMLElement): void {
  const rise = getComputedStyle(el).display !== "inline";
  const o = new Spring(0);
  o.launch(1, ROUTE.leave * boost());
  const y = new Spring(rise ? ROUTE.rise : 0);
  el.style.opacity = "0";
  if (rise) el.style.translate = `0 ${ROUTE.rise}px`;
  run((dt) => {
    const f = feel();
    o.step(1, ROUTE.leave * boost(), dt, { aim: 0 });
    y.step(0, f.move * boost(), dt, { aim: f.aim / boost() });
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
