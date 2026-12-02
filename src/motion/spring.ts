// 弹簧：位置追目标，带速度。默认临界阻尼：到了就停，不冲过头。
//
// 只有一个旋钮：频率（赫兹，越大越快）。阻尼比默认钉死在 1；只有按钮那么大的东西落定那一下可以小于 1。
//
// 目标随时可以跳。弹簧追的不是目标本身，而是目标过一级低通以后的「瞄准点」：光是弹簧的话速度连续，
// 但目标一跳，加速度就跟着跳（远距离起步会猛地一蹬）；瞄准点是连续的，所以加速度也连续。

/** 瞄准点的时间常数，秒。 */
export const AIM = 0.05;

/** 子步长：大 dt（卡了一帧）时分几步积分，不会炸。 */
export const SUB = 1 / 240;

/** 时间轴最多压短这么多倍（悬停跟着指针最快快这么多）。 */
export const MAX_PACE = 24;

const TAU = Math.PI * 2;

export interface StepOptions {
  /** 阻尼比。1 是临界阻尼，不过冲；小于 1 会冲过头一点再回来。 */
  zeta?: number;
  /** 瞄准点的时间常数（秒）；0 是直接追目标。 */
  aim?: number;
  /** 整个时间轴压短几倍（1 到 MAX_PACE）。只改系数，不碰此刻的位置、速度和瞄准点。 */
  pace?: number;
}

export class Spring {
  x: number;
  v: number;
  aim: number;

  constructor(x = 0) {
    this.x = x;
    this.v = 0;
    this.aim = x;
  }

  /** 往目标走 `dt` 秒。改目标就是下一次换一个 `target` 传进来：位置、速度、瞄准点原样接着走。 */
  step(target: number, freq: number, dt: number, o: StepOptions = {}): void {
    const zeta = o.zeta ?? 1;
    const tau = o.aim ?? AIM;
    const pace = Math.min(Math.max(o.pace ?? 1, 1), MAX_PACE);
    const w = TAU * freq * pace;
    const sub = Math.min(SUB, 0.5 / Math.max(w, 1e-3));
    const n = Math.min(Math.max(Math.ceil(dt / sub), 1), 64 * Math.ceil(pace));
    const h = dt / n;
    const follow = tau > 0 ? 1 - Math.exp((-h * pace) / tau) : 1;
    const k = w * w;
    const c = 2 * zeta * w;
    let { x, v, aim } = this;
    for (let i = 0; i < n; i++) {
      aim += (target - aim) * follow;
      v += (k * (aim - x) - c * v) * h;
      x += v * h;
    }
    this.x = x;
    this.v = v;
    this.aim = aim;
  }

  /**
   * 出手：瞄准点直接跳到目标，速度是离目标的距离乘角频率。临界阻尼的弹簧这样起步，离目标的距离就是
   * 纯粹的指数衰减：一起步最快，越走越慢，不冲过头。用在要同一帧就看得见变化的地方（按下、悬停的 CSS 曲线，
   * 换页透明度的交接）。空间上的大段移动（换页时标题、日期飞过去）不用它：从静止起步，起步慢、中间快、到了减速，
   * 看得清。正在动的时候改目标不要用它，那会丢掉此刻的速度。
   */
  launch(target: number, freq: number): void {
    this.aim = target;
    this.v = TAU * freq * (target - this.x);
  }

  /** 手拿着：位置就是手给的位置（一比一直接操纵，不是动画）。 */
  hold(x: number): void {
    this.x = x;
    this.v = 0;
    this.aim = x;
  }

  /** 松手：手的速度交给弹簧，瞄准点从此刻的位置出发去追目标。 */
  release(v: number): void {
    this.v = v;
    this.aim = this.x;
  }

  /** 整体平移（换坐标系时用：画出来的位置不变，速度不变）。 */
  shift(d: number): void {
    this.x += d;
    this.aim += d;
  }

  /** 已经停在目标上了。 */
  settled(target: number, eps = 0.01): boolean {
    return Math.abs(this.x - target) < eps && Math.abs(this.v) < eps * 10;
  }
}
