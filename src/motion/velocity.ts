// 手的速度：最近一小段时间里的位置做最小二乘，斜率就是速度（像素每秒）。

/** 只看最近这么久（秒）。手停住再松手，窗口里只剩停住的位置，速度就是 0。 */
export const WINDOW = 0.1;

export class VelocityTracker {
  private ts: number[] = [];
  private xs: number[] = [];
  private ys: number[] = [];
  private window: number;

  constructor(window = WINDOW) {
    this.window = window;
  }

  reset(): void {
    this.ts = [];
    this.xs = [];
    this.ys = [];
  }

  /** `t` 是秒。 */
  add(t: number, x: number, y = 0): void {
    this.ts.push(t);
    this.xs.push(x);
    this.ys.push(y);
    while (this.ts.length > 1 && t - this.ts[0] > this.window) {
      this.ts.shift();
      this.xs.shift();
      this.ys.shift();
    }
  }

  velocity(): [number, number] {
    return [slope(this.ts, this.xs), slope(this.ts, this.ys)];
  }
}

function slope(ts: number[], vs: number[]): number {
  const n = ts.length;
  if (n < 2) return 0;
  let mt = 0;
  let mv = 0;
  for (let i = 0; i < n; i++) {
    mt += ts[i];
    mv += vs[i];
  }
  mt /= n;
  mv /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (ts[i] - mt) * (vs[i] - mv);
    den += (ts[i] - mt) ** 2;
  }
  return den > 1e-12 ? num / den : 0;
}

/**
 * 悬停跟手：指针在屏幕上划得多快，时间轴就压短几倍。慢于 `from`（像素每秒）不压；最多压 `max` 倍。
 * 划得快就跟得紧，慢慢挪时和平常一样柔。
 */
export function paceFor(speed: number, from = 140, max = 24): number {
  return Math.min(Math.max(speed / from, 1), max);
}
