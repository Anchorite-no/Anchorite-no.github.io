// 标题切成一段一段：中文按词（或字），英文按词。每段是一个能单独挪动的盒子：换页时标题的换行变了，
// 每一段各自走到新的行上，而不是整块一下子重排、字在行间跳。
// 收尾的标点（，。：！？）粘在前一段后面，开头的标点（「（《“）粘在后一段前面：标点不会跑到行首或行尾落单。

const OPENING = /^[\p{Ps}\p{Pi}]+$/u;
const SPACE = /^\s+$/u;

export function titleSegments(text: string, locale = "zh-CN"): string[] {
  const segmenter = new Intl.Segmenter(locale, { granularity: "word" });
  const out: string[] = [];
  let carry = "";
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (SPACE.test(segment)) {
      out.push(" ");
      continue;
    }
    if (!isWordLike) {
      if (OPENING.test(segment)) {
        carry += segment;
        continue;
      }
      const last = out.length - 1;
      if (!carry && last >= 0 && out[last] !== " ") {
        out[last] += segment;
        continue;
      }
    }
    out.push(carry + segment);
    carry = "";
  }
  if (carry) out.push(carry);
  return out;
}
