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
// 都走直线：横、竖、字号各一根弹簧。两页里它和旁边东西的相对位置变了、走直线会从旁边那个东西身上斜切过去，也不绕。
// 月日也不绕着标题右上角走（沿贝塞尔曲线）：动作很快，绕路只会多走一大段，和走直线的年份看着不像一起的。
//
// 手感：飞的东西都用 feel.ts 的 FLY（瞄准点过四级低通，速度曲线是钟形：起步慢、中间快、快到了减速），不用全站那根
// 一下冲到最快的；从静止起步、看得清从哪到哪。
//
// 慢半拍：一起动的东西如果节奏一模一样，看着就是一组。要去的那一页给后到的那组标 data-lag，它的瞄准点跟得慢一点
// （同一个频率，最外面那一级多 feel.ts 的 ROUTE.lag），起步晚、到得晚。打开文章时年份和月日一起先拼好、标题后到；回列表时倒过来。
//
// 半路被接手（掉头、又去了别处）：位置和速度原样接着。掉头（新目标在背后）时瞄准点从此刻的位置重新出发（和松手一样）。
// 瞄准点是落后于目标、还在往原目标走的那个点；留着它，掉头以后弹簧还会把东西往原处拉一阵，看着刹不住、冲出去一大截再回来
// （打开第 5 帧就返回时，月日要多冲 100 多像素）。真实的东西被叫回来的那一刻就开始刹，只靠惯性滑出去一点。
// 新目标还在前面（又去了别处、大体同向）就不刹：瞄准点各级原样接着（它们就是「正往前去」的真实状态，连正在加速的劲都在），
// 越过新目标的那几级截到新目标，不冲过头再回来（瞄准点有四级，全从此刻出发的话正在快飞的东西会被拉住、几乎停下再重新加速）。
// 横、竖、字号三根弹簧各看各的。一个整体被接手后会重定频率倍数，定完再按最后的倍数摆瞄准点，接手那一刻的加速度接得上。
//
// 正在飞的时候排版变了（窗口变了、字体或晚到的样式表到了）、终点挪了：重新量目标，弹簧从此刻的位置和速度接着追
// （relayout）。
//
// 两页里哪两个是同一个东西、怎么配对、一个整体怎么看着同时出发同时到、两头都看得见才飞，在 swap.ts 开头。

import { flyAim, flyFreq } from "../feel.ts";
import { since } from "../loop.ts";
import { planReflow, reflowOffsets, reflowProgress, sameEnds, type Reflow } from "../reflow.ts";
import { Spring } from "../spring.ts";
import { aimAt, handOver, moveEnd, type Flying } from "../whole.ts";

export interface Mover {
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
   * 按最终的倍数把瞄准点摆好，加速度才接得上（见 keep）。
   */
  hand?: { x?: number; y?: number; s?: number };
}

/** 正在动的每一段，按「data-morph 的值 + 第几段」认。 */
export const movers = new Map<string, Mover>();
/**
 * 跟着同伴一起出现的那部分（一个整体里这一页新有的，比如同一年换篇时新的月日）：它的同伴是谁，它的目标比同伴的目标
 * 偏了多少。下一程同伴被接走、它还留在离开的那一页上时，跟着同伴一起掉头（见 swap.ts 的 morphSwap）。
 */
export const companions = new Map<Mover, { mate: Mover; rx: number; ry: number }>();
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

/** 会动的那几段：切过段的是每一段，没切的就是它自己。 */
export function partsOf(el: HTMLElement): HTMLElement[] {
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
export function capture(el: HTMLElement, key: string): { mover: Mover; resting: boolean } {
  const m = movers.get(key);
  if (m && m.el === el) return { mover: m, resting: false };
  if (m) {
    release(m);
    movers.delete(key);
  }
  // 同一个节点正在按别的名字飞（一串日期里跟着同伴出现的那部分按同伴认，见 swap.ts 的 besideKey）：换成这个名字接着飞，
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
export function measureTargets(ms: Mover[]): void {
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
export function paint(ms: Mover[]): void {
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
export function release(m: Mover): void {
  reflows.delete(m);
  m.dx = m.dy = 0;
  for (const p of ["position", "font-size", "left", "top"]) m.el.style.removeProperty(p);
  m.el.removeAttribute("data-flying");
  const box = m.box;
  if (box && ![...movers.values()].some((o) => o !== m && o.box === box)) unlock(box);
}

export const tick = (dt: number): boolean => {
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
    // 这一帧才从静止起步的：只算起步以后过去的时间（见 swap.ts 的 morphSwap）。
    const d = m.born === undefined ? dt : since(m.born, dt);
    m.born = undefined;
    m.x.step(m.lx, frm, d, aim);
    m.y.step(m.ly, frm, d, aim);
    const there = m.x.settled(m.lx, 0.05) && m.y.settled(m.ly, 0.05);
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
 * 偏移对进度的变化率在此刻前后各取一点算。整根弹簧（连同瞄准点前面几级）先平移这么多，瞄准点再摆在
 * 让此刻的加速度正好是原来画出来的那么多的地方；前面几级照旧往终点去，不往没偏移的地方拉。
 */
function bake(pl: Planned): void {
  const R = pl.plan;
  const s = pl.parts[0].s;
  const span = R.to.s - R.from.s;
  const q = reflowProgress(R, s.x);
  const w = 2 * Math.PI * flyFreq() * pl.parts[0].pace;
  const qv = s.v / span;
  const qa = s.accel(w) / span;
  const e = 1e-3;
  const [lo, mid, hi] = [reflowOffsets(R, q - e), reflowOffsets(R, q), reflowOffsets(R, q + e)];
  pl.parts.forEach((m, i) => {
    [m.x, m.y].forEach((sp, k) => {
      const d1 = (hi[i][k] - lo[i][k]) / (2 * e);
      const d2 = (hi[i][k] - 2 * mid[i][k] + lo[i][k]) / (e * e);
      const a = sp.accel(w) + d2 * qv * qv + d1 * qa;
      sp.shift(mid[i][k]);
      sp.v += d1 * qv;
      sp.aimFor(a, w);
    });
    m.dx = m.dy = 0;
    reflows.delete(m);
  });
}

/**
 * 一个标题这一程怎么换行（见文件开头）。正在按一份走法走、这一程要去的是它的起点或终点（掉头，或者掉头后又往前）：
 * 接着用，同一条路。别的：旧的并进弹簧；各段都从静止起步、都走直线，就按两头的排版规划一份新的。
 */
export function replan(ms: Mover[], resting: boolean): void {
  const old = reflows.get(ms[0]);
  if (old) {
    const same = old.parts.length === ms.length && old.parts.every((m, i) => m === ms[i]);
    if (same && sameEnds(old.plan, ms.map((m): [number, number] => [m.lx, m.ly]), ms[0].ls)) return;
    bake(old);
  }
  if (!resting || ms.length < 2 || ms.some((m) => reflows.has(m))) return;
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

/**
 * 给一段定这一程怎么接着走（目标 lx、ly、ls 已经量好）。从静止起步的不用管。半路被接手的（见文件开头「半路被接手」）：
 * 位置和速度接着，横、竖、字号各一根弹簧，各看新目标在哪：在背后（掉头）就从此刻出发、立刻开始刹；还在前面
 * （又去了别处、大体同向）就照原来的劲接着走，越过新目标的截掉。`fr` 是它这一程的频率。
 */
export function takeOver(m: Mover, resting: boolean, fr: number): void {
  m.hand = undefined;
  if (resting) return;
  const w = 2 * Math.PI * fr;
  // 三根弹簧此刻的加速度都在接手之前读好：接手会挪瞄准点。
  const ax = m.x.accel(w);
  const ay = m.y.accel(w);
  const as = m.s.accel(w);
  m.hand = { x: handOver(m.x, m.lx, ax), y: handOver(m.y, m.ly, ay), s: handOver(m.s, m.ls, as) };
}

/** 这一段的横、竖两根弹簧和它们的终点：往下推它多久停住（whole.ts 的 stopOf、slowTo）用。 */
export const flying = (m: Mover): Flying => ({ x: m.x, y: m.y, tx: m.lx, ty: m.ly, hand: m.hand });

/**
 * 这一程的频率倍数定下来了（一个整体被半路接手时会放慢去等最晚的那部分）：接着走的那几根按最后的倍数摆瞄准点，
 * 接手那一刻的加速度才接得上。倍数没变就是原样（摆出来就是原来的瞄准点）。
 */
export function keep(m: Mover, fr: number): void {
  const h = m.hand;
  m.hand = undefined;
  if (!h) return;
  aimAt(m.x, h.x, m.lx, fr);
  aimAt(m.y, h.y, m.ly, fr);
  aimAt(m.s, h.s, m.ls, fr);
}

/** 排版可能变了（窗口变了、字体或晚到的样式表到了）：重新量目标，从此刻的样子接着画。 */
export function relayout(): void {
  const all = [...movers.values()].filter((m) => m.el.isConnected);
  if (!all.length) return;
  const was = all.map((m): [number, number, number] => [m.lx, m.ly, m.ls]);
  measureTargets(all);
  // 排版变了：终点那一头的相对排版、字号一点没变（只是整体挪了位置，比如样式表晚到）就接着用原来的走法，偏移只看
  // 相对的排版；变了一点（窗口拖宽了、滚动条出来，大标题的字号跟着宽度变了零点几像素）也并进弹簧，这一程按直线接着走（画出来的位置、
  // 速度不变）。字号差一点都不能留：进度到不了 1，偏移落定时归不了零，拿掉样式那一刻跳回去。
  for (const pl of new Set(reflows.values())) {
    const to = pl.parts.map((m): [number, number] => [m.lx, m.ly]);
    if (!sameEnds(pl.plan, to, pl.parts[0].ls, 0.25, 1e-3)) bake(pl);
  }
  // 终点真的挪了的那几根弹簧：瞄准点里越过新终点的那几级截到新终点（飞到后半程终点挪近十来像素，不截会照原来的劲
  // 冲过去几像素到十几像素、多走十来帧）。终点没动的不碰（whole.ts 的 moveEnd）。
  all.forEach((m, i) => {
    moveEnd(m.x, was[i][0], m.lx);
    moveEnd(m.y, was[i][1], m.ly);
    moveEnd(m.s, was[i][2], m.ls);
  });
  paint(all);
}

if (typeof window !== "undefined") {
  addEventListener("resize", relayout);
  document.fonts?.addEventListener?.("loadingdone", relayout);
}
