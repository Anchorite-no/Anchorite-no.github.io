// 行内公式排版之前，对作者写的 TeX 做两件事（src/markdown/inline-math.ts 用）：
// 1. \frac 改名成 \mfrac（行内分数的宏，见 inline-math.ts）。化学式 \ce{…}、\pu{…} 的参数原样不动：mhchem 自己用 \frac
//    拼出小分数（系数 1/2 这种），不能被换掉。
// 2. \left … \right 一律按普通括号排。会长大的括号在行内太挤（用户：「在行内的话，不应该采用这种大括号。可以在行外；
//    因为这种大括号虽然视觉效果比较好，但在行内明显过挤了」）：按 TeX 的规矩它要盖住内容的九成，档位只有
//    1.2 / 1.8 / 2.4 / 3.0 倍字高，一层分数就跳到 2.4 倍，比分数高一截，分数看着就小了，那一行也被撑高。
//    独立公式（$$…$$）不经过这里，括号照常长大。
//    \left … \right 在 TeX 里本身是一组（里面的 \over 只管到这一组为止），换成普通括号时里面的内容包一层 {…}，分组不变；
//    顺带 f\left(x\right) 那一点多出来的空隙也没了。
//
// 先把 TeX 拆成一串记号（控制序列、单个字符、空白、注释、{…} 组），改完再原样拼回去：没改到的地方一个字符都不变。

export type Tok =
  | { k: "cs"; name: string; raw: string }
  | { k: "char"; raw: string }
  | { k: "space"; raw: string }
  | { k: "comment"; raw: string }
  | { k: "group"; children: Tok[]; closed: boolean };

/** 拆成记号。\ 后面是字母就读成一个控制词（\frac），否则是两个字符的控制符号（\{、\\）；% 到行尾是注释。 */
export function tokenize(tex: string): Tok[] {
  let i = 0;
  const read = (inGroup: boolean): { toks: Tok[]; closed: boolean } => {
    const toks: Tok[] = [];
    while (i < tex.length) {
      const c = tex[i];
      if (c === "\\") {
        const word = /^\\([a-zA-Z]+)/.exec(tex.slice(i));
        const raw = word ? word[0] : tex.slice(i, i + 2);
        toks.push({ k: "cs", name: word ? word[1] : raw.slice(1), raw });
        i += raw.length;
      } else if (c === "{") {
        i++;
        const inner = read(true);
        toks.push({ k: "group", children: inner.toks, closed: inner.closed });
      } else if (c === "}" && inGroup) {
        i++;
        return { toks, closed: true };
      } else if (c === "%") {
        const end = tex.indexOf("\n", i);
        const raw = end < 0 ? tex.slice(i) : tex.slice(i, end);
        toks.push({ k: "comment", raw });
        i += raw.length;
      } else if (/\s/.test(c)) {
        const raw = /^\s+/.exec(tex.slice(i))![0];
        toks.push({ k: "space", raw });
        i += raw.length;
      } else {
        toks.push({ k: "char", raw: c });
        i++;
      }
    }
    return { toks, closed: false };
  };
  return read(false).toks;
}

export function serialize(toks: Tok[]): string {
  return toks.map((t) => (t.k === "group" ? `{${serialize(t.children)}${t.closed ? "}" : ""}` : t.raw)).join("");
}

const isCs = (t: Tok | undefined, ...names: string[]): boolean => t?.k === "cs" && names.includes(t.name);
const isChar = (t: Tok | undefined, ...chars: string[]): boolean => t?.k === "char" && chars.includes(t.raw);

/** 从 i 开始跳过空白和注释，返回下一个有内容的记号的位置。 */
function skipBlank(toks: Tok[], i: number): number {
  while (i < toks.length && (toks[i].k === "space" || toks[i].k === "comment")) i++;
  return i;
}

/** 从 i 开始读一个参数（一组 {…} 或者一个记号），返回读完以后的位置。 */
function argEnd(toks: Tok[], i: number): number {
  const j = skipBlank(toks, i);
  return toks[j] ? j + 1 : j;
}

const CHEM = ["ce", "pu"];
/** 多行的东西（矩阵、分段函数、\substack）：普通括号包不住两三行，括号照 TeX 的规矩长（行内唯一的例外）。 */
const MULTILINE = ["begin", "substack"];

function hasMultiline(toks: Tok[]): boolean {
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isCs(t, ...CHEM)) i = argEnd(toks, i + 1) - 1;
    else if (isCs(t, ...MULTILINE)) return true;
    else if (t.k === "group" && hasMultiline(t.children)) return true;
  }
  return false;
}

/** 从 i 往前找最近一个有内容的记号（跳过空白、注释）的位置；没有就是 -1。 */
function solidBefore(out: Tok[], i: number): number {
  for (let j = i - 1; j >= 0; j--) if (out[j].k !== "space" && out[j].k !== "comment") return j;
  return -1;
}

/** 运算符（\sin、\sum、\operatorname{…}……）：后面接普通括号和接 {…} 的间距不一样（接 {…} 多一点空）。 */
const OPS = [
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth",
  "log", "ln", "lg", "exp", "max", "min", "sup", "inf", "lim", "liminf", "limsup", "det", "gcd", "Pr", "arg", "deg", "dim",
  "hom", "ker", "sum", "prod", "coprod", "int", "iint", "iiint", "oint", "oiint", "oiiint", "intop", "smallint",
  "bigcup", "bigcap", "bigoplus", "bigotimes", "bigvee", "bigwedge", "bigsqcup", "biguplus", "bigodot",
  "varlimsup", "varliminf", "injlim", "projlim", "tg", "ctg", "cotg", "arctg", "arcctg", "sh", "ch", "th", "cth",
];

/**
 * 换成的普通括号要不要外面再包一层 {…}。\left…\right 在 KaTeX 里能整个当参数（x^\left(a\right)、\sqrt\left(x\right)、
 * \frac{a}\left(b\right)），换成普通括号后参数只剩一个 (，所以前面有东西时一律包。只有紧挨在运算符（连同它的上下标）
 * 后面时不包：按 TeX 的间距表，包成 {…} 以后只有「运算符后面」的间距会变（多一点空），别的位置都一样。公式开头不用包。
 */
function needsWrap(out: Tok[]): boolean {
  let j = solidBefore(out, out.length);
  if (j < 0) return false;
  // 跳过上下标：……\sum_{i}^{n} → 找到 \sum。
  for (let s = solidBefore(out, j); s >= 0 && isChar(out[s], "^", "_"); s = solidBefore(out, j)) {
    j = solidBefore(out, s);
    if (j < 0) return true;
  }
  // \sum\limits_{i}：上下标前面是 \limits / \nolimits，运算符还在它前面。
  if (isCs(out[j], "limits", "nolimits")) {
    j = solidBefore(out, j);
    if (j < 0) return true;
  }
  const nucleus = out[j];
  if (isCs(nucleus, ...OPS)) return false;
  // \operatorname{f}、\operatorname*{f}、\mathop{f}
  if (nucleus.k === "group") {
    let p = solidBefore(out, j);
    if (p >= 0 && isChar(out[p], "*")) p = solidBefore(out, p);
    if (p >= 0 && isCs(out[p], "operatorname", "mathop", "operatornamewithlimits")) return false;
  }
  return true;
}

/**
 * \left 的定界符换成普通括号时怎么写：\left. 什么都不写（紧跟着的是包内容的 {，前后的控制词不会拼到一起）；
 * \left< 和 \left\lt 是尖括号（单独写时 < 和 \lt 是小于号），> 和 \gt 同理。
 */
function plainDelim(d: Tok): Tok[] {
  if (d.k === "group") return [d];
  if (d.raw === ".") return [];
  if (d.raw === "<" || isCs(d, "lt")) return [{ k: "cs", name: "langle", raw: "\\langle " }];
  if (d.raw === ">" || isCs(d, "gt")) return [{ k: "cs", name: "rangle", raw: "\\rangle " }];
  return [d];
}

/** 和 i 处的 \left 配对的 \right 在哪（同一层里数 \left、\right）；没有就是 -1。 */
function matchRight(toks: Tok[], i: number): number {
  let level = 0;
  for (let j = i; j < toks.length; j++) {
    if (isCs(toks[j], "left")) level++;
    else if (isCs(toks[j], "right") && --level === 0) return j;
  }
  return -1;
}

/** 行内公式排版之前改写：\frac → \mfrac；\left … \right → 普通括号（里面包一层 {…}），\middle 跟着换。 */
export function rewriteInline(toks: Tok[], inPair = false): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isCs(t, ...CHEM)) {
      // 化学式：命令和它的参数原样抄过去。
      const end = argEnd(toks, i + 1);
      out.push(...toks.slice(i, end));
      i = end - 1;
    } else if (isCs(t, "frac")) {
      out.push({ k: "cs", name: "mfrac", raw: "\\mfrac" });
    } else if (isCs(t, "middle") && inPair && toks[skipBlank(toks, i + 1)]) {
      const d = skipBlank(toks, i + 1);
      out.push(...plainDelim(toks[d]));
      i = d;
    } else if (isCs(t, "left")) {
      const close = matchRight(toks, i);
      const open = skipBlank(toks, i + 1);
      const shut = close >= 0 ? skipBlank(toks, close + 1) : -1;
      if (close < 0 || open >= close || !toks[shut]) {
        // 不成对（写错了）：原样留着，让 KaTeX 在原地报错。
        out.push(t);
        continue;
      }
      const content = toks.slice(open + 1, close);
      if (hasMultiline(content)) {
        // 矩阵、分段函数：括号照 TeX 的规矩长，里面照常改写（\middle 不换）。
        out.push(...toks.slice(i, open + 1), ...rewriteInline(content, false), ...toks.slice(close, shut + 1));
        i = shut;
        continue;
      }
      const inner = rewriteInline(content, true);
      const plain: Tok[] = [...plainDelim(toks[open]), { k: "group", children: inner, closed: true }, ...plainDelim(toks[shut])];
      out.push(...(needsWrap(out) ? [{ k: "group", children: plain, closed: true } as Tok] : plain));
      i = shut;
    } else if (t.k === "group") {
      out.push({ k: "group", children: rewriteInline(t.children, inPair), closed: t.closed });
    } else {
      out.push(t);
    }
  }
  return out;
}

/** 字符串进、字符串出。 */
export function prepareInline(tex: string): string {
  return serialize(rewriteInline(tokenize(tex)));
}
