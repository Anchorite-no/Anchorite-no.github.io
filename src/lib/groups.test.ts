import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTree, byName, dirOf, groupDirOf, lastSegment, listEntries, newest, nextIn, placeOf, postIdOf, slugOf } from "./groups.ts";

const d = (s: string) => new Date(s);

test("文章的 id 只看文件名：挪进文件夹以后网址不变", () => {
  assert.equal(postIdOf("how-this-blog-moves.md"), "how-this-blog-moves");
  assert.equal(postIdOf("co/pipeline-hazards.md"), "pipeline-hazards");
  assert.equal(postIdOf("courses\\co\\Pipeline Hazards.mdx"), "pipeline-hazards");
  assert.equal(postIdOf("co/x.md", "custom"), "custom");
});

test("自己占一个文件夹的文章（index.md）：名字是那个文件夹，所在的文件夹是再上一层", () => {
  assert.deepEqual(placeOf("co/cache/index.md"), { name: "cache", dir: "co" });
  assert.deepEqual(placeOf("hello/index.mdx"), { name: "hello", dir: "" });
  assert.deepEqual(placeOf("co/01-intro.md"), { name: "01-intro", dir: "co" });
  assert.deepEqual(placeOf("a.md"), { name: "a", dir: "" });
  assert.equal(postIdOf("co/cache/index.md"), "cache");
});

test("文件名变成网址那一段：和 github-slugger 一样去标点、空格换成 -", () => {
  assert.equal(slugOf("Hello, World!"), "hello-world");
  assert.equal(slugOf("RISC-V 指令"), "risc-v-指令");
  assert.equal(slugOf("a_b"), "a_b");
});

test("_group.md 所在的文件夹；路径最后一段", () => {
  assert.equal(dirOf("_group.md"), "");
  assert.equal(dirOf("co/_group.md"), "co");
  assert.equal(dirOf("courses\\co\\_group.md"), "courses/co");
  assert.equal(lastSegment("courses/co"), "co");
  assert.equal(lastSegment("co"), "co");
});

test("属于哪一组：第二层文件夹才是一组；第一层是分类，直接放在里面的不属于哪一组；更深的算进第二层那一组", () => {
  assert.equal(groupDirOf(""), "");
  assert.equal(groupDirOf("course-notes"), "");
  assert.equal(groupDirOf("course-notes/computer-organization"), "course-notes/computer-organization");
  assert.equal(groupDirOf("course-notes/computer-organization/chapter-1"), "course-notes/computer-organization");
  assert.equal(groupDirOf(String.raw`course-notes\operating-systems`), "course-notes/operating-systems");
});

test("按名字排：数字按大小比，像资源管理器", () => {
  const names = ["第10讲", "第2讲", "第1讲", "02-b", "10-a", "1-c"];
  assert.deepEqual([...names].sort(byName), ["1-c", "02-b", "10-a", "第1讲", "第2讲", "第10讲"]);
});

test("按时间的列表：一个文件夹一项，排在里面最新那一篇的日期上；组员按名字", () => {
  // 传进来的是从新到旧。
  const posts = [
    { id: "p1", date: d("2026-12-02"), g: undefined },
    { id: "c2", date: d("2026-12-01"), g: "co" },
    { id: "p2", date: d("2026-11-20"), g: undefined },
    { id: "c3", date: d("2026-10-01"), g: "co" },
    { id: "c1", date: d("2025-12-31"), g: "co" },
  ];
  const list = listEntries(posts, (p) => p.g, (a, b) => byName(a.id, b.id));
  assert.deepEqual(
    list.map((e) => (e.kind === "post" ? e.post.id : `${e.group}:${e.members.map((m) => m.id).join(",")}`)),
    ["p1", "co:c1,c2,c3", "p2"],
  );
  assert.equal(list[1].date.valueOf(), d("2026-12-01").valueOf());
  assert.equal(newest(posts).valueOf(), d("2026-12-02").valueOf());
  assert.deepEqual(listEntries([], () => undefined, () => 0), []);
});

test("按时间的列表：同一天的保持传进来的先后", () => {
  const posts = [
    { id: "x", date: d("2026-12-01"), g: "co" },
    { id: "y", date: d("2026-12-01"), g: undefined },
  ];
  assert.deepEqual(
    listEntries(posts, (p) => p.g, () => 0).map((e) => e.kind),
    ["group", "post"],
  );
});

test("按文件夹的树：文件夹套文件夹，子文件夹和文章各按名字排", () => {
  const posts = [
    { n: "loose-b", dir: "" },
    { n: "第10讲", dir: "courses/co" },
    { n: "第2讲", dir: "courses/co" },
    { n: "intro", dir: "courses" },
    { n: "x", dir: "courses/os" },
    { n: "loose-a", dir: "" },
  ];
  const names: Record<string, string> = { courses: "课程", "courses/co": "计算机组成", "courses/os": "操作系统" };
  const root = buildTree(posts, (p) => p.dir, (p) => p.n, (path) => names[path] ?? path);
  const show = (f: ReturnType<typeof buildTree<(typeof posts)[number]>>): unknown => ({
    path: f.path,
    folders: f.folders.map(show),
    posts: f.posts.map((p) => p.n),
  });
  assert.deepEqual(show(root), {
    path: "",
    folders: [
      {
        path: "courses",
        // 「操作系统」在「计算机组成」前面：按名字的拼音。
        folders: [
          { path: "courses/os", folders: [], posts: ["x"] },
          { path: "courses/co", folders: [], posts: ["第2讲", "第10讲"] },
        ],
        posts: ["intro"],
      },
    ],
    posts: ["loose-a", "loose-b"],
  });
});

test("组里的下一篇", () => {
  const m = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.equal(nextIn(m, "a")?.id, "b");
  assert.equal(nextIn(m, "c"), undefined);
  assert.equal(nextIn(m, "x"), undefined);
});
