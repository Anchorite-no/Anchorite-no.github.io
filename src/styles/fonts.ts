// 英文和数字的衬线字体（Source Serif 4，可变字重，正体和斜体）。不直接用 @fontsource 带的 CSS：要加 size-adjust。
//
// 中文旁边的英文和数字看着小一号。量过（100 像素的字）：Source Serif 4 的大写 H 高 67、数字 8 高 66、小写 x 高 50；
// 微软雅黑自带的英文（照着它的汉字配的）是 76、77、54。放大 1.12 以后是 75、74、56：大写和数字和雅黑齐平，小写略高一点。
// size-adjust 只放大这个字体自己的字形（只管拉丁字符的范围），中文不受影响；行高按字号算，也不变。
// 字体文件按字符范围分开，页面上真用到才下载；最常用的那份（拉丁正体）在 <head> 里预加载（Base.astro）。

import latinExtItalic from "@fontsource-variable/source-serif-4/files/source-serif-4-latin-ext-wght-italic.woff2?url";
import latinExt from "@fontsource-variable/source-serif-4/files/source-serif-4-latin-ext-wght-normal.woff2?url";
import latinItalic from "@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-italic.woff2?url";
import latin from "@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2?url";

/** 比中文小多少就放大多少（见上面量的数）。 */
export const SERIF_SIZE_ADJUST = 1.12;

/** 和 global.css 里 --font-text 的第一个名字一致。 */
export const SERIF_FAMILY = "Text Serif";

const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF";

/** 拉丁正体：预加载它。 */
export const SERIF_PRELOAD = latin;

const face = (src: string, style: "normal" | "italic", range: string) =>
  `@font-face{font-family:"${SERIF_FAMILY}";font-style:${style};font-weight:200 900;font-display:swap;` +
  `size-adjust:${Math.round(SERIF_SIZE_ADJUST * 1000) / 10}%;src:url(${src}) format("woff2-variations");unicode-range:${range}}`;

export const serifFaces = [
  face(latinExt, "normal", LATIN_EXT),
  face(latin, "normal", LATIN),
  face(latinExtItalic, "italic", LATIN_EXT),
  face(latinItalic, "italic", LATIN),
].join("");
