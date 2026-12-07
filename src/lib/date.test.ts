import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, byYear, fullDate, monthDay, ymd } from "./date.ts";

const d = (s: string) => new Date(s);

test("按 UTC 取年月日：frontmatter 的日期不会因为时区差一天", () => {
  assert.equal(ymd(d("2026-12-02")), "2026-12-02");
  assert.equal(monthDay(d("2026-01-09")), "1 月 9 日");
  assert.equal(fullDate(d("2026-12-02")), "2026 年 12 月 2 日");
});

test("按年分组：年份从新到旧，组内顺序不变", () => {
  const items = [
    { id: "a", date: d("2026-12-01") },
    { id: "b", date: d("2025-03-01") },
    { id: "c", date: d("2026-02-01") },
  ];
  const groups = byYear(items);
  assert.deepEqual(
    groups.map(([y, g]) => [y, g.map((i) => i.id)]),
    [
      [2026, ["a", "c"]],
      [2025, ["b"]],
    ],
  );
  assert.deepEqual(byYear([]), []);
});

test("评论的时间：刚刚、几分钟、几小时、几天前，再早写日期，今年的不写年", () => {
  const now = new Date(2026, 11, 7, 12, 0, 0);
  const before = (s: number) => new Date(now.getTime() - s * 1000);
  assert.equal(ago(before(30), now), "刚刚");
  assert.equal(ago(before(-5), now), "刚刚", "钟差一点、时间在未来也算刚刚");
  assert.equal(ago(before(61), now), "1 分钟前");
  assert.equal(ago(before(3 * 3600 + 5), now), "3 小时前");
  assert.equal(ago(before(2 * 86400), now), "2 天前");
  assert.equal(ago(new Date(2026, 2, 9), now), "3 月 9 日");
  assert.equal(ago(new Date(2025, 2, 9), now), "2025 年 3 月 9 日");
});
