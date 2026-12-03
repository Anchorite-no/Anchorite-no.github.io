// 行内公式排版之前，对作者写的 TeX 做两件事（src/markdown/inline-math.ts 用）：
// 1. \frac 改名成 \mfrac（行内分数的宏，见 inline-math.ts）。化学式 \ce{…}、\pu{…} 的参数原样不动：mhchem 自己用 \frac
//    拼出小分数（系数 1/2 这种），不能被换掉。
// 2. \left … \right：里面最多只有一层分数（或者没有分数）、也没有本来就高的东西（\dfrac、\displaystyle、矩阵……），
//    就按普通括号排；分数套分数才让括号按 TeX 的规矩长大。行内分数是满号、贴着分数线排，普通括号刚好；
//    \left( \right) 按 TeX 的规矩要盖住内容的九成，档位只有 1.2 / 1.8 / 2.4 / 3.0 倍字高，一层分数就跳到 2.4 倍，
//    比分数高一截，分数看着就小了，那一行也被撑高（用户：「只有一层分数……如果里面又写成双重分数了，那再把它变成大括号」）。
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

/** 从 i 开始跳过空白和注释，返回下一个有内容的记号的位置。 */
function skipBlank(toks: Tok[], i: number): number {
  while (i < toks.length && (toks[i].k === "space" || toks[i].k === "comment")) i++;
  return i;
}

/** 从 i 开始读一个参数（一组 {…} 或者一个记号），返回参数的内容和读完以后的位置。 */
function readArg(toks: Tok[], i: number): { arg: Tok[]; next: number } {
  const j = skipBlank(toks, i);
  const t = toks[j];
  if (!t) return { arg: [], next: j };
  return { arg: t.k === "group" ? t.children : [t], next: j + 1 };
}

const FRACS = ["frac", "dfrac", "tfrac", "cfrac", "mfrac", "binom", "dbinom", "tbinom"];
const INFIX = ["over", "atop", "choose", "above", "brace", "brack"];
/** 本来就高的东西：有它们在，括号照 TeX 的规矩长。 */
const TALL = ["dfrac", "cfrac", "dbinom", "displaystyle", "begin", "substack"];
const CHEM = ["ce", "pu"];

/** 分数套了几层（没有分数是 0）。化学式里的不算。 */
export function fracDepth(toks: Tok[]): number {
  const infix = toks.findIndex((t) => isCs(t, ...INFIX));
  if (infix >= 0) return 1 + Math.max(fracDepth(toks.slice(0, infix)), fracDepth(toks.slice(infix + 1)));
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isCs(t, ...CHEM)) {
      i = readArg(toks, i + 1).next - 1;
    } else if (isCs(t, ...FRACS, "genfrac")) {
      let next = i + 1;
      const args: Tok[][] = [];
      for (let n = isCs(t, "genfrac") ? 6 : 2; n > 0; n--) {
        const r = readArg(toks, next);
        args.push(r.arg);
        next = r.next;
      }
      const [num, den] = args.slice(-2);
      depth = Math.max(depth, 1 + Math.max(fracDepth(num), fracDepth(den)));
      i = next - 1;
    } else if (t.k === "group") {
      depth = Math.max(depth, fracDepth(t.children));
    }
  }
  return depth;
}

function hasTall(toks: Tok[]): boolean {
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isCs(t, ...CHEM)) i = readArg(toks, i + 1).next - 1;
    else if (isCs(t, ...TALL)) return true;
    else if (t.k === "group" && hasTall(t.children)) return true;
  }
  return false;
}

/** \left 的定界符换成普通括号时怎么写：\left. 什么都不写；\left< 是尖括号（普通写法里 < 是小于号）。 */
function plainDelim(d: Tok | undefined): Tok[] {
  if (!d || d.k === "group") return d ? [d] : [];
  if (d.raw === ".") return [];
  if (d.raw === "<") return [{ k: "cs", name: "langle", raw: "\\langle " }];
  if (d.raw === ">") return [{ k: "cs", name: "rangle", raw: "\\rangle " }];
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

/** 行内公式排版之前改写：\frac → \mfrac；一层分数以内的 \left … \right 换成普通括号。 */
export function rewriteInline(toks: Tok[], plainMiddle = false): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isCs(t, ...CHEM)) {
      // 化学式：命令和它的参数原样抄过去。
      const r = readArg(toks, i + 1);
      out.push(...toks.slice(i, r.next));
      i = r.next - 1;
    } else if (isCs(t, "frac")) {
      out.push({ k: "cs", name: "mfrac", raw: "\\mfrac" });
    } else if (isCs(t, "middle") && plainMiddle) {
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
      const inner = toks.slice(open + 1, close);
      if (fracDepth(inner) <= 1 && !hasTall(inner)) {
        out.push(...plainDelim(toks[open]), ...rewriteInline(inner, true), ...plainDelim(toks[shut]));
      } else {
        out.push(...toks.slice(i, open + 1), ...rewriteInline(inner, false), ...toks.slice(close, shut + 1));
      }
      i = shut;
    } else if (t.k === "group") {
      out.push({ k: "group", children: rewriteInline(t.children, plainMiddle), closed: t.closed });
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
