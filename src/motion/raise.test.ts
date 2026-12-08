import assert from "node:assert/strict";
import { test } from "node:test";
import { shareOf } from "./raise.ts";

const ROOM = 32;
/** 页面滚到的地方：比屏幕高很多的页面，离顶很远。 */
const Y = 2000;

test("长完放得下：不动滚动，你点的东西留在手底下，到没到底都一样", () => {
  // 长 150，长完下沿离界线还有 20（over 是负的）。
  assert.equal(shareOf(150, 400, -20, 0, Y, ROOM), 0);
  assert.equal(shareOf(150, 400, -20, 300, Y, ROOM), 0);
});

test("长完放不下：超出界线的那一截摊成这一程的比例，到没到底都一样", () => {
  assert.ok(Math.abs(shareOf(150, 400, 60, 0, Y, ROOM) * 150 - 60) < 1e-9);
  assert.ok(Math.abs(shareOf(150, 400, 60, 500, Y, ROOM) * 150 - 60) < 1e-9);
  // 整个都放不下（开之前下沿就在屏幕底下）：最多跟满。
  assert.equal(shareOf(150, 400, 400, 0, Y, ROOM), 1);
});

test("护栏：要看得见的那一块不挤到顶栏下 room 以内，剩下的往下长", () => {
  const k = shareOf(150, 70, 120, 0, Y, ROOM);
  assert.ok(Math.abs(70 - k * 150 - ROOM) < 1e-9, `上沿停在 ${70 - k * 150}`);
  assert.equal(shareOf(150, 20, 120, 0, Y, ROOM), 0);
  // 上沿已经在顶栏底下：不管，交给浏览器的滚动锚定。
  assert.equal(shareOf(150, -10, 120, 0, Y, ROOM), 0);
});

test("在屏幕下面看不见：只有刚压在屏幕底下 room 以内的才抬，越往下越少，连续地减到 0", () => {
  const d = 120;
  // 看得见（hidden ≤ 0）：照旧，整个放不下就抬满。
  assert.equal(shareOf(d, 900, 300, 0, Y, ROOM, -10), 1);
  assert.equal(shareOf(d, 900, 300, 0, Y, ROOM, 0), 1);
  // 屏幕底以外 1 像素：和以内只差一点，不一刀切。
  assert.ok(Math.abs(shareOf(d, 900, 300, 0, Y, ROOM, 1) - (1 - 1 / ROOM)) < 1e-9);
  // 下面 room 的一半：抬一半。
  assert.ok(Math.abs(shareOf(d, 900, 300, 0, Y, ROOM, ROOM / 2) - 0.5) < 1e-9);
  // 过了 room、两屏以外：不抬。
  assert.equal(shareOf(d, 900, 300, 0, Y, ROOM, ROOM), 0);
  assert.equal(shareOf(d, 900, 300, 0, Y, ROOM, 1400), 0);
  // 一路往下，抬的量单调减小，每一像素少 1 / room 成。
  let last = 1;
  for (let h = 0; h <= ROOM + 5; h++) {
    const k = shareOf(d, 900, 300, 0, Y, ROOM, h);
    assert.ok(k <= last + 1e-12 && last - k <= 1 / ROOM + 1e-9, `${h}: ${k}`);
    last = k;
  }
});

test("白抬（抬了还露不出它）最多不到 room·d / (room + d)，比 room 小，和长多高几乎无关", () => {
  for (const d of [40, 120, 600]) {
    let worst = 0;
    // 步长按坡度定：每一步抬的量变不到 0.25 像素，才找得到白抬最多的那一点（长 600 时一像素差 19）。
    for (let h = 0; h <= ROOM; h += (0.25 * ROOM) / d) {
      const s = shareOf(d, 900, 10 * d, 0, Y, ROOM, h) * d;
      if (s <= h) worst = Math.max(worst, s);
    }
    const bound = (ROOM * d) / (ROOM + d);
    assert.ok(worst <= bound + 1e-9 && bound < ROOM, `长 ${d}：白抬最多 ${worst.toFixed(2)}，上界 ${bound.toFixed(2)}`);
    assert.ok(worst > bound - 1, `长 ${d}：上界该是贴着的（${worst.toFixed(2)} 对 ${bound.toFixed(2)}）`);
  }
});

test("页面还没比屏幕高：不动滚动（滚动的上限要等页面撑满屏幕才涨，按比例跟会半路换方向）", () => {
  assert.equal(shareOf(150, 400, 60, 0, 0, ROOM), 0);
});

test("变矮：只落回不得不落的，最多滚回顶上", () => {
  assert.equal(shareOf(-115, 300, 0, 0, Y, ROOM), 1);
  assert.equal(shareOf(-115, 300, 0, 115, Y, ROOM), 0);
  assert.equal(shareOf(-115, 300, 0, 500, Y, ROOM), 0);
  // 页面只滚得动 40：收 115 时最多跟 40。
  assert.ok(Math.abs(shareOf(-115, 300, 0, 0, 40, ROOM) * 115 - 40) < 1e-9);
});

test("来去同路：到底时打开挤上去几成，收回来正好是那几成", () => {
  for (const over of [10, 60, 140]) {
    const d = 150;
    const up = shareOf(d, 400, over, 0, Y, ROOM);
    // 开完：滚动多走 up·d，页面长了 d，离底差 (1 − up)·d。
    const down = shareOf(-d, 400 - up * d, 0, (1 - up) * d, Y + up * d, ROOM);
    assert.ok(Math.abs(down - up) < 1e-9, `超出 ${over}：去 ${up}，回 ${down}`);
  }
});

test("半路掉头一次：按此刻还差多少算，和来时同一个比例，速度不突变", () => {
  const d = 150;
  const up = shareOf(d, 400, 60, 0, Y, ROOM);
  // 长了 40 就掉头：离底差 (1 − up)·40，要缩回去 40。
  const back = shareOf(-40, 400 - up * 40, 0, (1 - up) * 40, Y + up * 40, ROOM);
  assert.ok(Math.abs(back - up) < 1e-9);
});

test("去、回、再去：再去时按此刻重算会不一样，所以同一程里掉头要沿用一开始的比例", () => {
  const d = 150;
  const up = shareOf(d, 400, 60, 0, Y, ROOM);
  assert.ok(up > 0 && up < 1);
  // 长了 60，缩回 30，再点回来：框下沿此刻比一开始低 30 − 30·up，按此刻重算出来的比例和 up 不一样。
  const again = shareOf(d - 30, 400 - up * 30, 60 - 30 + up * 30, (1 - up) * 30, Y + up * 30, ROOM);
  assert.notEqual(again.toFixed(6), up.toFixed(6));
});

test("变得太少不算", () => {
  assert.equal(shareOf(0.2, 400, 60, 0, Y, ROOM), 0);
});

test("贴底（文末的框）读到了底：长出来的整截都往上挤，框的底边不动；离底远了还是只挤放不下的", () => {
  // 长 115，长完下沿离界线还有 5（放得下）：读到了底也整截往上挤。
  assert.equal(shareOf(115, 600, -5, 0, Y, ROOM, 0, 1), 1);
  // 不贴底的同一处：放得下就不动。
  assert.equal(shareOf(115, 600, -5, 0, Y, ROOM, 0, 0), 0);
  // 护栏照旧：上沿只挤到顶栏下 room。
  const k = shareOf(115, 100, -5, 0, Y, ROOM, 0, 1);
  assert.ok(Math.abs(100 - k * 115 - ROOM) < 1e-9, `上沿停在 ${100 - k * 115}`);
  // 收起和别的一样：到底时打开挤上去几成，收回来正好是那几成（读到底是 1）。
  assert.equal(shareOf(-115, 600, 0, 0, Y + 115, ROOM, 0, 1), 1);
});

test("贴底的程度连续：差几像素只差一点，不一刀切", () => {
  // 贴底的程度 s 从 1 连续减到 0（kOf 按离底的距离给），k 跟着连续减，到 0 时就是只挤放不下的。
  const at = (s: number) => shareOf(115, 600, -5, 0, Y, ROOM, 0, s);
  assert.equal(at(1), 1);
  assert.equal(at(0), 0);
  let last = at(1);
  for (let s = 1; s >= 0; s -= 1 / 64) {
    const k = at(s);
    assert.ok(k <= last + 1e-12, "离底越远挤得越少");
    assert.ok(last - k < 0.02, `相邻两档只差一点（${last} → ${k}）`);
    last = k;
  }
  // 本来就放不下的：贴底只会让它挤得更多，不会更少。
  assert.ok(shareOf(115, 600, 60, 0, Y, ROOM, 0, 0.5) >= shareOf(115, 600, 60, 0, Y, ROOM, 0, 0));
});
