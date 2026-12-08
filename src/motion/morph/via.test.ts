import assert from "node:assert/strict";
import { test } from "node:test";
import { nthSame } from "./via.ts";

test("从哪一处走的按「同一个地址的第几个链接」记：文章页上组目录里的下一篇是第 0 个，文末的「下一篇」是第 1 个", () => {
  const hrefs = ["/posts/a/", "/posts/c/", "/posts/d/", "#x", "/posts/c/", "/"];
  assert.equal(nthSame(hrefs, 1), 0);
  assert.equal(nthSame(hrefs, 4), 1);
  assert.equal(nthSame(hrefs, 0), 0);
  assert.equal(nthSame(hrefs, 5), 0);
});
