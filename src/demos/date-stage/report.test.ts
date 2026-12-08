import assert from "node:assert/strict";
import { test } from "node:test";
import { sentence, type Kind, type Measured } from "./report.ts";

const part = (kind: Kind, moved: number, still: number, o: Partial<Measured> = {}): Measured => ({
  kind,
  moved,
  still,
  turned: false,
  d0: 0,
  far: 0,
  ...o,
});

test("从静止起步：按年份、月日、标题的顺序写，第一样写全", () => {
  const parts = [part("title", 4 / 60, 40 / 60), part("md", 0, 30 / 60), part("year", 1 / 60, 30 / 60)];
  assert.equal(
    sentence({ to: "post", turn: false, parts }),
    "打开：年份第 1 帧动起来、第 30 帧停住；月日第 0、30 帧；标题第 4、40 帧。",
  );
});

test("返回；帧数四舍五入，还没量到的（-1）写成第 0 帧", () => {
  const parts = [part("md", 0.5 / 60 + 1e-9, -1), part("title", 2.4 / 60, 20.6 / 60)];
  assert.equal(sentence({ to: "list", turn: false, parts }), "返回：月日第 1 帧动起来、第 0 帧停住；标题第 2、21 帧。");
});

test("半路掉头：只说日期两样第几帧停住、差几帧，标题不提", () => {
  const parts = [part("title", 0, 50 / 60), part("md", 0, 31 / 60), part("year", 0, 34 / 60)];
  assert.equal(sentence({ to: "list", turn: true, parts }), "掉头以后：年份第 34 帧停住，月日第 31 帧，差 3 帧。");
});

test("半路掉头：同一帧停住", () => {
  const parts = [part("md", 0, 31 / 60), part("year", 0, 31 / 60)];
  assert.equal(sentence({ to: "post", turn: true, parts }), "掉头以后：年份第 31 帧停住，月日第 31 帧，同一帧。");
});

test("半路掉头：顺着原方向冲出去最多的那一样，冲出不到半像素不提", () => {
  const parts = [
    part("md", 0, 31 / 60, { turned: true, d0: 100, far: 112.6 }),
    part("year", 0, 33 / 60, { turned: true, d0: 50, far: 70 }),
  ];
  assert.equal(
    sentence({ to: "list", turn: true, parts }),
    "掉头以后：年份第 33 帧停住，月日第 31 帧，差 2 帧；年份顺着原方向多冲了 20 像素。",
  );
  const small = [part("year", 0, 33 / 60, { turned: true, d0: 50, far: 50.4 })];
  assert.equal(sentence({ to: "list", turn: true, parts: small }), "掉头以后：年份第 33 帧停住。");
});
