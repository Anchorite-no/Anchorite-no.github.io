// 写评论的框里那一行话说什么：编辑器没加载出来、没发出去、说明（字是从哪儿搬过来的）、登录的事。这里只管「此刻该说哪句、
// 带不带补救的入口」和拼话，不碰页面；说出来、长出来、收回去在 compose-note.ts。

import { sentenceSpan } from "../../lib/anchor.ts";
import { normalize, QUOTE } from "../../lib/thread.ts";

/**
 * 说的是哪一种：编辑器没加载出来（重新加载好了就收），没发出去、外面要说的一句（改了字才收），登录的事（改了字、
 * 登好了都收）。
 */
export type NoteKind = "load" | "send" | "note" | "login";

/** 出的错：ApiError 的种类和给读者看的话；不是 ApiError（代码出了别的错）是 null。 */
export type Why = { readonly kind: string; readonly message: string } | null;

/** 编辑器没加载出来时说的话：再拿的那一下、网站多半刚更新过（旁边一个「刷新」）、网断了。 */
export const LOAD_WORDS = {
  retry: "正在重新加载写评论的框。",
  stale: "写评论的框没加载出来，网站可能刚更新过，刷新一下就好，写的字会留着。",
  refresh: "刷新",
  offline: "网好像断了，写评论的框没加载出来；网通了再点一下。",
};

/** 说明和登录那半句一起说：两句都有就接着说；有登录那半句就算登录的事（登好了要收）。 */
export function joinNotes(note: string, login: string): { msg: string; kind: NoteKind | null } {
  const msg = [note, login].filter(Boolean).join(" ");
  return { msg, kind: login ? "login" : msg ? "note" : null };
}

/** 读者在替身里改了字，这一种话就不对了、收掉（加载失败那句不收：补救是再去拿、刷新，和改字无关）。 */
export function clearsOnTyping(kind: NoteKind | null): boolean {
  return kind === "send" || kind === "note" || kind === "login";
}

/**
 * 没发出去时框里说的话：补救的入口就在旁边（「发送」；登录过期了是变回来的「登录」）。
 * 送去的东西本身不对（refused：这一段太长、文章里找不到这句话）时不说「再点一下发送」：再点还是一样，
 * 那句原因自己说了该怎么办。
 */
export function failWords(e: Why): string {
  if (!e) return "没发出去：出了点问题，再点一下发送。";
  if (e.kind === "login") return "没发出去：登录过期了。点「登录」重新登一下，写的字都在。";
  if (e.kind === "refused") return `没发出去：${e.message.replace(/。$/, "")}。`;
  return `没发出去：${e.message}，再点一下发送。`;
}

/**
 * 没发出去，说哪句（见 Composer.failed）。earlier：是早先在这一句发的、现在才说（「刚才没发出去」）。登录过期的那种按此刻说：
 * 还没登录（needsLogin），说点「登录」，算登录的事（login）；已经又登上了，只说没发出去。读者自己取消的不说（null）。
 */
export function failedLine(e: Why, earlier: boolean, needsLogin: () => boolean): { msg: string; login: boolean } | null {
  if (e && e.kind === "cancel") return null;
  const login = !!e && e.kind === "login";
  const msg = (earlier ? "刚才" : "") + (login && !needsLogin() ? "没发出去，再点一下发送。" : failWords(e));
  return { msg, login: login && needsLogin() };
}

/** 没登录上时说的话。 */
export function signinWords(e: Why): string {
  return e ? `没登录上：${e.message}，再点一下登录。` : "没登录上：出了点问题，再点一下登录。";
}

/**
 * 点了「登录」没登上，怎么说。loadSaid：编辑器没加载出来那句正说着，是那句本身；没在说是 null。
 * - say：记成登录那半句，和说明一起说。
 * - shake：那句正说着、这一下也是连不上：那句已经说了怎么办，当场轻摇「登录」，不另记一句等加载好了才冒出来的话
 *   （那时离这一下已经很远了）。
 * - append：网是通的、别的原因没登上（在 GitHub 上没同意之类）：当场接在那句后面说，「刷新」照留。
 * 读者自己关了小窗口：回到原样（null）。
 */
export type SigninPlan = { say: string } | { shake: true } | { append: string };
export function signinPlan(e: Why, loadSaid: string | null): SigninPlan | null {
  if (e && e.kind === "cancel") return null;
  const why = signinWords(e);
  if (loadSaid === null) return { say: why };
  if (e && e.kind === "network") return { shake: true };
  return { append: `${loadSaid} ${why}` };
}

/**
 * 选到的 [start, end)（已经扩成整句）太长、不收时说什么。一句一句量了再说，说的办法照做了就行：
 * - 只有一句：选短没有用，照实说不能。这一句自己不超、连上多选的标点才超：说是哪一头的标点别选；
 * - 每一句自己都超了：也是不能；
 * - 有几句自己就超了：去掉它们。去掉以后剩下的哪一段还是太长，就连「剩下的也要少选一点」一起说；
 * - 几句加起来才超：少选几句。
 * 每一句从哪到哪和选字时是同一套找法（句首的引号、括号算在这一句里），字数和收不收的那道检查是同一种数法
 * （空白收成一个空格，按字不按编码单元）。
 */
export function longWords(text: string, start: number, end: number, what: string): string {
  const count = (a: number, b: number): number => [...normalize(text.slice(a, b))].length;
  const max = QUOTE.max;
  const total = count(start, end);
  // 每一句的范围和字数。句子之间的东西（句末连着的「……」「？！」、空白）不另算一句：从下一个字起找它所在的那一句。
  const each: { from: number; to: number; n: number }[] = [];
  let at = start;
  for (;;) {
    while (at < end && !/[\p{L}\p{N}]/u.test(String.fromCodePoint(text.codePointAt(at)!))) at++;
    if (at >= end) break;
    const s = sentenceSpan(text, at, at + 1, start, end);
    if (!s) break;
    each.push({ from: s[0], to: s[1], n: count(s[0], s[1]) });
    at = Math.max(s[1], at + 1);
  }
  const over = each.filter((s) => s.n > max);
  // 里面一个字都没有（一长串符号）：分不出哪是一句，只照实说太长，不出主意。
  if (!each.length) return `选到的一共 ${total} 字，最多 ${max} 字，不能${what}。`;
  if (each.length === 1) {
    const [one] = each;
    // 字数报这一句自己的：和别的句子一起选上时报的也是它，同一句话不出两个数。
    if (over.length) return `这一句有 ${one.n} 字，最多 ${max} 字，不能${what}。`;
    // 这一句自己不超，连上不归它的标点（开头的「……」、句末连着的第二个标点）才超：说清是哪一头，光「少选一点」
    // 读者不知道该少选哪儿，收短另一头又会扩回整句。
    const where = start < one.from && end > one.to ? "两头" : start < one.from ? "开头" : "结尾";
    // 多出来的不一定是标点（也可能是表情、箭头这类符号）：全是标点才叫标点。
    const kind = /^[\p{P}\s]*$/u.test(text.slice(start, one.from) + text.slice(one.to, end)) ? "标点" : "符号";
    return `连${where}的${kind}一共 ${total} 字，最多 ${max} 字，别选${where}的${kind}再${what}。`;
  }
  if (!over.length) return `选到的这几句一共 ${total} 字，最多 ${max} 字，少选几句再${what}。`;
  if (over.length === each.length) return `选到的每一句都超过 ${max} 字，不能${what}。`;
  // 去掉超了的那几句，选区剩下一段一段（两头多选的符号也算在里面）：哪一段整段选上还是太长，光去掉不够。
  let still = false;
  let from = start;
  for (const s of [...over, null]) {
    if (count(from, s ? s.from : end) > max) still = true;
    if (s) from = s.to;
  }
  const which =
    over.length === 1 ? `其中一句自己就有 ${over[0].n} 字，最多 ${max} 字，去掉它` : `其中 ${over.length} 句自己就超过 ${max} 字，去掉它们`;
  return still ? `${which}，剩下的也要少选一点。` : `${which}再${what}。`;
}
