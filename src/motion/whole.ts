// 一个整体（比如一串日期里的年份和月日）的各部分怎么看着同时动起来、同时停住；半路被接手的弹簧怎么接着走。
// 都是给输入看输出：只动传进来的弹簧，不碰页面。换页的引擎（src/motion/morph/）和文章里的日期舞台
// （src/demos/date-stage/element.ts，它演的就是「和网站现在一样」）用同一份，站里的走法改了，舞台跟着变。
//
// 看着同时出发、同时到：一个整体的各部分路长不一样。同一个手感下，路长的一起步位移就大、先看得出在动；路短的先只剩下
// 几像素、先看着到了。所以路短的那部分调两个旋钮：瞄准点跟得快一点，起步干脆；频率低一点，收尾慢。让各部分
// 「动了超过 1 像素」和「剩下不到 1 像素」的那两刻都相同。这两刻按真的弹簧（连瞄准点的低通一起）一步步算，不用闭式解。
//
// 半路被接手（掉头、又去了别处）：位置和速度原样接着。新目标在背后（掉头）时瞄准点从此刻的位置重新出发：瞄准点是落后于
// 目标、还在往原目标走的那个点，留着它，掉头以后弹簧还会把东西往原处拉一阵，看着刹不住。新目标还在前面就不刹：瞄准点各级
// 原样接着，越过新目标的那几级截到新目标。一个整体被接手后会重定频率倍数，定完再按最后的倍数摆瞄准点，接手那一刻的
// 加速度接得上。按各部分此刻的状态往下推，按平常手感最晚停住的那部分不变，别的放慢去等它。

import { Spring, SUB, type StepOptions } from "./spring.ts";

/** 瞄准点的时间常数各级都乘 `k`。 */
function scaled(o: StepOptions, k: number): StepOptions {
  return { ...o, aim: (o.aim ?? 0) * k, lead: (o.lead ?? 0) * k };
}

/**
 * 从静止起步、路长 `d` 的东西，用频率 `freq`、瞄准点 `o` 的弹簧走，多久以后只剩不到 `still` 像素（秒）。
 * 按真的弹簧一小步一小步算，最后一步里按剩下的像素插值。
 */
export function settleTime(d: number, freq: number, o: StepOptions, still: number): number {
  if (d <= still) return 0;
  const s = new Spring(0);
  const h = SUB;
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
 * 倍数在 0.05 到 `max` 之间二分。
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

/** 从静止起步、路长 `d` 的东西多久以后动了超过 `still` 像素（秒）。和 settleTime 一样一步步算。 */
export function startTime(d: number, freq: number, o: StepOptions, still: number): number {
  if (d <= still) return 0;
  const s = new Spring(0);
  const h = SUB;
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
 * 秒，够不着就停在那儿（尽量接近）。路最长的、只剩不到 `still` 的不用调。二分着找。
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

/**
 * 半路被接手的一根弹簧（目标 `target`，此刻加速度 `a`：要在接手之前读好，Spring.accel）。
 * - 新目标在背后（掉头）：瞄准点从此刻出发、立刻开始刹，不往原处冲。返回 undefined。
 * - 还在前面：瞄准点各级原样接着，它们就是「正往前去」的真实状态，连正在加速的那股劲都在（全从此刻出发的话，四级要穿过
 *   四级才转得过来，正在飞的东西会被拉住、几乎停下再重新加速；把各级摆成「按此刻的速度一直匀速走着」的样子的话，
 *   刚起步时那股劲又丢了）。越过新目标的那几级截到新目标，不照原来的劲冲过头再回来。返回接手那一刻的加速度，
 *   频率倍数定下来以后按它摆瞄准点（aimAt）。
 */
export function handOver(sp: Spring, target: number, a: number): number | undefined {
  if (sp.v * (target - sp.x) < 0) {
    sp.release(sp.v);
    return undefined;
  }
  sp.clip(target);
  return a;
}

/** 终点差这么多（像素，字号也按它）才算挪了。 */
const MOVED = 0.01;

/**
 * 终点从 `from` 挪到了 `to`（排版变了，去的还是同一处）。没挪的不碰：瞄准点各级就是这根弹簧此刻的真实状态，
 * 掉了头还在靠惯性往外滑的那几帧，往回拉的劲全在它们身上。挪了的：新终点和原来的终点还在此刻位置的同一边（没被越过）
 * 就照原来的劲接着走，越过新终点的那几级截到新终点，不然会照原来的劲冲过去再回来；新终点挪到了身后（东西已经越过了它）
 * 才从此刻出发往回走。越没越过看位置，不看瞄准点：瞄准点落在身后只说明此刻刹得急（别处按加速度摆它时会这样），
 * 前面几级还朝着终点，那时从此刻出发会把正在走的劲扔掉。
 */
export function moveEnd(sp: Spring, from: number, to: number): void {
  if (Math.abs(to - from) < MOVED) return;
  if ((from - sp.x) * (to - sp.x) >= 0) sp.clip(to);
  else sp.release(sp.v);
}

/** 按频率 `fr`（已经乘上这一程最后的倍数）把一根接着走的弹簧的瞄准点摆到让此刻加速度正好是 `a` 的地方，越过 `target` 的截掉。 */
export function aimAt(sp: Spring, a: number | undefined, target: number, fr: number): void {
  if (a === undefined) return;
  sp.aimFor(a, 2 * Math.PI * fr);
  sp.clip(target);
}

/** 正在走直线的一段：横、竖各一根弹簧，各自的终点，半路被接手时记下的加速度（handOver 给的；掉头的那根没有）。 */
export interface Flying {
  x: Spring;
  y: Spring;
  tx: number;
  ty: number;
  hand?: { x?: number; y?: number };
}

/**
 * 正在动的这一段，照它此刻的状态（位置、速度、瞄准点连同前面几级）用频率 `fr`、瞄准点 `o` 往下走，多久以后只剩不到
 * `still` 像素（秒）。用弹簧的副本算，不动它本身。半路被接手、接着走的那几根，副本先用 aimAt 按这个频率摆好瞄准点，
 * 推出来的才是真的会走的样子。
 */
export function stopOf(f: Flying, fr: number, o: StepOptions, still: number): number {
  const h = SUB;
  const x = f.x.clone();
  const y = f.y.clone();
  aimAt(x, f.hand?.x, f.tx, fr);
  aimAt(y, f.hand?.y, f.ty, fr);
  for (let t = 0; t < 10; t += h) {
    if (Math.hypot(f.tx - x.x, f.ty - y.x) < still) return t;
    x.step(f.tx, fr, h, o);
    y.step(f.ty, fr, h, o);
  }
  return 10;
}

/** 正在动的这一段，频率乘多少（`least` 到 1 之间）才在 `stop` 秒时只剩不到 `still` 像素；够不着就停在 `least`。 */
export function slowTo(f: Flying, stop: number, fr: number, o: StepOptions, still: number, least: number): number {
  if (stopOf(f, fr * least, o, still) <= stop) return least;
  let lo = least;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (stopOf(f, fr * mid, o, still) > stop) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
