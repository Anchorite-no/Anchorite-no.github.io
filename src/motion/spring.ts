// 弹簧：位置追目标，带速度。默认临界阻尼：到了就停，不冲过头。
//
// 只有一个旋钮：频率（赫兹，越大越快）。阻尼比默认钉死在 1；只有按钮那么大的东西落定那一下可以小于 1。
//
// 目标随时可以跳。弹簧追的不是目标本身，而是目标过一级低通以后的「瞄准点」：光是弹簧的话速度连续，
// 但目标一跳，加速度就跟着跳（远距离起步会猛地一蹬）；瞄准点是连续的，所以加速度也连续。
//
// 瞄准点也可以过好几级低通（stages）。从静止起步时，速度曲线的形状由这几级加上弹簧自己的两级定：只有一级时一下冲到
// 最快、再拖一条长长的减速尾巴；级数越多、各级越接近一样快，越像钟形，起步慢、中间快、快到了减速，加速和减速的时长越接近。
// 还是线性的：同一程里一起走的东西任何时刻都走到同样几成。

/** 瞄准点的时间常数，秒。 */
const AIM = 0.05;

/** 子步长：大 dt（卡了一帧）时分几步积分，不会炸。 */
export const SUB = 1 / 240;

/** 时间轴最多压短这么多倍（悬停跟着指针最快快这么多）。 */
export const MAX_PACE = 24;

const TAU = Math.PI * 2;

export interface StepOptions {
  /** 阻尼比。1 是临界阻尼，不过冲；小于 1 会冲过头一点再回来。 */
  zeta?: number;
  /** 瞄准点的时间常数（秒）；0 是直接追目标。好几级时每一级都是它。 */
  aim?: number;
  /** 瞄准点过几级低通（默认 1）。 */
  stages?: number;
  /** 最外面（离目标最近）那一级多加的时间常数（秒）：慢半拍，起步晚、到得晚，形状不变多少。 */
  lead?: number;
  /** 整个时间轴压短几倍（1 到 MAX_PACE）。只改系数，不碰此刻的位置、速度和瞄准点。 */
  pace?: number;
}

export class Spring {
  x: number;
  v: number;
  /** 弹簧直接追的那一级瞄准点。 */
  aim: number;
  /** 瞄准点过好几级低通时，它前面的那几级（从离目标最近的一级起）；只有一级时是空的。 */
  pre: number[];

  constructor(x = 0) {
    this.x = x;
    this.v = 0;
    this.aim = x;
    this.pre = [];
  }

  /** 往目标走 `dt` 秒。改目标就是下一次换一个 `target` 传进来：位置、速度、瞄准点原样接着走。 */
  step(target: number, freq: number, dt: number, o: StepOptions = {}): void {
    const zeta = o.zeta ?? 1;
    const tau = o.aim ?? AIM;
    const lead = o.lead ?? 0;
    const pace = Math.min(Math.max(o.pace ?? 1, 1), MAX_PACE);
    const w = TAU * freq * pace;
    const sub = Math.min(SUB, 0.5 / Math.max(w, 1e-3));
    const n = Math.min(Math.max(Math.ceil(dt / sub), 1), 64 * Math.ceil(pace));
    const h = dt / n;
    const ease = (t: number) => (t > 0 ? 1 - Math.exp((-h * pace) / t) : 1);
    const follow = ease(tau);
    const first = ease(tau + lead);
    const k = w * w;
    const c = 2 * zeta * w;
    // 级数变了：多出来的几级停在此刻的瞄准点上（从这里出发），少了的扔掉。
    const ahead = Math.max(Math.round(o.stages ?? 1), 1) - 1;
    const pre = this.pre;
    while (pre.length < ahead) pre.push(this.aim);
    pre.length = ahead;
    let { x, v, aim } = this;
    for (let i = 0; i < n; i++) {
      let src = target;
      for (let j = 0; j < ahead; j++) {
        pre[j] += (src - pre[j]) * (j === 0 ? first : follow);
        src = pre[j];
      }
      aim += (src - aim) * (ahead ? follow : first);
      v += (k * (aim - x) - c * v) * h;
      x += v * h;
    }
    this.x = x;
    this.v = v;
    this.aim = aim;
  }

  /** 一模一样的一根（往下推着算，不动它本身）。 */
  clone(): Spring {
    const s = new Spring(this.x);
    s.v = this.v;
    s.aim = this.aim;
    s.pre = this.pre.slice();
    return s;
  }

  /**
   * 出手：瞄准点直接跳到目标，速度是离目标的距离乘角频率。临界阻尼的弹簧这样起步，离目标的距离就是
   * 纯粹的指数衰减：一起步最快，越走越慢，不冲过头。用在要同一帧就看得见变化的地方（按下、悬停的 CSS 曲线，
   * 换页透明度的交接）。空间上的大段移动（换页时标题、日期飞过去）不用它：从静止起步，起步慢、中间快、到了减速，
   * 看得清。正在动的时候改目标不要用它，那会丢掉此刻的速度。
   */
  launch(target: number, freq: number): void {
    this.aim = target;
    this.pre.fill(target);
    this.v = TAU * freq * (target - this.x);
  }

  /** 手拿着：位置就是手给的位置（一比一直接操纵，不是动画）。 */
  hold(x: number): void {
    this.x = x;
    this.v = 0;
    this.aim = x;
    this.pre.fill(x);
  }

  /** 松手：手的速度交给弹簧，瞄准点（连同前面几级）从此刻的位置出发去追目标。 */
  release(v: number): void {
    this.v = v;
    this.aim = this.x;
    this.pre.fill(this.x);
  }

  /**
   * 接着走：正以速度 `v`、加速度 `a` 动着、瞄准点前面几级却没人管（比如一直由别处摆着位置）的东西换了目标、新目标大体
   * 还在前面。瞄准点摆在让此刻加速度正好是 `a` 的地方，前面几级摆成「按这个速度一直匀速走着」时的样子（每一级比后一级
   * 往前 时间常数 × v）：位置、速度、加速度都接得上。各级本来就在跟着走的，原样接着更好（连「正在加速」的那股劲也在），
   * 不用它。摆出来的可能越过新目标，接着要 clip。`freq`、`o` 是之后 step 要用的。
   * 掉头（新目标在背后）用 release：瞄准点从此刻出发，立刻开始刹车，不往原处冲。
   */
  cruise(v: number, a: number, freq: number, o: StepOptions = {}): void {
    const w = TAU * freq * Math.min(Math.max(o.pace ?? 1, 1), MAX_PACE);
    const tau = o.aim ?? AIM;
    const ahead = Math.max(Math.round(o.stages ?? 1), 1) - 1;
    this.v = v;
    this.aim = this.x + (a + 2 * (o.zeta ?? 1) * w * v) / (w * w);
    this.pre.length = ahead;
    let src = this.aim + (ahead ? tau : tau + (o.lead ?? 0)) * v;
    for (let j = ahead - 1; j >= 0; j--) {
      this.pre[j] = src;
      src += (j === 0 ? tau + (o.lead ?? 0) : tau) * v;
    }
  }

  /**
   * 瞄准点（连同前面几级）越过 `target` 的截到 `target`（从此刻的位置朝 target 看）。正往前飞的东西改去近一点的地方：
   * 各级原样接着是「正往前去」的真实状态，但越过新目标的那几级会照原来的劲把它往前带、冲过头再回来，截掉那一截。
   */
  clip(target: number): void {
    const d = Math.sign(target - this.x);
    if (!d) return;
    const cut = (q: number) => ((q - target) * d > 0 ? target : q);
    this.aim = cut(this.aim);
    for (let j = 0; j < this.pre.length; j++) this.pre[j] = cut(this.pre[j]);
  }

  /**
   * 换去 `target` 是不是掉头：瞄准点不在「此刻的位置到新目标」这一段上（它还在往原处去）。掉头时接着调 release，
   * 瞄准点从此刻出发，不留往原处去的那股劲；不是掉头就原样接着走，往前拉的劲还在。
   */
  reversing(target: number): boolean {
    return (this.aim - this.x) * (target - this.aim) < 0;
  }

  /** 整体平移（换坐标系时用：画出来的位置不变，速度不变）。 */
  shift(d: number): void {
    this.x += d;
    this.aim += d;
    for (let j = 0; j < this.pre.length; j++) this.pre[j] += d;
  }

  /** 已经停在目标上了。 */
  settled(target: number, eps = 0.01): boolean {
    return Math.abs(this.x - target) < eps && Math.abs(this.v) < eps * 10;
  }
}
