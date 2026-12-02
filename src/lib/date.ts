// 日期的几种写法。文章的日期来自 frontmatter（2026-12-02 这样），解析出来是 UTC 零点，所以一律按 UTC 取年月日，
// 不会因为构建机器的时区差一天。

export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

export function monthDay(d: Date): string {
  return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`;
}

export function fullDate(d: Date): string {
  return `${d.getUTCFullYear()} 年 ${monthDay(d)}`;
}

/** 按年分组，年份从新到旧，组内保持原来的顺序。 */
export function byYear<T extends { date: Date }>(items: T[]): [number, T[]][] {
  const groups = new Map<number, T[]>();
  for (const it of items) {
    const y = it.date.getUTCFullYear();
    const g = groups.get(y);
    if (g) g.push(it);
    else groups.set(y, [it]);
  }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]);
}
