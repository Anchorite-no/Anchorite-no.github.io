// 文章侧边的轴：位置怎么算（纯逻辑，有测试）。画和接输入在 src/site/rail.ts。

const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1);

/**
 * 读到哪了，在轴上落在哪（以行为单位，第 i 行的正中是 i + 0.5）。`stops` 是点每一行会滚到的位置（从小到大，
 * 夹在 0 到 `max` 之间），`max` 是最多能滚多远。滚到点第 i 行会去的地方，就正好落在第 i 行上：点了哪一行，
 * 亮的那一横就滑到哪一行停下。两行之间按滚了几成走几成，跟着滚动连续地走，不跳。
 * 第一行之前（开头那一段）从轴顶走到第一行；最后一行之后还能往下滚的，从最后一行走到轴底。
 * 末尾几节太短、滚不到它顶上的，几行会落在同一个位置上（最多只能滚到底）：滚到底时落在最后一行。
 */
export function hereAt(scroll: number, stops: number[], max: number): number {
  const n = stops.length;
  if (!n) return 0;
  if (scroll < stops[0]) return stops[0] > 0 ? 0.5 * clamp01(scroll / stops[0]) : 0.5;
  let i = 0;
  while (i + 1 < n && stops[i + 1] <= scroll) i++;
  if (i + 1 < n) return i + 0.5 + (scroll - stops[i]) / (stops[i + 1] - stops[i]);
  const last = stops[n - 1];
  return max > last ? n - 0.5 + 0.5 * clamp01((scroll - last) / (max - last)) : n - 0.5;
}

/** 手在 `dy` 像素外，这一横鼓起多少（0 到 1）：离得越近越鼓，`sigma` 是鼓起的范围。 */
export function swell(dy: number, sigma: number): number {
  return sigma > 0 ? Math.exp(-((dy / sigma) ** 2)) : 0;
}
