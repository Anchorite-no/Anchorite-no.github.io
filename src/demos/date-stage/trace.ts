// 日期舞台的轨迹：记下飞的那几样每一帧在哪，画在舞台上面那层画布里（舞台本身在 element.ts）。
//
// 轨迹（默认开着）：像课本上的频闪照片。各部分正中走过的路上，每一帧（1/60 秒，舞台里的时间，慢放时也一样）一个淡的小点，
// 每 5 帧一个实的大点，两帧之间按位置插出来；点越稀那一段越快，起步和收尾慢的地方点挨在一起。一条很淡的细线把点连起来。
// 为什么分大小点：1/20 秒一个太稀；1/120 秒一个、点不分大小，年份直接变成一条线。
// 年份只走 58 像素，每帧一个点时中段点距才 2～3.6 像素、收尾挤成一截线；每 5 帧一个大点，年份的大点隔 7～17 像素，
// 分得开；月日最快时每帧五十多像素，小点把路补上。一程从静止开始时擦掉重画，半路掉头接着画，看得见冲出去又折回来的那一截。

import type { Spring } from "../../motion/spring.ts";

/** 轨迹上每秒（舞台里的时间）点多少个小点：每一帧一个；每 MAJOR 个里有一个大点（见文件开头为什么这样分）。 */
const DOTS = 60;
const MAJOR = 5;

/** 轨迹要看的那几样：在不在飞、画什么颜色、此刻的位置和字号、终点字号下的盒子、上一帧盒子的正中。 */
export interface Dot {
  flying: boolean;
  color: string;
  x: Spring;
  y: Spring;
  s: Spring;
  ts: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** 盒子此刻的正中（相对舞台）。盒子跟着字号缩放：此刻的宽高按字号比例从终点的宽高换算。 */
export function center(m: Dot): [number, number] {
  const k = m.ts > 0 ? m.s.x / m.ts : 1;
  return [m.x.x + (m.w * k) / 2, m.y.x + (m.h * k) / 2];
}

export class Trace {
  #canvas!: HTMLCanvasElement;
  /** 开着没有（舞台上「轨迹」那个开关）。 */
  on = false;
  /** 轨迹：这一程每个东西每一帧在哪（盒子的正中，相对舞台）。 */
  #paths = new Map<Dot, { color: string; pts: [number, number, number][] }>();
  /**
   * 轨迹的节拍：这一程从舞台里的哪个时刻起算、下一个记点的是第几帧。大小点按这个帧号定（每 MAJOR 帧一个大点），
   * 不按每条轨迹自己记了几个点：中途落定又飞起来的、半路才加入的，大点都落在这一程的第 0、5、10…帧上，几条轨迹对得齐。
   * 从静止新起的一程，帧号和舞台下面写的「第几帧」对得上；半路掉头时帧号接着数（下面的数从掉头那一刻起算，两边差那几帧）。
   * 轨迹关着时节拍照样往前走，只是不记。
   */
  #t0 = 0;
  #n = 0;
  /** 轨迹上一次记点时舞台里的时间。 */
  #last = 0;

  /** 画在哪块画布上（舞台每次进页面时接上）。 */
  attach(canvas: HTMLCanvasElement): void {
    this.#canvas = canvas;
  }

  /** 从静止新起一程：擦掉，从舞台里的此刻 `time` 起重新数帧。 */
  restart(time: number): void {
    this.wipe();
    this.#t0 = this.#last = time;
    this.#n = 0;
  }

  /** 画布跟着舞台的大小（按屏幕的像素密度画，线不糊）。 */
  fit(stage: HTMLElement): void {
    const c = this.#canvas;
    const dpr = devicePixelRatio || 1;
    c.width = Math.round(stage.clientWidth * dpr);
    c.height = Math.round(stage.clientHeight * dpr);
    c.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#draw();
  }

  wipe(): void {
    this.#paths.clear();
    this.#draw();
  }

  /**
   * 轨迹：每过 1/60 秒（舞台里的时间，慢放时也一样）记下每个正在飞的东西盒子的正中，记了新的就重画。
   * 记点的时刻和屏幕刷新的时刻对不上（慢放时一帧不到 1/60 秒，卡顿时一帧跨过几个），夹在上一帧和这一帧之间的按时间比例
   * 插出位置，点之间的时间间隔一样。`now` 是舞台里此刻的时间。
   */
  sample(now: number, movers: readonly Dot[]): void {
    const from = this.#last;
    const here = new Map<Dot, [number, number]>();
    for (const m of movers) if (m.flying && m.color) here.set(m, center(m));
    let added = false;
    // 第 n 帧的时刻现算（t0 + n / 60），不一帧帧累加，免得浮点误差越积越多。
    for (let at = this.#t0 + this.#n / DOTS; at <= now; at = this.#t0 + ++this.#n / DOTS) {
      if (!this.on) continue;
      const f = now > from ? (at - from) / (now - from) : 1;
      for (const [m, [x, y]] of here) {
        let p = this.#paths.get(m);
        if (!p) this.#paths.set(m, (p = { color: m.color, pts: [] }));
        p.pts.push([m.cx + (x - m.cx) * f, m.cy + (y - m.cy) * f, this.#n]);
        added = true;
      }
    }
    for (const [m, [x, y]] of here) [m.cx, m.cy] = [x, y];
    this.#last = now;
    if (added) this.#draw();
  }

  /** 画轨迹：每一帧一个淡的小点、每 5 帧一个实的大点（频闪照片那样，点越稀越快），一条很淡的细线把点连起来。 */
  #draw(): void {
    const c = this.#canvas;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    for (const { color, pts } of this.#paths.values()) {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.globalAlpha = 0.15;
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      for (const [x, y, n] of pts) {
        const big = n % MAJOR === 0;
        ctx.globalAlpha = big ? 0.95 : 0.35;
        ctx.beginPath();
        ctx.arc(x, y, big ? 1.8 : 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
