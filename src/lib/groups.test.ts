import assert from "node:assert/strict";
import { test } from "node:test";
import { dirOf, groupOfDir, listEntries, newest, nextIn, postIdOf, readingOrder, slugOf } from "./groups.ts";

const d = (s: string) => new Date(s);

test("文章的 id 只看文件名：挪进一组以后网址不变", () => {
  assert.equal(postIdOf("how-this-blog-moves.md"), "how-this-blog-moves");
  assert.equal(postIdOf("co/pipeline-hazards.md"), "pipeline-hazards");
  assert.equal(postIdOf("courses\\co\\Pipeline Hazards.mdx"), "pipeline-hazards");
  assert.equal(postIdOf("co/x.md", "custom"), "custom");
});

test("文件名变成网址那一段：和 github-slugger 一样去标点、空格换成 -", () => {
  assert.equal(slugOf("Hello, World!"), "hello-world");
  assert.equal(slugOf("RISC-V 指令"), "risc-v-指令");
  assert.equal(slugOf("a_b"), "a_b");
});

test("文件夹：顶层是空串", () => {
  assert.equal(dirOf("a.md"), "");
  assert.equal(dirOf("co/a.md"), "co");
  assert.equal(dirOf("courses\\co\\a.md"), "courses/co");
});

test("属于哪一组：往上找最近的有 _group.md 的文件夹", () => {
  const groups = new Set(["co", "courses/os"]);
  assert.equal(groupOfDir("", groups), undefined);
  assert.equal(groupOfDir("co", groups), "co");
  assert.equal(groupOfDir("co/figs", groups), "co");
  assert.equal(groupOfDir("courses/os/week1", groups), "courses/os");
  assert.equal(groupOfDir("courses", groups), undefined);
  assert.equal(groupOfDir("sample-markdown", groups), undefined);
});

test("组里的阅读顺序：写了 order 的在前，没写的按日期从旧到新", () => {
  const items = [
    { id: "c", date: d("2026-10-01") },
    { id: "a", date: d("2026-09-01") },
    { id: "z", date: d("2026-12-01"), order: 1 },
    { id: "b", date: d("2026-09-01") },
  ];
  assert.deepEqual(
    readingOrder(items).map((i) => i.id),
    ["z", "a", "b", "c"],
  );
  assert.equal(newest(items).valueOf(), d("2026-12-01").valueOf());
});

test("列表：一组一项，排在组里最新那一篇的日期上；组员按阅读顺序", () => {
  // 传进来的是从新到旧。
  const posts = [
    { id: "p1", date: d("2026-12-02"), g: undefined },
    { id: "c3", date: d("2026-12-01"), g: "co" },
    { id: "p2", date: d("2026-11-20"), g: undefined },
    { id: "c2", date: d("2026-10-01"), g: "co" },
    { id: "c1", date: d("2025-12-31"), g: "co" },
  ];
  const list = listEntries(posts, (p) => p.g);
  assert.deepEqual(
    list.map((e) => (e.kind === "post" ? e.post.id : `${e.group}:${e.members.map((m) => m.id).join(",")}`)),
    ["p1", "co:c1,c2,c3", "p2"],
  );
  assert.equal(list[1].date.valueOf(), d("2026-12-01").valueOf());
  assert.deepEqual(listEntries([], () => undefined), []);
});

test("列表：同一天的保持传进来的先后", () => {
  const posts = [
    { id: "x", date: d("2026-12-01"), g: "co" },
    { id: "y", date: d("2026-12-01"), g: undefined },
  ];
  assert.deepEqual(
    listEntries(posts, (p) => p.g).map((e) => e.kind),
    ["group", "post"],
  );
});

test("组里的下一篇", () => {
  const m = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.equal(nextIn(m, "a")?.id, "b");
  assert.equal(nextIn(m, "c"), undefined);
  assert.equal(nextIn(m, "x"), undefined);
});
