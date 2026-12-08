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
  assert.equal(longWords(one, 0, one.length, "评论"), "这一句有 601 字，最多 500 字，不能评论。");
  // 几句里有一句自己就超了：少选别的也没用。
  const mixed = long(520) + "。" + long(9) + "。";
  assert.equal(longWords(mixed, 0, mixed.length, "评论"), "其中一句自己就有 521 字，最多 500 字，去掉它再评论。");
  // 几句加起来才超。
  const three = (long(199) + "。").repeat(3);
  assert.equal(longWords(three, 0, three.length, "点喜欢"), "选到的这几句一共 600 字，最多 500 字，少选几句再点喜欢。");
  // 超了的不止一句：只去掉一句不够，说「它们」。
  const two = long(520) + "。" + long(9) + "。" + long(520) + "。";
  assert.equal(longWords(two, 0, two.length, "评论"), "其中 2 句自己就超过 500 字，去掉它们再评论。");
  // 每一句都超了：去掉哪句都不行。
  const all = (long(520) + "。").repeat(2);
  assert.equal(longWords(all, 0, all.length, "评论"), "选到的每一句都超过 500 字，不能评论。");
  // 去掉超了的那一句，剩下的整段选上还是太长：连「再少选几句」一起说。
  const rest = long(520) + "。" + three;
  assert.equal(longWords(rest, 0, rest.length, "评论"), "其中一句自己就有 521 字，最多 500 字，去掉它，剩下的也要少选一点。");
});

test("选得太长时说什么：每一句从哪到哪和选字时一样", () => {
  const long = (n: number) => "字".repeat(n);
  // 句首的引号算在这一句里：第二句连引号 501 字，是它自己超了，不是加起来才超。
  const quoted = "好。「" + long(498) + "。」";
  assert.equal(longWords(quoted, 0, quoted.length, "评论"), "其中一句自己就有 501 字，最多 500 字，去掉它再评论。");
  // 开头的「……」不是一句：读者看到的只有一句。
  const led = "……" + long(520) + "。";
  assert.equal(longWords(led, 0, led.length, "评论"), "这一句有 521 字，最多 500 字，不能评论。");
  // 同一句话，单选和跟别的句子一起选，报的是同一个数。
  const ledToo = "好。" + led;
  assert.equal(longWords(ledToo, 0, ledToo.length, "评论"), "其中一句自己就有 521 字，最多 500 字，去掉它再评论。");
  // 这一句自己正好不超，连上不归它的标点才超：说是哪一头的标点别选，不说「不能」。
  const head = "……" + long(499) + "。";
  assert.equal(longWords(head, 0, head.length, "评论"), "连开头的标点一共 502 字，最多 500 字，别选开头的标点再评论。");
  const tail = long(499) + "……";
  assert.equal(longWords(tail, 0, tail.length, "评论"), "连结尾的标点一共 501 字，最多 500 字，别选结尾的标点再评论。");
  const both = "……" + long(498) + "……";
  assert.equal(longWords(both, 0, both.length, "评论"), "连两头的标点一共 502 字，最多 500 字，别选两头的标点再评论。");
  // 多出来的不是标点：叫符号。
  const emoji = long(499) + "。😀";
  assert.equal(longWords(emoji, 0, emoji.length, "评论"), "连结尾的符号一共 501 字，最多 500 字，别选结尾的符号再评论。");
  // 里面一个字都没有：分不出哪是一句，只说太长（一长串「…」其实少选就行，一长串「—」怎么选都不行，都不说错）。
  const dashes = "—".repeat(600) + "。";
  assert.equal(longWords(dashes, 0, dashes.length, "评论"), "选到的一共 601 字，最多 500 字，不能评论。");
  // 去掉超了的那一句，剩下的连上开头多选的标点还是太长：不说「去掉它再评论」。
  const ledRest = "……" + long(498) + "。" + long(520) + "。";
  assert.equal(longWords(ledRest, 0, ledRest.length, "评论"), "其中一句自己就有 521 字，最多 500 字，去掉它，剩下的也要少选一点。");
  // 句子之间的问号叹号、空白不另算一句。
  const marks = long(300) + "？！ " + long(300) + "。";
  assert.equal(longWords(marks, 0, marks.length, "评论"), "选到的这几句一共 604 字，最多 500 字，少选几句再评论。");
});
