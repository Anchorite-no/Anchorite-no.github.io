// 橡皮筋：到了边界不是硬停，越过的部分按递减的比例继续跟手，越往外越难拉，永远到不了 d。照 iOS。

/** 手越界 `x`（≥ 0），内容走多少。`d` 是可拉的空间。 */
export function rubber(x: number, d: number, c: number): number {
  return (1 - 1 / ((x * c) / d + 1)) * d;
}

/** `rubber` 的斜率：手再拉一点，内容走多少。手的速度乘它才是内容的速度。 */
export function rubberRate(x: number, d: number, c: number): number {
  const k = (x * c) / d + 1;
  return c / (k * k);
}

/** `rubber` 的反函数：内容此刻越界 `s`，手应该在哪。抓住正在回弹的东西时用，免得一抓就跳。 */
export function unrubber(s: number, d: number, c: number): number {
  const r = Math.min(Math.max(s, 0), d * 0.999);
  return ((d / c) * r) / (d - r);
}

/** 区间 [min, max] 里一比一，越界的部分打橡皮筋。 */
export function band(x: number, min: number, max: number, d: number, c: number): number {
  if (x > max) return max + rubber(x - max, d, c);
  if (x < min) return min - rubber(min - x, d, c);
  return x;
}

/** `band` 的反函数。 */
export function unband(s: number, min: number, max: number, d: number, c: number): number {
  if (s > max) return max + unrubber(s - max, d, c);
  if (s < min) return min - unrubber(min - s, d, c);
  return s;
}

/** `band` 的斜率。 */
export function bandRate(x: number, min: number, max: number, d: number, c: number): number {
  if (x > max) return rubberRate(x - max, d, c);
  if (x < min) return rubberRate(min - x, d, c);
  return 1;
}

/**
 * 甩出去会停在多远（Apple 的投影，WWDC 2018 Designing Fluid Interfaces）。`v` 是像素每秒，
 * `r` 是每毫秒的减速率。用来判断该落到哪个位置，不是用来画的。
 */
export function project(v: number, r: number): number {
  return ((v / 1000) * r) / (1 - r);
}
