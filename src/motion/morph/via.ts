// 离开一页时记下点的是这一页内容里的哪个链接（viaOf），回到这一页时照着找回同一个（viaIn）。

/**
 * 离开一页时是从哪一处走的：被点的那个链接，按「这一页上同一个地址的第几个链接」记。同一页重新排出来，链接的先后不变，
 * 后退回来时照它找回同一处。同一个东西在一页上有两处时（文章页上组目录里的下一篇、文末的「下一篇」），用户点的那一处飞，
 * 回来也落回那一处（来去同路）。
 */
export interface Via {
  href: string;
  nth: number;
}

/** `hrefs` 里第 `i` 个是同一个地址的第几个（从 0 数）。纯函数，测试用。 */
export function nthSame(hrefs: string[], i: number): number {
  let n = 0;
  for (let j = 0; j < i; j++) if (hrefs[j] === hrefs[i]) n++;
  return n;
}

/** 这一页内容里被点的链接 `a` 记成 Via；不在内容里的（顶栏上的）不记。 */
export function viaOf(main: HTMLElement, a: HTMLAnchorElement): Via | undefined {
  const links = [...main.querySelectorAll<HTMLAnchorElement>("a[href]")];
  const i = links.indexOf(a);
  return i < 0 ? undefined : { href: a.href, nth: nthSame(links.map((l) => l.href), i) };
}

/** 照 Via 在这一页内容里找回那个链接。 */
export function viaIn(main: HTMLElement, via: Via | undefined): HTMLAnchorElement | null {
  if (!via) return null;
  return [...main.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((l) => l.href === via.href)[via.nth] ?? null;
}
