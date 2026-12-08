import assert from "node:assert/strict";
import { test } from "node:test";
import { FLY, flyAim, ROUTE } from "./feel.ts";
import { Spring, SUB } from "./spring.ts";
import { aimAt, handOver, matchPart, moveEnd, paceTo, settleTime, slowTo, startTime, stopOf, type Flying } from "./whole.ts";

const FRAME = 1 / 60;
const W = 2 * Math.PI * FLY.freq;

/** 从 0 朝 `to` 飞了 `n` 帧的一根弹簧（换页的手感）。 */
function flown(to: number, n: number): Spring {
  const s = new Spring(0);
  for (let i = 0; i < n; i++) s.step(to, FLY.freq, FRAME, flyAim(false));
  return s;
}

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

test("半路被接手，新目标在背后（掉头）：瞄准点从此刻出发，速度留着，不记加速度", () => {
  const s = flown(400, 10);
  const { x, v } = s;
  assert.ok(v > 0 && s.aim > x, "正往前飞，瞄准点在前面");
  assert.equal(handOver(s, -100, s.accel(W)), undefined);
  assert.equal(s.x, x);
  assert.equal(s.v, v);
  assert.equal(s.aim, x, "瞄准点回到此刻的位置：不留往原处去的那股劲");
  assert.ok(s.pre.every((q) => q === x), "前面几级也从此刻出发");
});

test("半路被接手，新目标还在前面：瞄准点各级原样接着，越过新目标的截到新目标，记下此刻的加速度", () => {
  // 新目标更远：什么都不用截。
  const far = flown(400, 10);
  const kept = [far.aim, ...far.pre];
  const a = far.accel(W);
  assert.equal(handOver(far, 900, a), a);
  assert.deepEqual([far.aim, ...far.pre], kept);
  // 新目标就在眼前（比瞄准点还近）：越过它的那几级截到它。
  const near = flown(400, 10);
  const to = near.x + 3;
  assert.ok(near.aim > to);
  const b = near.accel(W);
  assert.equal(handOver(near, to, b), b, "给回的是接手之前读的那个加速度");
  assert.ok(near.aim <= to && near.pre.every((q) => q <= to), "没有哪一级还在新目标前面");
});

test("频率倍数定下来以后摆瞄准点：此刻的加速度正好是接手时记下的；掉头的那根（没记）不动", () => {
  const s = flown(400, 10);
  const a = s.accel(W);
  // 这一程放慢到 0.7 倍：同一个瞄准点按新的角频率读，加速度就变了；按记下的加速度重摆以后接得上。
  const fr = FLY.freq * 0.7;
  const w = 2 * Math.PI * fr;
  assert.ok(Math.abs(s.accel(w) - a) > 1, "不重摆的话加速度对不上");
  aimAt(s, a, 900, fr);
  assert.ok(Math.abs(s.accel(w) - a) < 1e-6, `重摆以后差 ${s.accel(w) - a}`);
  const turned = flown(400, 10);
  const before = turned.aim;
  aimAt(turned, undefined, 900, fr);
  assert.equal(turned.aim, before);
});

test("照此刻的状态往下推多久停住：不动弹簧本身；已经在终点的是 0；从静止出发的和 settleTime 差不到一步", () => {
  const o = flyAim(false);
  const rest: Flying = { x: new Spring(120), y: new Spring(40), tx: 120, ty: 40 };
  assert.equal(stopOf(rest, FLY.freq, o, 1), 0);
  const f: Flying = { x: new Spring(0), y: new Spring(0), tx: 300, ty: 400 };
  const t = stopOf(f, FLY.freq, o, 1);
  assert.ok(Math.abs(t - settleTime(500, FLY.freq, o, 1)) < SUB, `直线 500 像素：${t.toFixed(3)}s`);
  assert.deepEqual([f.x.x, f.x.v, f.x.aim, f.y.x, f.y.v, f.y.aim], [0, 0, 0, 0, 0, 0], "推的是副本");
  // 飞到一半的：剩下的路短了，停得比从头走早。
  const mid: Flying = { x: flown(300, 12), y: flown(400, 12), tx: 300, ty: 400 };
  assert.ok(stopOf(mid, FLY.freq, o, 1) < t);
});

test("放慢去等别人：倍数在下限和 1 之间，用它正好在那一刻停住；够不着就停在下限，本来就比那一刻晚的不放慢", () => {
  const o = flyAim(false);
  const make = (): Flying => ({ x: flown(300, 12), y: flown(400, 12), tx: 300, ty: 400 });
  const own = stopOf(make(), FLY.freq, o, 1);
  // 等一个比自己晚 0.1 秒停的同伴。
  const k = slowTo(make(), own + 0.1, FLY.freq, o, 1, ROUTE.slack);
  assert.ok(k > ROUTE.slack && k < 1, `倍数 ${k}`);
  assert.ok(Math.abs(stopOf(make(), FLY.freq * k, o, 1) - (own + 0.1)) < 1 / 120);
  // 同伴晚得多：最多慢到下限。
  assert.equal(slowTo(make(), own + 5, FLY.freq, o, 1, ROUTE.slack), ROUTE.slack);
  // 同伴比自己还早停：不加速，倍数贴着 1。
  assert.ok(slowTo(make(), own - 0.1, FLY.freq, o, 1, ROUTE.slack) > 0.999);
});

test("终点挪了：没挪的不碰；挪近的截掉越过新终点的瞄准点；已经越过的从此刻往回；掉了头还在往外滑的不丢往回拉的劲", () => {
  const o = flyAim(false);
  const fly = (to: number, n: number): Spring => {
    const s = new Spring(0);
    for (let i = 0; i < n; i++) s.step(to, FLY.freq, 1 / 60, o);
    return s;
  };
  const all = (s: Spring): number[] => [s.x, s.v, s.aim, ...s.pre];
  // 没挪：一点不碰。
  const same = fly(400, 18);
  const was = all(same);
  moveEnd(same, 400, 400.004);
  assert.deepEqual(all(same), was);
  // 飞到后半程终点挪近 10：截了以后几乎不冲过新终点，不截要冲过去两像素多。
  const over = (s: Spring, to: number): number => {
    let most = 0;
    for (let i = 0; i < 90; i++) {
      s.step(to, FLY.freq, 1 / 60, o);
      most = Math.max(most, s.x - to);
    }
    return most;
  };
  const cut = fly(400, 18);
  moveEnd(cut, 400, 390);
  const [oc, or] = [over(cut, 390), over(fly(400, 18), 390)];
  assert.ok(oc < 0.5 && or > 2, `截了冲过 ${oc.toFixed(3)}，不截 ${or.toFixed(3)}`);
  // 已经越过新终点：瞄准点各级回到此刻的位置，从这里往回走。
  const past = fly(400, 24);
  moveEnd(past, 400, past.x - 20);
  assert.ok(past.aim === past.x && past.pre.every((q) => q === past.x));
  // 掉了头、东西还在靠惯性往外滑：瞄准点已经往回了，终点小挪时不动它。
  const turned = fly(400, 10);
  turned.release(turned.v);
  turned.step(0, FLY.freq, 1 / 60, o);
  assert.ok(turned.v > 0 && turned.aim < turned.x, "还在往外滑，瞄准点已经往回");
  const kept = all(turned);
  moveEnd(turned, 0, 3);
  assert.deepEqual(all(turned), kept);
  // 瞄准点被摆到了身后（此刻刹得急），前面几级还朝着终点：终点挪近一点，不能当成越过了、把各级都拉回来。
  const braking = fly(400, 14);
  braking.aimFor(-120000, 2 * Math.PI * FLY.freq);
  assert.ok(braking.aim < braking.x && braking.pre.every((q) => q > braking.x), "最后一级在身后，前面几级在前面");
  const aim = braking.aim;
  moveEnd(braking, 400, 395);
  assert.equal(braking.aim, aim);
  assert.ok(braking.pre.every((q) => q > braking.x && q <= 395), "前面几级还在前面，只是越过新终点的截到了新终点");
});
