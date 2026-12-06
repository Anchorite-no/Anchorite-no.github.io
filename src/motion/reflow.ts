// 标题换行变了时各段怎么走（纯函数，测试用；换页时由 src/motion/morph.ts 用）。
//
// 列表里的标题和文章页的大标题换行的位置不一样：某一截要从一行的行尾去下一行的行首。各段走直线的话，它要横穿下一行，
// 下一行开头那截正往右让，两截在同一高度擦过、叠在一起（量过，九成）。
// 行挨着行，上面一行、下面一行都占着，要越过只能从两行之间的缝里过。所以：
// - 要去下一行行首、那一行已经有人（下一行原有的开头）的那截：先沉进两行之间的缝，在缝里横着滑到行首，再落进去；
//   下一行原有的那截同时往右让。缝不够容下一截字面时，只在这两行之间临时撑开差的那一点，下面的行跟着往下让一让，落定时合上。
// - 要去的那一行是空的（一行拆成几行，多出来的那几行）：直接落下去，再横着滑到位。
// - 不换行的：只横着挪。
// 字号、行距照常跟着进度长，不另起一根弹簧：标题从头到尾是一个整体，一个进度。
//
// 位置都用「偏移」交给引擎：此刻按这个走法该在哪，减去各段直线走到同样几成时在哪。两头都是 0，所以引擎里的弹簧照旧
// 管位置、速度、打断，偏移只是叠在上面的一层；起点、终点的坐标在相减时消掉，换坐标系（滚动）也不用管它。
// 文章页回列表是一行行合起来（行往上走）：按反过来的那一程规划，进度倒着用，来去同路。

import { REFLOW } from "./feel.ts";

export type Pt = [number, number];

export interface Reflow {
  /** 规划用的是「行往下走」的那个方向；这一程是行往上走（回列表）的话为真，进度倒着用。 */
  flip: boolean;
  /** 规划方向上起点、终点的字号和行距（像素）。 */
  sA: number;
  sB: number;
  LA: number;
  LB: number;
  /** 每一段：起点、终点在第几行，离行首几个字号（em）；kind 0 不换行，1 落进空着的行，2 从缝里过。 */
  parts: { XA: number; XB: number; rA: number; rB: number; kind: 0 | 1 | 2 }[];
  /** 要撑开的缝：第 g 行和第 g + 1 行之间。 */
  gaps: number[];
  /** 这一程真正的起点、终点（不翻转）：各段相对第一段的位置，和字号。认「又回到了这一程的哪一头」用。 */
  from: { rel: Pt[]; s: number };
  to: { rel: Pt[]; s: number };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 0 到 1 之间两头抹平的台阶：进度在 [a, b] 里从 0 走到 1。 */
function win(t: number, [a, b]: readonly [number, number]): number {
  const u = Math.min(Math.max((t - a) / (b - a), 0), 1);
  return u * u * (3 - 2 * u);
}

/** 按竖着的位置分行（同一行的各段顶边一样高，差不到半行算一行），返回每段在第几行。 */
export function rowsOf(ys: number[], pitch: number): number[] {
  const tops: number[] = [];
  for (const y of [...ys].sort((p, q) => p - q)) if (!tops.length || y - tops[tops.length - 1] > pitch / 2) tops.push(y);
  return ys.map((y) => tops.findIndex((t) => Math.abs(y - t) <= pitch / 2));
}

/**
 * 规划一程：`a`、`b` 是各段在起点、终点那一页排好时的左上角，`sA`、`sB` 字号，`LA`、`LB` 行距（像素）。
 * 不用规划（只有一段、字号不变、没有一段换行）或者规划不了（有的往下换、有的往上换）时返回 null，走直线。
 */
export function planReflow(a: Pt[], b: Pt[], sA: number, sB: number, LA: number, LB: number): Reflow | null {
  if (a.length < 2 || a.length !== b.length || Math.abs(sB - sA) < 0.5 || !(LA > 0) || !(LB > 0)) return null;
  const from = { rel: a.map((p): Pt => [p[0] - a[0][0], p[1] - a[0][1]]), s: sA };
  const to = { rel: b.map((p): Pt => [p[0] - b[0][0], p[1] - b[0][1]]), s: sB };
  let rA = rowsOf(a.map((p) => p[1]), LA);
  let rB = rowsOf(b.map((p) => p[1]), LB);
  const down = rA.some((r, i) => rB[i] > r);
  const up = rA.some((r, i) => rB[i] < r);
  if (down === up) return null;
  const flip = up;
  if (flip) {
    [a, b] = [b, a];
    [sA, sB] = [sB, sA];
    [LA, LB] = [LB, LA];
    [rA, rB] = [rB, rA];
  }
  const leftA = Math.min(...a.map((p) => p[0]));
  const leftB = Math.min(...b.map((p) => p[0]));
  const parts = a.map((p, i) => ({ XA: (p[0] - leftA) / sA, XB: (b[i][0] - leftB) / sB, rA: rA[i], rB: rB[i], kind: 0 as 0 | 1 | 2 }));
  for (const c of parts) {
    if (c.rB === c.rA) continue;
    // 要去的那一行在起点就有人（那一行原有的开头，它不换行或者从更下面来）：得从缝里过；不然那一行是空的，直接落下去。
    c.kind = parts.some((d) => d !== c && d.rB === c.rB && d.rA >= c.rB) ? 2 : 1;
  }
  const gaps = [...new Set(parts.filter((c) => c.kind === 2).map((c) => c.rB - 1))];
  return { flip, sA, sB, LA, LB, parts, gaps, from, to };
}

/**
 * 进度 `q`（这一程的起点 0、终点 1）时各段该加的偏移：按这个走法该在的地方减去直线走到同样几成时的地方。
 * 两头都是 0。q 冲出 [0, 1] 一点（被打断、带着速度）时三拍停在两头，字号、行距照直线外推，偏移仍然连续。
 */
export function reflowOffsets(R: Reflow, q: number): Pt[] {
  const t = R.flip ? 1 - q : q;
  const s = lerp(R.sA, R.sB, t);
  const L = lerp(R.LA, R.LB, t);
  const v1 = win(t, REFLOW.sink);
  const h = win(t, REFLOW.slide);
  const v3 = win(t, REFLOW.land);
  // 缝要容下一截字面，上下再留一点空：行距不够时，差的那一点只在要过的那几道缝里撑开，沉进去时张开、落定时合上。
  const need = (2 * REFLOW.ink + REFLOW.air) * s;
  const open = R.gaps.length ? Math.max(0, need - L) * Math.max(Math.min(v1, 1 - v3), 0) : 0;
  return R.parts.map((c): Pt => {
    const X = lerp(c.XA, c.XB, h);
    const row = c.kind === 2 ? c.rA + (c.rB - 0.5 - c.rA) * v1 + 0.5 * v3 : c.kind === 1 ? lerp(c.rA, c.rB, v1) : c.rA;
    // 在缝下面的往下让；缝里那截让一半，待在缝正中。
    let extra = 0;
    for (const g of R.gaps) extra += Math.min(Math.max(row - g, 0), 1) * open;
    return [X * s - lerp(c.XA * R.sA, c.XB * R.sB, t), row * L + extra - lerp(c.rA * R.LA, c.rB * R.LB, t)];
  });
}

/** 字号 `s` 时这一程走到了几成（这一程的起点 0、终点 1）。 */
export function reflowProgress(R: Reflow, s: number): number {
  return (s - R.from.s) / (R.to.s - R.from.s);
}

/**
 * 新的一程要去的排法（各段左上角 `at`、字号 `s`）是不是这一程的起点或终点（掉头回去，或者掉头以后又往前）：
 * 各段相对第一段的位置差不到 `px` 像素、字号差不到 `fs` 像素。是的话接着用这一程的规划，同一条路倒着走或者接着走。
 * 换页时两页排出来的一样，量的误差在 1 像素以内，默认宽一点；排版变了要不要接着用（relayout）得严：字号哪怕差一点，
 * 进度就到不了 1，偏移落定时归不了零。
 */
export function sameEnds(R: Reflow, at: Pt[], s: number, px = 1, fs = 0.5): boolean {
  const rel = at.map((p): Pt => [p[0] - at[0][0], p[1] - at[0][1]]);
  const like = (e: { rel: Pt[]; s: number }) =>
    e.rel.length === rel.length && Math.abs(e.s - s) < fs && e.rel.every((p, i) => Math.abs(p[0] - rel[i][0]) < px && Math.abs(p[1] - rel[i][1]) < px);
  return like(R.from) || like(R.to);
}
