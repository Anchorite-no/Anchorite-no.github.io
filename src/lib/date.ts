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

/**
 * 评论的时间：多久以前。一分钟内「刚刚」，一小时内「N 分钟前」，一天内「N 小时前」，一个月内「N 天前」，再早写日期
 * （按本地时区：读者看的是自己那边的时间；今年的不写年）。
 */
export function ago(then: Date, now: Date): string {
  const s = Math.max(0, (now.getTime() - then.getTime()) / 1000);
  if (s < 60) return "刚刚";
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} 天前`;
  const md = `${then.getMonth() + 1} 月 ${then.getDate()} 日`;
  return then.getFullYear() === now.getFullYear() ? md : `${then.getFullYear()} 年 ${md}`;
}
