// 小条、评论框放在哪：放在下面还是上面、横着不出屏；一句话占了哪几行（线画在哪）。只算数，不碰页面：位置相对正文
// （.post-body），正文在屏幕上的位置、屏幕多大、顶栏多高、字的矩形由调用的一方量好传进来。

/** 横着能放的范围：正文左边在屏幕上的位置、正文多宽、屏幕多宽，离屏幕两边至少留多少。 */
export interface Across {
  left: number;
  body: number;
  view: number;
  margin: number;
}

/** 宽 w、左边在 x 的框挪进来：不出屏幕左右（离两边留 margin），右边也不出正文。两头都放不下时靠右边那条。 */
export function clampAcross(x: number, w: number, a: Across): number {
  return Math.min(Math.max(x, a.margin - a.left), Math.min(a.body, a.view - a.left - a.margin) - w);
}

/** 宽 w 的框对着 pin：左边对着 pin 的左边；正文（room 宽）里放不下，就右边对着 pin 的右边往左长，但不出正文左边。 */
export function alignAcross(pin: { x: number; w: number }, w: number, room: number): number {
  return pin.x + w <= room ? pin.x : Math.max(0, pin.x + pin.w - w);
}

/** 竖着有两个放法：down、up 是框上边放在哪（相对正文），h 是框多高。 */
export interface Vertical {
  down: number;
  up: number;
  h: number;
  /** 正文上边在屏幕上的位置。 */
  top: number;
  /** 框的底边不能低过这里（屏幕上的）。 */
  floor: number;
  /** 框的上边不能高过这里（屏幕上的，顶栏的底）。 */
  ceiling: number;
  /** 上边正好贴着 ceiling 也算放得下。 */
  touch?: boolean;
  /** 框本来就在上面：上面放得下就留在上面，下面放不下也去上面。不给就是下面优先：下面放不下、上面放得下才去上面。 */
  stay?: boolean;
}

/** 放上面吗。 */
export function goesUp(v: Vertical): boolean {
  const downFits = v.top + v.down + v.h <= v.floor;
  const upFits = v.touch ? v.top + v.up >= v.ceiling : v.top + v.up > v.ceiling;
  return v.stay ? upFits || !downFits : !downFits && upFits;
}

/** 一行里的一段（相对正文）：左、上、宽、高。 */
export interface Line {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 底边差不到这么多（像素）的两个矩形算同一行：同一行里的字、行内的东西框高矮不一，底边差一点。 */
const SAME_LINE = 4;

/**
 * 一句话在各行上的矩形（Range.getClientRects，屏幕上的）合成一行一段，相对 box（正文在屏幕上的左上角）。
 * 没有宽的不算；底边差不到 SAME_LINE 的并进同一行，那一行撑到包住它。
 */
export function mergeLines(rects: Iterable<{ left: number; top: number; right: number; bottom: number; width: number; height: number }>, box: { left: number; top: number }): Line[] {
  const out: Line[] = [];
  for (const r of rects) {
    if (r.width < 1) continue;
    const y = r.top - box.top;
    const b = r.bottom - box.top;
    const l = out.find((o) => Math.abs(o.y + o.h - b) < SAME_LINE);
    if (l) {
      const x2 = Math.max(l.x + l.w, r.right - box.left);
      l.x = Math.min(l.x, r.left - box.left);
      l.w = x2 - l.x;
      l.y = Math.min(l.y, y);
      l.h = b - l.y;
    } else out.push({ x: r.left - box.left, y, w: r.width, h: r.height });
  }
  return out;
}
