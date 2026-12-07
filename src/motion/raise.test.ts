import assert from "node:assert/strict";
import { test } from "node:test";
import { shareOf } from "./raise.ts";

const ROOM = 32;
/** 页面滚到的地方：比屏幕高很多的页面，离顶很远。 */
const Y = 2000;

test("读到底了长高：全算到滚动上，页面的底贴着屏幕的底", () => {
  assert.equal(shareOf(115, 490, 0, Y, ROOM), 1);
  // 页面实际滚到的地方按屏幕像素取整，差不到一像素也算到底了。
  assert.equal(shareOf(115, 490, 0.67, Y, ROOM), 1);
  // 缩到 80%：滚动一步 1.25 像素，差一步也算。
  assert.equal(shareOf(115, 490, 1.25, Y, ROOM, 1.25), 1);
});

test("没读到底长高：不动滚动，往下长", () => {
  assert.equal(shareOf(115, 490, 2, Y, ROOM), 0);
  assert.equal(shareOf(115, 490, 400, Y, ROOM), 0);
});

test("页面还没比屏幕高：不动滚动（滚动的上限要等页面撑满屏幕才涨，按比例跟会半路换方向）", () => {
  assert.equal(shareOf(115, 490, 0, 0, ROOM), 0);
});

test("离顶栏太近：只挤到上沿离顶栏 room 那么远，剩下的往下长", () => {
  const k = shareOf(115, 70, 0, Y, ROOM);
  assert.ok(Math.abs(70 - k * 115 - ROOM) < 1e-9, `上沿停在 ${70 - k * 115}`);
  assert.equal(shareOf(115, 20, 0, Y, ROOM), 0);
  // 上沿已经在顶栏底下：不管，交给浏览器的滚动锚定。
  assert.equal(shareOf(115, -10, 0, Y, ROOM), 0);
});

test("变矮：到了底全算上，离底够远不算，最多滚回顶上", () => {
  assert.equal(shareOf(-115, 300, 0, Y, ROOM), 1);
  assert.equal(shareOf(-115, 300, 115, Y, ROOM), 0);
  assert.equal(shareOf(-115, 300, 500, Y, ROOM), 0);
  // 页面只滚得动 40：收 115 时最多跟 40。
  assert.ok(Math.abs(shareOf(-115, 300, 0, 40, ROOM) * 115 - 40) < 1e-9);
});

test("来去同路：挤上去几成，收回来正好是那几成", () => {
  for (const top of [40, 70, 100, 140]) {
    const d = 115;
    const up = shareOf(d, top, 0, Y, ROOM);
    // 长完以后：滚动多走了 up·d，页面变长了 d，离底还差 (1 − up)·d；上沿往上挪了 up·d。
    const down = shareOf(-d, top - up * d, (1 - up) * d, Y + up * d, ROOM);
    assert.ok(Math.abs(down - up) < 1e-9, `上沿 ${top}：去 ${up}，回 ${down}`);
  }
});

test("半路掉头一次：按此刻还差多少算，和来时同一个比例，速度不突变", () => {
  const d = 115;
  const up = shareOf(d, 70, 0, Y, ROOM);
  // 长了 40 就掉头：离底差 (1 − up)·40，要缩回去 40。
  const back = shareOf(-40, 70 - up * 40, (1 - up) * 40, Y + up * 40, ROOM);
  assert.ok(Math.abs(back - up) < 1e-9);
});

test("去、回、再去：再去时按此刻重算会变成 0，所以同一程里掉头要沿用一开始的比例", () => {
  const d = 115;
  const up = shareOf(d, 70, 0, Y, ROOM);
  assert.ok(up > 0 && up < 1);
  // 长了 60，缩回 30（同一个比例，离底差 (1 − up)·30），再点回来：
  const again = shareOf(d - 30, 70 - up * 30, (1 - up) * 30, Y + up * 30, ROOM);
  assert.equal(again, 0, "重算的话上面的东西在掉头那一帧从 up·v 一下刹住");
});

test("变得太少不算", () => {
  assert.equal(shareOf(0.2, 490, 0, Y, ROOM), 0);
});
