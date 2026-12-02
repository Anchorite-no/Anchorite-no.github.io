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

/**
 * 每一行的落点（点它页面滚到哪）：`raw` 是每个小标题自己的落点（让开顶栏），夹在 0 到 `max` 之间、不往回走。
 * 末尾几节太短、几行都夹在滚到底那一处时，在最后那段能滚的距离里均匀分开，每一行一个自己的落点：
 * 点哪一行就停在哪一行，读到哪了也不会几行挤在一处、被算成最后一行。
 */
export function spreadStops(raw: number[], max: number): number[] {
  const s = raw.map((v) => Math.min(Math.max(v, 0), max));
  for (let i = 1; i < s.length; i++) s[i] = Math.max(s[i], s[i - 1]);
  let k = s.length;
  while (k > 0 && s[k - 1] >= max) k--;
  const tail = s.length - k;
  if (tail > 1) {
    const from = k > 0 ? s[k - 1] : 0;
    for (let j = 0; j < tail; j++) s[k + j] = from + ((max - from) * (j + 1)) / tail;
  }
  return s;
}

/**
 * hereAt 倒过来：亮的那一横在第 `row` 行（第 i 行正中是 i + 0.5）时页面该滚到哪。点轴上一行时亮的那一横按行走
 * 一根弹簧（不管每一节多长，速度都一样），页面每一帧滚到这里，两边始终对得上：页面在长的一节里滚得快、短的一节里滚得慢。
 */
export function scrollAt(row: number, stops: number[], max: number): number {
  const n = stops.length;
  if (!n) return 0;
  if (row <= 0.5) return stops[0] * Math.max(row / 0.5, 0);
  if (row >= n - 0.5) return stops[n - 1] + (max - stops[n - 1]) * Math.min((row - (n - 0.5)) / 0.5, 1);
  const i = Math.floor(row - 0.5);
  return stops[i] + (row - 0.5 - i) * (stops[i + 1] - stops[i]);
}

/** 手在 `dy` 像素外，这一横鼓起多少（0 到 1）：离得越近越鼓，`sigma` 是鼓起的范围。 */
export function swell(dy: number, sigma: number): number {
  return sigma > 0 ? Math.exp(-((dy / sigma) ** 2)) : 0;
}
