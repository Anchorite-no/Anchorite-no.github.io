import assert from "node:assert/strict";
import { test } from "node:test";
import { Spring } from "./spring.ts";

const FRAME = 1 / 60;

test("临界阻尼：不冲过头，最后停住", () => {
  for (const freq of [2.6, 3, 16]) {
    const s = new Spring(0);
    for (let i = 0; i < 240; i++) {
      s.step(1, freq, FRAME);
      assert.ok(s.x <= 1 + 1e-4, `${freq} Hz 冲过头了：${s.x}`);
    }
    assert.ok(s.settled(1, 1e-3), `${freq} Hz 停不住`);
  }
});

test("掉头：瞄准点不在此刻到新目标这一段上", () => {
  const s = new Spring(0);
  for (let i = 0; i < 6; i++) s.step(100, 3, FRAME);
  assert.ok(s.aim > s.x, "正往 100 去，瞄准点在前面");
  assert.equal(s.reversing(200), false, "同向、更远：不是掉头");
  assert.equal(s.reversing(-50), true, "新目标在背后：掉头");
  assert.equal(s.reversing((s.x + s.aim) / 2), true, "新目标比瞄准点近：瞄准点已经越过它");
  assert.equal(new Spring(10).reversing(20), false, "静止的（瞄准点就在此刻的位置）：不算掉头");
});

test("出手：一起步最快，每帧走的越来越少，不冲过头", () => {
  const s = new Spring(0);
  s.launch(100, 3);
  let last = Infinity;
  for (let i = 0; i < 120; i++) {
    const was = s.x;
    s.step(100, 3, FRAME);
    const moved = s.x - was;
    assert.ok(moved <= last + 1e-4, `第 ${i} 帧中途加速了：${moved} > ${last}`);
    assert.ok(s.x <= 100 + 1e-3, `冲过头了：${s.x}`);
    last = moved;
  }
  assert.ok(s.settled(100, 1e-2));
});

test("出手的第一帧就走了一大截：同一帧看得见", () => {
  const launched = new Spring(0);
  launched.launch(100, 3);
  launched.step(100, 3, FRAME);
  const plain = new Spring(0);
  plain.step(100, 3, FRAME);
  assert.ok(launched.x > 20, `出手第一帧只走了 ${launched.x}`);
  assert.ok(launched.x > plain.x * 10, "出手应该比从静止起步快得多");
});

test("半路改目标：那一刻位置和速度都不跳", () => {
  const s = new Spring(0);
  for (let i = 0; i < 8; i++) s.step(100, 3, FRAME);
  const { x, v } = s;
  assert.ok(v > 1, "这时应该正在往前走");
  const a = Object.assign(new Spring(), s);
  const b = Object.assign(new Spring(), s);
  a.step(-50, 3, 1e-4);
  b.step(-50, 3, 1e-5);
  // 这一瞬间只按原来的速度往前走 v·dt，没有因为换了目标而跳。
  assert.ok(Math.abs(b.x - x - v * 1e-5) < Math.abs(v) * 1e-6, `位置跳了：${x} -> ${b.x}`);
  const dvA = Math.abs(a.v - v);
  const dvB = Math.abs(b.v - v);
  assert.ok(dvB < dvA * 0.2, `速度跳了：走 0.1 毫秒变 ${dvA}，走 0.01 毫秒还变 ${dvB}`);
});

test("半路改目标：加速度也连续（瞄准点在起作用）", () => {
  const s = new Spring(0);
  for (let i = 0; i < 30; i++) s.step(0, 3, FRAME);
  // 静止时目标一下跳到 100：第一小步的速度变化应当很小，而不是猛地一蹬。
  const before = s.v;
  s.step(100, 3, 1e-3);
  const kick = Math.abs(s.v - before);
  const raw = new Spring(0);
  raw.step(100, 3, 1e-3, { aim: 0 });
  assert.ok(kick < Math.abs(raw.v) * 0.1, `起步一蹬太猛：${kick}`);
});

test("卡了很久的一帧不会炸", () => {
  const s = new Spring(0);
  for (let i = 0; i < 20; i++) {
    s.step(100, 3, 0.25);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.v));
    assert.ok(s.x <= 100 + 1e-3, `冲过头了：${s.x}`);
  }
  assert.ok(s.settled(100, 1e-2));
});

test("阻尼比小于 1：冲过头一点再回来，最后停住", () => {
  const s = new Spring(0);
  let peak = 0;
  for (let i = 0; i < 300; i++) {
    s.step(1, 3, FRAME, { zeta: 0.5 });
    peak = Math.max(peak, s.x);
  }
  assert.ok(peak > 1.02, `应该冲过头：${peak}`);
  assert.ok(s.settled(1, 1e-3));
});

test("压短时间轴：快得多，但不冲过头", () => {
  const fast = new Spring(0);
  const slow = new Spring(0);
  let frames = -1;
  for (let i = 0; i < 120; i++) {
    fast.step(1, 2.6, FRAME, { pace: 24 });
    slow.step(1, 2.6, FRAME);
    assert.ok(fast.x <= 1 + 1e-4, `冲过头了：${fast.x}`);
    assert.ok(fast.x >= slow.x - 1e-4, `第 ${i} 帧比不压的还慢`);
    if (frames < 0 && fast.x >= 0.9) frames = i;
  }
  assert.ok(frames >= 0 && frames <= 2, `压了 24 倍还要 ${frames} 帧到 0.9`);
});

test("松手：手的速度原样交给弹簧", () => {
  const s = new Spring(0);
  s.hold(40);
  s.release(-800);
  assert.equal(s.x, 40);
  assert.equal(s.v, -800);
  s.step(0, 3, 1e-4);
  assert.ok(Math.abs(s.v + 800) < 5, `松手后速度跳了：${s.v}`);
});

test("换坐标系：位置和瞄准点一起挪，速度不变", () => {
  const s = new Spring(0);
  for (let i = 0; i < 5; i++) s.step(100, 3, FRAME);
  const { x, v, aim } = s;
  s.shift(-30);
  assert.equal(s.x, x - 30);
  assert.equal(s.aim, aim - 30);
  assert.equal(s.v, v);
});

test("瞄准点多过几级低通：前面几级也跟着平移、松手、拿住、出手，复制一根往下推和它本身一样", () => {
  const o = { aim: 0.04, stages: 4 };
  const s = new Spring(0);
  for (let i = 0; i < 6; i++) s.step(100, 3.6, FRAME, o);
  assert.equal(s.pre.length, 3);
  assert.ok(s.pre[0] > s.pre[1] && s.pre[1] > s.pre[2] && s.pre[2] > s.aim && s.aim > s.x, "离目标越近的一级走得越前");
  const pre = s.pre.slice();
  s.shift(-30);
  s.pre.forEach((a, j) => assert.equal(a, pre[j] - 30));
  const copy = s.clone();
  copy.step(100, 3.6, FRAME, o);
  s.step(100, 3.6, FRAME, o);
  assert.deepEqual([copy.x, copy.v, copy.aim, ...copy.pre], [s.x, s.v, s.aim, ...s.pre]);
  const all = (xs: number[], v: number): boolean => xs.every((a) => a === v);
  s.release(s.v);
  assert.ok(all(s.pre, s.x) && s.aim === s.x, "松手：每一级都从此刻出发");
  s.hold(7);
  assert.ok(all(s.pre, 7));
  s.launch(50, 3);
  assert.ok(all(s.pre, 50));
});

test("瞄准点级数越多、各级和弹簧一样快，从静止起步越慢，加速和减速的时长越接近", () => {
  const shape = (stages: number) => {
    const w = 2 * Math.PI * 3.6;
    const s = new Spring(0);
    const v: number[] = [];
    let near = 0;
    for (let i = 1; i <= 240; i++) {
      const before = s.x;
      s.step(1, 3.6, FRAME, { aim: 1 / w, stages });
      v.push(s.x - before);
      if (!near && s.x >= 0.99) near = i;
    }
    const top = v.indexOf(Math.max(...v)) + 1;
    return { first: v[0], up: top, down: near - top };
  };
  const one = shape(1);
  const four = shape(4);
  assert.ok(four.first < one.first / 20, `第一帧：一级 ${one.first.toFixed(5)}，四级 ${four.first.toFixed(5)}`);
  assert.ok(four.up / four.down > (one.up / one.down) * 1.3, `加速:减速 一级 ${one.up}:${one.down}，四级 ${four.up}:${four.down}`);
});

test("慢半拍加在最外面那一级上：起步晚、到得晚", () => {
  const half = (lead: number) => {
    const s = new Spring(0);
    for (let i = 1; i < 240; i++) {
      s.step(1, 3.6, FRAME, { aim: 0.044, stages: 4, lead });
      if (s.x >= 0.5) return i;
    }
    return 240;
  };
  assert.ok(half(0.07) > half(0) + 2, `一半路：${half(0)} 帧，慢半拍 ${half(0.07)} 帧`);
});

test("按此刻速度重摆（cruise）：位置、速度、加速度都接得上，之后不急刹；全从此刻出发（release）会急刹", () => {
  const o = { aim: 0.044, stages: 4 };
  const fly = () => {
    const s = new Spring(0);
    for (let i = 0; i < 12; i++) s.step(400, 3.6, FRAME, o);
    return s;
  };
  const w = 2 * Math.PI * 3.6;
  const before = fly();
  const a = w * w * (before.aim - before.x) - 2 * w * before.v;
  // 接手后 8 帧（133 毫秒）里最慢的一帧：急刹的那一下在这里面；再往后是快到新目标时正常的减速，不算。
  const lowest = (s: Spring) => {
    let least = Infinity;
    for (let i = 0; i < 8; i++) {
      s.step(700, 3.6, FRAME, o);
      least = Math.min(least, s.v);
    }
    return least;
  };
  const kept = fly();
  kept.cruise(kept.v, a, 3.6, o);
  assert.ok(Math.abs(w * w * (kept.aim - kept.x) - 2 * w * kept.v - a) < 1e-6, "接手那一刻加速度变了");
  const braked = fly();
  braked.release(braked.v);
  const v0 = before.v;
  assert.ok(lowest(kept) > 0.95 * v0, `同向接手后速度掉到 ${(lowest(kept) / v0).toFixed(2)} 倍`);
  assert.ok(lowest(braked) < 0.2 * v0, "对照：从此刻出发会急刹、几乎停下");
});

test("同向接手、各级原样接着：刚起步就接手也接着加速；新目标就在眼前时截到新目标，冲过头不比立刻刹多", () => {
  const o = { aim: 1 / (2 * Math.PI * 3.6), stages: 4 };
  const fly = (n: number) => {
    const s = new Spring(0);
    for (let i = 0; i < n; i++) s.step(400, 3.6, FRAME, o);
    return s;
  };
  // 第 5 帧接手、新目标更远：每帧走的照样一帧比一帧多（按此刻速度重摆的话，刚起步那股劲就丢了）。
  const early = fly(5);
  early.clip(700);
  let last = early.v;
  for (let i = 0; i < 6; i++) {
    early.step(700, 3.6, FRAME, o);
    assert.ok(early.v > last, `第 ${i + 1} 帧速度没涨：${last.toFixed(0)} → ${early.v.toFixed(0)}`);
    last = early.v;
  }
  // 第 12 帧（快到最快）接手、新目标只在前面 5 像素：截了以后冲过头和立刻刹差不多；不截（或者按此刻速度一直匀速走着摆）要冲过去一大截。
  const over = (s: Spring, t: number) => {
    let most = 0;
    for (let i = 0; i < 60; i++) {
      s.step(t, 3.6, FRAME, o);
      most = Math.max(most, s.x - t);
    }
    return most;
  };
  const near = fly(12).x + 5;
  const cut = fly(12);
  cut.clip(near);
  const braked = fly(12);
  braked.release(braked.v);
  const [oc, ob, ok] = [over(cut, near), over(braked, near), over(fly(12), near)];
  assert.ok(oc < ob * 1.3, `截了冲过 ${oc.toFixed(1)}，立刻刹 ${ob.toFixed(1)}`);
  assert.ok(ok > 50, `对照：不截冲过 ${ok.toFixed(1)}`);
});
