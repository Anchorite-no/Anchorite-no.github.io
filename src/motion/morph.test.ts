import assert from "node:assert/strict";
import { test } from "node:test";
import { FLY, flyAim, ROUTE } from "./feel.ts";
import { inView, matchPart, nthSame, offsetFor, paceTo, rollEdge, settleTime, startTime } from "./morph.ts";
import { Spring } from "./spring.ts";

test("换页交接：离开的淡出加上进来的淡入，任何时刻都不少于 1（页面不会空一下）", () => {
  const out = new Spring(1);
  const inn = new Spring(0);
  inn.launch(1, ROUTE.leave);
  for (let i = 0; i < 120; i++) {
    out.step(0, ROUTE.leave, 1 / 120, { aim: 0 });
    inn.step(1, ROUTE.leave, 1 / 120, { aim: 0 });
    assert.ok(out.x + inn.x >= 1 - 1e-3, `第 ${i} 帧加起来只有 ${(out.x + inn.x).toFixed(3)}`);
  }
});

test("没有偏移、量到的就是该在的地方：不用挪", () => {
  assert.equal(offsetFor(120, 120, 0), 0);
});

test("此刻该在 300、不挪时排在 120：往下挪 180", () => {
  assert.equal(offsetFor(300, 120, 0), 180);
});

test("量到的位置已经带着上一帧的偏移：先减掉再算", () => {
  // 上一帧偏移了 180，量到 300（= 排在 120 + 180）；这一帧该在 250：新的偏移是 130。
  assert.equal(offsetFor(250, 300, 180), 130);
});

// 月日：列表里在那一行右边 (769, 235)，文章页里在标题上面 (173, 113)。
test("换页从静止起步：起步慢、中间快、快到了减速（不出手）", () => {
  for (const lag of [false, true]) {
    const s = new Spring(0);
    const dt = 1 / 120;
    const v: number[] = [];
    const x: number[] = [];
    for (let i = 0; i < 240; i++) {
      const before = s.x;
      s.step(1, FLY.freq, dt, flyAim(lag));
      v.push((s.x - before) / dt);
      x.push(s.x);
    }
    const peak = Math.max(...v);
    const top = v.indexOf(peak);
    assert.ok(v[3] < 0.05 * peak, `第 4 帧就有峰值的 ${(v[3] / peak).toFixed(2)}，不是慢慢起步`);
    assert.ok(x[top] > 0.25 && x[top] < 0.55, `最快的时候已经走了 ${x[top].toFixed(2)}，不在中段`);
    const near = x.findIndex((q) => q >= 0.9);
    assert.ok(v[near] < 0.35 * peak, `走到九成时还有峰值的 ${(v[near] / peak).toFixed(2)}，快碰上时没减速`);
    // 加速和减速的时长接近：到最快用的时间比上从最快到走完 99% 用的时间，原来一级瞄准点时标题 0.22、日期 0.26，
    // 现在标题 0.41、日期 0.53（标题慢半拍的那 0.07 秒是固定的，整体越快它占得越多，形状偏一点）。
    const done = x.findIndex((q) => q >= 0.99);
    assert.ok(top / (done - top) > 0.35, `加速 ${top}、减速 ${done - top}（每 1/120 秒）`);
  }
});

test("换页飞得不急也不慢：慢半拍的标题一半路在 250 毫秒上下（用户定的），不慢半拍的早五六十毫秒", () => {
  const half = (lag: boolean) => {
    const s = new Spring(0);
    for (let i = 1; i < 240; i++) {
      s.step(1, FLY.freq, 1 / 240, flyAim(lag));
      if (s.x >= 0.5) return i / 240;
    }
    return 1;
  };
  assert.ok(Math.abs(half(true) - 0.25) < 0.01, `慢半拍的标题一半路 ${(half(true) * 1000).toFixed(0)} 毫秒`);
  assert.ok(half(true) - half(false) > 0.04, `不慢半拍的 ${(half(false) * 1000).toFixed(0)} 毫秒`);
});

test("多久只剩不到 1 像素：路越长越久，频率越高越快", () => {
  const t = (d: number, f = FLY.freq) => settleTime(d, f, flyAim(false), 1);
  assert.equal(t(0.5), 0);
  assert.ok(t(650) > t(77));
  assert.ok(t(77, 2) > t(77, 3));
});

test("多久动了超过 1 像素：路越长越早看得出在动", () => {
  const t = (d: number) => startTime(d, FLY.freq, flyAim(false), 1);
  assert.equal(t(0.5), 0);
  assert.ok(t(650) < t(77));
});

test("看着同时出发、同时到：路短的部分起步干脆、频率调低，停住对齐到一帧内，起步差不到 20 毫秒（眼睛分不出先后）", () => {
  const still = 1;
  const far = 650;
  const near = 77;
  const frame = 1 / 120;
  for (const lag of [false, true]) {
    const aim = flyAim(lag);
    const [k, aimK] = matchPart(near, far, still, FLY.freq, aim, ROUTE.sharp);
    const tight = flyAim(lag, aimK);
    assert.ok(k < 1 && k > 0.2, `频率倍数 ${k}`);
    assert.ok(aimK <= 1 && (tight.aim ?? 0) + (tight.lead ?? 0) >= ROUTE.sharp - 1e-12, `瞄准点倍数 ${aimK}`);
    const stopFar = settleTime(far, FLY.freq, aim, still);
    const stopNear = settleTime(near, FLY.freq * k, tight, still);
    assert.ok(Math.abs(stopFar - stopNear) < frame, `看着停住差 ${((stopNear - stopFar) * 1000).toFixed(1)}ms`);
    const startFar = startTime(far, FLY.freq, aim, still);
    const startNear = startTime(near, FLY.freq * k, tight, still);
    assert.ok(startNear - startFar < 0.02, `看着动起来晚了 ${((startNear - startFar) * 1000).toFixed(1)}ms`);
    // 只调频率、不调瞄准点的话，起步要晚得多：这正是「年份起步慢」
    const onlyPace = startTime(near, FLY.freq * k, aim, still);
    assert.ok(onlyPace - startNear > frame, "起步没有变干脆");
  }
});

test("看着同时出发、同时到：路最长的那部分、和已经只剩不到 1 像素的，都不用调", () => {
  assert.deepEqual(matchPart(650, 650, 1, FLY.freq, flyAim(false), ROUTE.sharp), [1, 1]);
  assert.deepEqual(matchPart(0.5, 650, 1, FLY.freq, flyAim(false), ROUTE.sharp), [1, 1]);
});

test("迁就别人的停住时刻：从静止起步的那部分求出频率，正好在那一刻只剩不到 1 像素（快一点、慢一点都行）", () => {
  // 平常的手感下 600 像素 0.57 秒停住、77 像素 0.45 秒。瞄准点那几级不跟着频率变快，停住的时间有下限（频率翻倍 600 像素
  // 也要 0.48 秒），引擎里也只用它放慢。
  for (const [d, stop] of [
    [600, 0.52],
    [600, 0.9],
    [77, 0.6],
  ] as const) {
    const k = paceTo(d, stop, 1, FLY.freq, flyAim(false), 2);
    const t = settleTime(d, FLY.freq * k, flyAim(false), 1);
    assert.ok(Math.abs(t - stop) < 1 / 120, `路长 ${d}、要在 ${stop}s 停住，实际 ${t.toFixed(3)}s`);
  }
});

test("卷开的边：进度 0 什么都看不见，进度 1 卷过屏幕上看得见的那一段再加软边；只卷屏幕上那一段", () => {
  // 正文顶在屏幕 300 处，高 5000，屏幕高 800：看得见的是 500 像素，加软边 48
  assert.equal(rollEdge(0, 300, 5000, 800, 48), 0);
  assert.equal(rollEdge(1, 300, 5000, 800, 48), 548);
  assert.equal(rollEdge(0.5, 300, 5000, 800, 48), 274);
  // 正文比屏幕上剩下的还短：卷到它的底就够
  assert.equal(rollEdge(1, 300, 200, 800, 48), 248);
  // 进度冲出 0 到 1 之外也不越界
  assert.equal(rollEdge(1.2, 300, 5000, 800, 48), 548);
  assert.equal(rollEdge(-0.1, 300, 5000, 800, 48), 0);
});

test("卷开：页面已经滚到一半（这块的顶在屏幕上面），从屏幕顶上往下卷，不在屏幕外面卷完", () => {
  // 正文顶在 -1700：边从 1700（屏幕顶）起，卷满到屏幕底再加软边
  assert.equal(rollEdge(0, -1700, 5000, 800, 48), 1700);
  assert.equal(rollEdge(0.5, -1700, 5000, 800, 48), 1700 + 424);
  assert.equal(rollEdge(1, -1700, 5000, 800, 48), 1700 + 848);
  // 只剩一小截在屏幕上：卷到它的底就够
  assert.equal(rollEdge(1, -4900, 5000, 800, 48), 5000 + 48);
  // 屏幕顶刚好过了正文的顶：和顶在 0 的时候接得上
  assert.ok(Math.abs(rollEdge(0.5, -0.001, 5000, 800, 48) - rollEdge(0.5, 0, 5000, 800, 48)) < 0.01);
});

// 看得见的那一条：顶栏底下 86 到屏幕底 768。
test("看得见：整个在那一条里", () => {
  assert.equal(inView(200, 240, 86, 768, ROUTE.seen), true);
});

test("看不见：读到一半，标题滚到顶栏上面一千多像素", () => {
  assert.equal(inView(-1059, -1019, 86, 768, ROUTE.seen), false);
});

test("藏在顶栏底下的不算：屏幕里面，但被顶栏盖着", () => {
  assert.equal(inView(20, 60, 86, 768, ROUTE.seen), false);
});

test("露出一半正好算，差一点不算", () => {
  assert.equal(inView(66, 106, 86, 768, 0.5), true);
  assert.equal(inView(65, 105, 86, 768, 0.5), false);
  assert.equal(inView(748, 788, 86, 768, 0.5), true);
  assert.equal(inView(749, 789, 86, 768, 0.5), false);
});

test("没有高度的算看不见", () => {
  assert.equal(inView(300, 300, 86, 768, ROUTE.seen), false);
});

test("从哪一处走的按「同一个地址的第几个链接」记：文章页上组目录里的下一篇是第 0 个，文末的「下一篇」是第 1 个", () => {
  const hrefs = ["/posts/a/", "/posts/c/", "/posts/d/", "#x", "/posts/c/", "/"];
  assert.equal(nthSame(hrefs, 1), 0);
  assert.equal(nthSame(hrefs, 4), 1);
  assert.equal(nthSame(hrefs, 0), 0);
  assert.equal(nthSame(hrefs, 5), 0);
});
