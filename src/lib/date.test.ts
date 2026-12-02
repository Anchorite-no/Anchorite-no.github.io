import assert from "node:assert/strict";
import { test } from "node:test";
import { byYear, fullDate, monthDay, ymd } from "./date.ts";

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
