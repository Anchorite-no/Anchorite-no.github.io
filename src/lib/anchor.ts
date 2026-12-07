// 一句话在正文里的位置：选区扩到整句、拿原文和前后文重新找到那一句。只管字，不碰 DOM（DOM 那边见
// src/site/comments/text.ts：把正文的字按顺序连成一串，空白收成一个空格，和这里的位置一一对应）。
//
// 评论挂在整句上，不挂在读者随手拖的那几个字上：同一句话的评论进同一个帖子，句尾只有一个气泡。
// 读者拖的是半句、一句半，都扩到它碰到的那几整句；画线时线从句首画到句尾，看得见挂在了哪儿。

import { QUOTE } from "./thread.ts";

/** 一句话到这里结束（中文的句号、问号、叹号、分号、省略号；英文的句号要后面跟着空白或到头）。 */
const STOP = new Set(["。", "！", "？", "；", "…", "!", "?", ";"]);
/** 句末标点后面紧跟着的收尾（引号、括号）算在这一句里。 */
const CLOSE = new Set(["”", "’", "」", "』", "）", ")", "】", "》", '"', "'", "]"]);

function isSpace(c: string | undefined): boolean {
  return c === " " || c === "\n" || c === "\t";
}

/** text[i] 是不是一句的最后一个标点（英文句号看后面一个字）。 */
function stopsAt(text: string, i: number): boolean {
  const c = text[i];
  if (STOP.has(c)) return true;
  if (c === ".") {
    const n = text[i + 1];
    return n === undefined || isSpace(n) || n.charCodeAt(0) >= 0x2e80; // 后面紧跟中日韩的字也算
  }
  return false;
}

/** 从 i（某句的最后一个标点）往后跳过收尾的引号、括号，返回这一句结束的位置（不含）。 */
function closeAfter(text: string, i: number, end: number): number {
  let j = i + 1;
  while (j < end && CLOSE.has(text[j])) j++;
  return j;
}

/**
 * 把 [start, end) 扩到它碰到的那几整句，不出 [blockStart, blockEnd)（一段、一项、一格）。两头的空白去掉。
 * 选区里没有字（只有空白）返回 null。
 */
export function sentenceSpan(text: string, start: number, end: number, blockStart: number, blockEnd: number): [number, number] | null {
  let s = Math.max(start, blockStart);
  let e = Math.min(end, blockEnd);
  while (s < e && isSpace(text[s])) s++;
  while (e > s && isSpace(text[e - 1])) e--;
  if (s >= e) return null;

  // 句首：往回找上一句的末尾（标点和它后面的收尾），选区开头正好在收尾里也算这一句之前。
  let a = s;
  while (a > blockStart) {
    let k = a - 1;
    while (k >= blockStart && CLOSE.has(text[k])) k--;
    if (k >= blockStart && stopsAt(text, k) && closeAfter(text, k, blockEnd) <= a) break;
    a--;
  }
  while (a < s && isSpace(text[a])) a++;

  // 句尾：选区最后一个字所在的那一句的末尾。选区本来就停在句末（标点或收尾上）就不再往后。
  let b = e;
  let k = e - 1;
  while (k >= s && CLOSE.has(text[k])) k--;
  if (!(k >= s && stopsAt(text, k))) {
    b = e;
    while (b < blockEnd && !stopsAt(text, b)) b++;
    b = b < blockEnd ? closeAfter(text, b, blockEnd) : blockEnd;
  } else {
    b = closeAfter(text, k, blockEnd);
  }
  while (b > a && isSpace(text[b - 1])) b--;
  return [a, b];
}

/** [start, end) 前后各一小截（QUOTE.context 个字）：同一句话出现几次时靠它分辨。 */
export function contextOf(text: string, start: number, end: number): { prefix: string; suffix: string } {
  const n = QUOTE.context;
  return { prefix: text.slice(Math.max(0, start - n), start), suffix: text.slice(end, end + n) };
}

/** 两段字从 a 的末尾、b 的开头比，有几个字一样（前文要贴着原文比）。 */
function sameTail(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

function sameHead(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * 在正文里找回那一句，返回开头的位置；找不到返回 null（文章改过，这句话没了：成了孤儿，只在文末列出）。
 * 出现好几次时，挑前后文贴得最多的那一处；一样多挑第一处。
 */
export function findQuote(text: string, q: { quote: string; prefix: string; suffix: string }): number | null {
  if (!q.quote) return null;
  let best: number | null = null;
  let bestScore = -1;
  for (let i = text.indexOf(q.quote); i >= 0; i = text.indexOf(q.quote, i + 1)) {
    const score = sameTail(text.slice(Math.max(0, i - q.prefix.length), i), q.prefix) + sameHead(text.slice(i + q.quote.length, i + q.quote.length + q.suffix.length), q.suffix);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}
