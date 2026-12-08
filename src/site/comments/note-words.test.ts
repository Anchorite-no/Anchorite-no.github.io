import assert from "node:assert/strict";
import { test } from "node:test";
import { clearsOnTyping, failedLine, failWords, joinNotes, longWords, signinPlan, signinWords } from "./note-words.ts";

const api = (kind: string, message = "评论服务出错了") => ({ kind, message });
const yes = () => true;
const no = () => false;

test("说明和登录那半句：都有就接着说，有登录那半句就算登录的事", () => {
  assert.deepEqual(joinNotes("", ""), { msg: "", kind: null });
  assert.deepEqual(joinNotes("字是从小条搬过来的。", ""), { msg: "字是从小条搬过来的。", kind: "note" });
  assert.deepEqual(joinNotes("", "没登录上。"), { msg: "没登录上。", kind: "login" });
  assert.deepEqual(joinNotes("字是从小条搬过来的。", "没登录上。"), { msg: "字是从小条搬过来的。 没登录上。", kind: "login" });
});

test("替身里改了字：加载失败那句不收，别的都收", () => {
  assert.equal(clearsOnTyping("load"), false);
  assert.equal(clearsOnTyping(null), false);
  for (const k of ["send", "note", "login"] as const) assert.equal(clearsOnTyping(k), true);
});

test("没发出去的话：不是 ApiError、登录过期、别的原因各一句", () => {
  assert.equal(failWords(null), "没发出去：出了点问题，再点一下发送。");
  assert.equal(failWords(api("login", "登录过期了")), "没发出去：登录过期了。点「登录」重新登一下，写的字都在。");
  assert.equal(failWords(api("refused", "原文超过 500 字")), "没发出去：原文超过 500 字。", "再点也一样的，不叫人再点");
  assert.equal(failWords(api("network", "连不上评论服务")), "没发出去：连不上评论服务，再点一下发送。");
});

test("没发出去：读者自己取消的不说", () => {
  assert.equal(failedLine(api("cancel"), false, yes), null);
  assert.equal(failedLine(api("cancel"), true, no), null);
});

test("没发出去：登录过期按此刻说，还没登录算登录的事，又登上了只说没发出去", () => {
  assert.deepEqual(failedLine(api("login", "登录过期了"), false, yes), { msg: failWords(api("login")), login: true });
  assert.deepEqual(failedLine(api("login", "登录过期了"), false, no), { msg: "没发出去，再点一下发送。", login: false });
  assert.deepEqual(failedLine(api("login", "登录过期了"), true, no), { msg: "刚才没发出去，再点一下发送。", login: false });
  assert.deepEqual(failedLine(api("network", "连不上评论服务"), true, yes), { msg: "刚才没发出去：连不上评论服务，再点一下发送。", login: false });
  assert.deepEqual(failedLine(null, false, yes), { msg: "没发出去：出了点问题，再点一下发送。", login: false });
});

test("没登录上的话", () => {
  assert.equal(signinWords(null), "没登录上：出了点问题，再点一下登录。");
  assert.equal(signinWords(api("login", "码过期了")), "没登录上：码过期了，再点一下登录。");
});

test("点登录没登上：取消回原样；加载失败那句没在说就记成登录那半句", () => {
  assert.equal(signinPlan(api("cancel"), null), null);
  assert.equal(signinPlan(api("cancel"), "写评论的框没加载出来。"), null);
  assert.deepEqual(signinPlan(api("network", "连不上评论服务"), null), { say: "没登录上：连不上评论服务，再点一下登录。" });
  assert.deepEqual(signinPlan(null, null), { say: "没登录上：出了点问题，再点一下登录。" });
});

test("点登录没登上、加载失败那句正说着：连不上就轻摇，别的原因接在那句后面", () => {
  const load = "写评论的框没加载出来。";
  assert.deepEqual(signinPlan(api("network", "连不上评论服务"), load), { shake: true });
  assert.deepEqual(signinPlan(api("login", "没同意"), load), { append: `${load} 没登录上：没同意，再点一下登录。` });
  assert.deepEqual(signinPlan(null, load), { append: `${load} 没登录上：出了点问题，再点一下登录。` });
});

test("选得太长时说什么：一句一句量，说的办法要做得到", () => {
  const long = (n: number) => "字".repeat(n);
  // 只有一句（句末连着的「……」不另算一句）：选短没有用，不叫人选短。
  const one = long(600) + "……";
  assert.equal(longWords(one, 0, one.length, "评论"), "这一句有 602 字，最多 500 字，不能评论。");
  // 几句里有一句自己就超了：少选别的也没用。
  const mixed = long(520) + "。" + long(9) + "。";
  assert.equal(longWords(mixed, 0, mixed.length, "评论"), "其中一句自己就有 521 字，最多 500 字，去掉它再评论。");
  // 几句加起来才超。
  const three = (long(199) + "。").repeat(3);
  assert.equal(longWords(three, 0, three.length, "点喜欢"), "选到的这几句一共 600 字，最多 500 字，少选几句再点喜欢。");
});
