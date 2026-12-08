import assert from "node:assert/strict";
import { test } from "node:test";
import { FLY, flyAim, REFLOW } from "./feel.ts";
import { planReflow, reflowOffsets, reflowProgress, rowsOf, sameEnds, type Pt } from "./reflow.ts";
import { Spring } from "./spring.ts";

/**
 * 一段字按给定的断行排成几行，每个字一段（1 em 宽）：返回每个字的左上角。
 * `breaks` 是每一行开头那个字的下标（第一个是 0），`o` 是第一行行首。
 */
function lay(n: number, breaks: number[], s: number, L: number, o: Pt): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    let r = breaks.length - 1;
    while (breaks[r] > i) r--;
    out.push([o[0] + (i - breaks[r]) * s, o[1] + r * L]);
  }
  return out;
}

// 手机上那个长标题：41 个字。列表里 17 像素、行距 25.5，三行；文章页 28 像素、行距 36.4，四行（换行的位置都不一样）。
const N = 41;
const LIST = { s: 17, L: 25.5, breaks: [0, 14, 28] };
const POST = { s: 28, L: 36.4, breaks: [0, 10, 21, 31] };
const A = lay(N, LIST.breaks, LIST.s, LIST.L, [20, 560]);
const B = lay(N, POST.breaks, POST.s, POST.L, [20, 140]);

/** 进度 q 时每个字画在哪：直线走到同样几成，加上偏移。返回字面那一块（字宽 0.98 em、高 ink em，在行里竖着居中）。 */
function drawn(a: Pt[], b: Pt[], sa: number, sb: number, la: number, lb: number, q: number): [number, number, number, number][] {
  const R = planReflow(a, b, sa, sb, la, lb);
  const off = R ? reflowOffsets(R, q) : a.map((): Pt => [0, 0]);
  const s = sa + (sb - sa) * q;
  const L = la + (lb - la) * q;
  return a.map((p, i) => {
    const x = p[0] + (b[i][0] - p[0]) * q + off[i][0];
    const y = p[1] + (b[i][1] - p[1]) * q + off[i][1];
    return [x, y + (L - REFLOW.ink * s) / 2, 0.98 * s, REFLOW.ink * s];
  });
}

/** 任意两个字的字面叠了多少（占小的那块的几成），取最大的。 */
function worst(boxes: [number, number, number, number][]): number {
  let w = 0;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [ax, ay, aw, ah] = boxes[i];
      const [bx, by, bw, bh] = boxes[j];
      const ox = Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
      const oy = Math.min(ay + ah, by + bh) - Math.max(ay, by);
      if (ox > 0 && oy > 0) w = Math.max(w, (ox * oy) / Math.min(aw * ah, bw * bh));
    }
  }
  return w;
}

test("分行：同一行的顶边一样高，差不到半行算一行", () => {
  assert.deepEqual(rowsOf([560, 560.3, 585.5, 585.4, 611], 25.5), [0, 0, 1, 1, 2]);
});

test("长标题：每一截在两头的偏移都是 0（起点、终点就是两页排好的样子）", () => {
  const R = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  assert.ok(R);
  for (const q of [0, 1]) for (const [dx, dy] of reflowOffsets(R, q)) assert.ok(Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9, `${q}: ${dx}, ${dy}`);
});

test("长标题：要去下一行行首、那一行已经有人的那几截从缝里过，多出来的最后一行直接落", () => {
  const R = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  assert.ok(R);
  // 「标题，用」（第 10～13 个字）从第 0 行去第 1 行行首，第 1 行原有「来看……」：从第 0、1 行之间的缝过。
  assert.equal(R.parts[10].kind, 2);
  // 「一样的……」第 28 个字起在列表的第 2 行，文章页里第 28～30 个字还在第 2 行：不换行。
  assert.equal(R.parts[28].kind, 0);
  // 第 31 个字起去第 3 行，那一行在列表里没有：直接落。
  assert.equal(R.parts[31].kind, 1);
  assert.deepEqual([...R.gaps].sort(), [0, 1]);
});

test("长标题：一路上任何两个字的字面都不叠（直线走最深叠九成）", () => {
  let straight = 0;
  let ours = 0;
  for (let i = 0; i <= 200; i++) {
    const q = i / 200;
    ours = Math.max(ours, worst(drawn(A, B, LIST.s, POST.s, LIST.L, POST.L, q)));
    const s = LIST.s + (POST.s - LIST.s) * q;
    const L = LIST.L + (POST.L - LIST.L) * q;
    straight = Math.max(
      straight,
      worst(A.map((p, k): [number, number, number, number] => [p[0] + (B[k][0] - p[0]) * q, p[1] + (B[k][1] - p[1]) * q + (L - REFLOW.ink * s) / 2, 0.98 * s, REFLOW.ink * s])),
    );
  }
  assert.ok(straight > 0.5, `直线走最深只叠 ${straight}`);
  assert.ok(ours < 0.01, `最深叠了 ${ours}`);
});

test("几种换行（两行变两行、两行变三行、一行变三行、四行变五行）：一路上字面都不叠", () => {
  const cases: [number, number[], number, number, number[], number, number][] = [
    [17, [0, 13], 17, 25.5, [0, 12], 28, 36.4],
    [25, [0, 13], 17, 25.5, [0, 11, 22], 28, 36.4],
    [45, [0, 36], 17, 25.5, [0, 20, 40], 40, 52],
    [60, [0, 15, 30, 45], 17, 25.5, [0, 12, 24, 36, 48], 28, 36.4],
  ];
  for (const [n, ba, sa, la, bb, sb, lb] of cases) {
    const a = lay(n, ba, sa, la, [20, 560]);
    const b = lay(n, bb, sb, lb, [20, 140]);
    for (let i = 0; i <= 200; i++) assert.ok(worst(drawn(a, b, sa, sb, la, lb, i / 200)) < 0.01, `${n} 字 ${ba} → ${bb}，第 ${i} 步`);
  }
});

test("桌面上一行拆成两行（列表一行 30 字，文章页 20 字一行）：没有要过缝的，一路不叠", () => {
  const a = lay(30, [0], 17, 25.5, [200, 600]);
  const b = lay(30, [0, 20], 40, 52, [200, 180]);
  const R = planReflow(a, b, 17, 40, 25.5, 52);
  assert.ok(R);
  assert.equal(R.gaps.length, 0);
  for (let i = 0; i <= 100; i++) assert.ok(worst(drawn(a, b, 17, 40, 25.5, 52, i / 100)) < 0.01, `第 ${i} 步`);
});

test("列表一行比文章页两行还长（第一行的尾巴和第二行一起落进第三行，一个往左、一个往右）：尾巴从缝里过，一路不叠", () => {
  // 桌面按时间的列表一行 41 字，文章页 40 像素一行 20 字：60 字的标题列表两行、文章页三行，第 40 字从第 0 行去第 2 行行首，
  // 第 41 字起从第 1 行行首去第 2 行、排在它右边。认成「直接落」的话，两边落进同一行再横着交错，叠九成六。
  const a = lay(60, [0, 41], 17, 25.5, [214, 500]);
  const b = lay(60, [0, 20, 40], 40, 52, [214, 140]);
  const R = planReflow(a, b, 17, 40, 25.5, 52);
  assert.ok(R);
  assert.equal(R.parts[40].kind, 2);
  assert.ok(R.gaps.includes(1));
  for (const [sa, sb, la, lb, from, to] of [[17, 40, 25.5, 52, a, b], [40, 17, 52, 25.5, b, a]] as const) {
    for (let i = 0; i <= 200; i++) assert.ok(worst(drawn(from, to, sa, sb, la, lb, i / 200)) < 0.01, `${sa} → ${sb}，第 ${i} 步`);
  }
});

test("横着错开不挤在弹簧最快的那几帧里：桌面上最快的一截不超过标题本身的 3.5 倍（按进度匀着摊时 4.7～5.9 倍），手机上不超过一倍半（两个方向）", () => {
  // 换页那根弹簧（feel.ts 的 FLY，去文章页标题慢半拍，回列表不慢）逐帧推，标题第一个字的速度当「标题本身」。
  const cases: [string, number, number[], number, number, number[], number, number, number][] = [
    ["桌面 按时间 一行变三行", 41, [0], 17, 25.5, [0, 20, 40], 40, 52, 3.5],
    ["桌面 按文件夹 两行变三行", 41, [0, 39], 17, 25.5, [0, 20, 40], 40, 52, 3.5],
    ["手机 三行变四行", 41, [0, 14, 28], 17, 25.5, [0, 10, 21, 31], 28, 36.4, 1.5],
  ];
  for (const [name, n, ba, sa, la, bb, sb, lb, most] of cases) {
    const a = lay(n, ba, sa, la, [20, 600]);
    const b = lay(n, bb, sb, lb, [20, 140]);
    for (const back of [false, true]) {
      const [from, to, s0, s1, l0, l1] = back ? [b, a, sb, sa, lb, la] : [a, b, sa, sb, la, lb];
      const sp = new Spring(0);
      let prev: [number, number, number, number][] | null = null;
      let fastest = 0;
      let title = 0;
      for (let f = 0; f < 120; f++) {
        const now = drawn(from, to, s0, s1, l0, l1, sp.x);
        if (prev) {
          now.forEach((p, i) => (fastest = Math.max(fastest, Math.hypot(p[0] - prev![i][0], p[1] - prev![i][1]))));
          title = Math.max(title, Math.hypot(now[0][0] - prev[0][0], now[0][1] - prev[0][1]));
        }
        prev = now;
        sp.step(1, FLY.freq, 1 / 60, flyAim(!back));
      }
      assert.ok(fastest < title * most, `${name}${back ? "（回列表）" : ""}：最快每帧 ${fastest.toFixed(1)}，标题 ${title.toFixed(1)}`);
    }
  }
});

test("回列表是同一条路倒着走：从文章页规划的偏移，正好是从列表规划的同一进度倒过来", () => {
  const go = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  const back = planReflow(B, A, POST.s, LIST.s, POST.L, LIST.L);
  assert.ok(go && back && back.flip && !go.flip);
  for (let i = 0; i <= 20; i++) {
    const q = i / 20;
    const f = reflowOffsets(go, q);
    const r = reflowOffsets(back, 1 - q);
    f.forEach((p, k) => assert.ok(Math.abs(p[0] - r[k][0]) < 1e-9 && Math.abs(p[1] - r[k][1]) < 1e-9, `q=${q} 第 ${k} 个字`));
  }
});

test("整个标题挪到别处（滚动换了坐标系）：偏移不变", () => {
  const R1 = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  const shift = (ps: Pt[], d: Pt) => ps.map((p): Pt => [p[0] + d[0], p[1] + d[1]]);
  const R2 = planReflow(shift(A, [7, -300]), shift(B, [7, -300]), LIST.s, POST.s, LIST.L, POST.L);
  assert.ok(R1 && R2);
  assert.deepEqual(reflowOffsets(R1, 0.4), reflowOffsets(R2, 0.4));
});

test("字号读出进度：起点 0、终点 1；回列表那一程也是起点 0", () => {
  const go = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  const back = planReflow(B, A, POST.s, LIST.s, POST.L, LIST.L);
  assert.ok(go && back);
  assert.ok(Math.abs(reflowProgress(go, 17)) < 1e-9);
  assert.ok(Math.abs(reflowProgress(go, 28) - 1) < 1e-9);
  assert.ok(Math.abs(reflowProgress(back, 28)) < 1e-9);
  assert.ok(Math.abs(reflowProgress(go, 22.5) - 0.5) < 1e-9);
});

test("认得出又回到了这一程的哪一头（整体挪了也认）；排法不一样就不认", () => {
  const R = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  assert.ok(R);
  assert.ok(sameEnds(R, A.map((p): Pt => [p[0] + 3, p[1] - 120]), 17));
  assert.ok(sameEnds(R, B, 28));
  const other = lay(N, [0, 13, 26, 39], 17, 25.5, [20, 560]);
  assert.ok(!sameEnds(R, other, 17));
  assert.ok(!sameEnds(R, A, 15));
});

test("排版变了要不要接着用：严的比法连零点几像素的字号变化也不认（不然进度到不了 1，落定时偏移归不了零）", () => {
  const R = planReflow(A, B, LIST.s, POST.s, LIST.L, POST.L);
  assert.ok(R);
  assert.ok(sameEnds(R, B, 28.3));
  assert.ok(!sameEnds(R, B, 28.3, 0.25, 1e-3));
  assert.ok(sameEnds(R, B.map((p): Pt => [p[0] + 40, p[1] + 9]), 28, 0.25, 1e-3));
});

test("不用规划：只有一段、字号一样、哪一段都不换行；有的往下换有的往上换也不规划", () => {
  assert.equal(planReflow([[0, 0]], [[0, 100]], 17, 28, 25, 36), null);
  assert.equal(planReflow(A, B, 17, 17, 25.5, 25.5), null);
  const one = lay(8, [0], 17, 25.5, [0, 500]);
  assert.equal(planReflow(one, lay(8, [0], 28, 36.4, [0, 100]), 17, 28, 25.5, 36.4), null);
  const mixed: Pt[] = [[0, 0], [17, 0], [0, 25.5], [17, 25.5]];
  const crossed: Pt[] = [[0, 0], [0, 36.4], [28, 0], [28, 36.4]];
  assert.equal(planReflow(mixed, crossed, 17, 28, 25.5, 36.4), null);
});
