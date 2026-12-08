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

/** 量「每一行对应多少像素」时，在这一行上下各取多远（行）求差。 */
const ROW_PROBE = 0.001;

/** 第 `row` 行附近，每一行对应页面多少像素（按 `stops`、`max` 这一张落点表）。 */
export function pxPerRow(row: number, stops: number[], max: number): number {
  return (scrollAt(row + ROW_PROBE, stops, max) - scrollAt(row - ROW_PROBE, stops, max)) / (2 * ROW_PROBE);
}

/**
 * 窄屏目录上下的留白（像素）：收着时这么多，开足时翻一倍（`foldPad`）。和 src/styles/post/rail-narrow.css 里的
 * --pad 是同一个数，改了两边一起改。
 */
export const FOLD_PAD = 4;
/**
 * 窄屏目录展开以后离顶栏底下、离屏幕底至少留多少（像素）。和 rail-narrow.css 里 .rail-marks 的 max-height
 * 少掉的 16（上下各一份）是同一个数，改了两边一起改。
 */
export const FOLD_MARGIN = 8;

/** 窄屏目录开到 `q` 成（0 到 1）时上下的留白（像素）。 */
export function foldPad(q: number): number {
  return FOLD_PAD + FOLD_PAD * q;
}

/**
 * 窄屏目录里面滚到哪，第 `middle` 行正好在中间：`step` 是此刻的行高，`pad` 是此刻的留白，`view` 是目录看得见的高，
 * `full` 是目录里面的总高。滚不到的那部分夹住（0 到 `full - view`）。
 */
export function centered(middle: number, step: number, pad: number, view: number, full: number): number {
  return Math.min(Math.max(pad + middle * step - view / 2, 0), Math.max(full - view, 0));
}

/**
 * 窄屏目录展开时整块往上挪多少（像素，负的是往上）：读到的那一节（展开那一刻在第 `anchor` 行）留在原来那个点旁边，
 * 行高从 `gap` 变成 `step`，它就往下多走了 anchor ×（step − gap），留白从 FOLD_PAD 长到 `pad` 多出来的那点也一起挪回去。
 * 挪完底板出了屏幕就夹回来：上沿不高过顶栏底下（`bar`）再留 FOLD_MARGIN，下沿不低过屏幕底（`view`）再留 FOLD_MARGIN。
 * `top` 是这一列此刻的上沿，`height` 是目录此刻的高。两头都放不下时上沿优先。
 */
export function foldShift(f: { anchor: number; step: number; gap: number; pad: number; bar: number; top: number; view: number; height: number }): number {
  const lo = f.bar + FOLD_MARGIN - f.top;
  const hi = f.view - FOLD_MARGIN - f.height - f.top;
  return Math.max(Math.min(-f.anchor * (f.step - f.gap) - (f.pad - FOLD_PAD), hi), lo);
}
