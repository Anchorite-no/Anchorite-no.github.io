// 日期舞台的十轮做法（src/demos/date-stage.ts 照它演；src/markdown/stage.ts 按它有几轮来查 round 写得对不对）。
// 只有数据，不碰 DOM：构建时的 Markdown 插件也要读它。

/** 一轮的做法：每一轮在上一轮上改一处。 */
export interface Round {
  /** 整页淡出、再淡入（固定时长的 CSS 过渡），什么都不飞。 */
  fade: boolean;
  /** 年份也飞：由列表的分组标题本身飞过去。不飞时文章页上是另一份年份，随文章页淡入。 */
  year: boolean;
  /** 文章页的日期在大标题上方（不然在下方）。 */
  above: boolean;
  /** 出手起步：一起步最快、越走越慢。不出手就从静止起步：起步慢、中间快、快到了减速。 */
  launch: boolean;
  /** 不属于这个整体的那一组慢半拍：打开时标题，回列表时年份和月日。 */
  lag: boolean;
  /** 年份和月日看着同时到：对齐「剩下不到 1 像素」的那一刻。 */
  arrive: boolean;
  /** 年份和月日看着同时起步：再对齐「动了超过 1 像素」的那一刻。 */
  depart: boolean;
  /** 半路被接手：瞄准点从此刻出发；一个整体重新对齐停住的那一刻，只放慢、不加速。 */
  grab: boolean;
  /**
   * 和网站现在一样飞（feel.ts 的 FLY）：瞄准点四级、各级和弹簧一样快，加速和减速差不多长。半路接手时掉头照旧立刻刹，
   * 同向（还朝着新目标在走）各级原样接着、越过新目标的截掉。不然和全站别处一样：瞄准点一级、3 赫兹。
   */
  fly: boolean;
}

const R1: Round = {
  fade: false,
  year: false,
  above: false,
  launch: true,
  lag: false,
  arrive: false,
  depart: false,
  grab: false,
  fly: false,
};
const R2: Round = { ...R1, year: true };
const R3: Round = { ...R2, above: true };
const R4: Round = { ...R3, launch: false };
const R5: Round = { ...R4, lag: true };
const R6: Round = { ...R5, arrive: true };
const R7: Round = { ...R6, depart: true };
const R8: Round = { ...R7, grab: true };
const R9: Round = { ...R8, fly: true };

/** 第 0 轮是整页淡出淡入，之后一轮改一处，最后一轮是网站现在的样子。 */
export const ROUNDS: Round[] = [{ ...R1, fade: true }, R1, R2, R3, R4, R5, R6, R7, R8, R9];
