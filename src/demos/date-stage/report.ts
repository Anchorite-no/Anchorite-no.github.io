// 日期舞台下面那句量到的话：舞台（element.ts）量出每一程各部分第几秒动起来、第几秒停住，这里把这些数说成一句话。

export type Kind = "year" | "md" | "title";
export type View = "list" | "post";

export const KINDS: Kind[] = ["year", "md", "title"];
const NAME: Record<Kind, string> = { year: "年份", md: "月日", title: "标题" };

/** 数帧按每秒多少帧数。 */
export const FPS = 60;

/** 一样东西这一程量到的。 */
export interface Measured {
  kind: Kind;
  /** 看着动起来、看着停住是出发后几秒（-1 还没有）。 */
  moved: number;
  still: number;
  /** 半路被接手的：那一刻离新终点多远、之后最远离到多远（多出来的就是顺着原方向冲出去的）。 */
  turned: boolean;
  d0: number;
  far: number;
}

/** 停下以后写在舞台下面的那句：这一程去哪一页、是不是半路掉头的、谁在动。 */
export function sentence(leg: { to: View; turn: boolean; parts: readonly Measured[] }): string {
  const fr = (t: number): number => Math.max(Math.round(t * FPS), 0);
  const order = KINDS.map((k) => leg.parts.find((m) => m.kind === k)).filter((m): m is Measured => !!m);
  if (!leg.turn) {
    const head = leg.to === "post" ? "打开" : "返回";
    // 动起来是动了超过 1 像素，停住是剩下不到 1 像素，每秒 60 帧（文章正文里讲，这里只写数）。
    const items = order.map((m, i) =>
      i === 0
        ? `${NAME[m.kind]}第 ${fr(m.moved)} 帧动起来、第 ${fr(m.still)} 帧停住`
        : `${NAME[m.kind]}第 ${fr(m.moved)}、${fr(m.still)} 帧`,
    );
    return `${head}：${items.join("；")}。`;
  }
  const dates = order.filter((m) => m.kind !== "title");
  let text = `掉头以后：${dates.map((m, i) => `${NAME[m.kind]}第 ${fr(m.still)} 帧${i === 0 ? "停住" : ""}`).join("，")}`;
  if (dates.length === 2) {
    const gap = Math.abs(fr(dates[0].still) - fr(dates[1].still));
    text += gap ? `，差 ${gap} 帧` : "，同一帧";
  }
  const over = dates.filter((m) => m.turned).sort((a, b) => b.far - b.d0 - (a.far - a.d0))[0];
  if (over && over.far - over.d0 >= 0.5) {
    text += `；${NAME[over.kind]}顺着原方向多冲了 ${Math.round(over.far - over.d0)} 像素`;
  }
  return `${text}。`;
}
