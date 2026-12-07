// 喜欢：不登录也能点，这个服务记数（用户定的，2026-12-07：点一下表个态，先登录太重）。
//
// 认人：浏览器第一次点喜欢时自己生成一个随机记号（reader），存在本机；同一个记号对同一样东西只算一次，再点是取消。
// 清掉浏览器数据的人能再点一次，挡不严，换来的是不要登录；刷数靠按 IP 和记号限频挡（main.ts）。不存 IP。
// 喜欢的东西（key）见 src/lib/thread.ts：整篇（文章 id）、一句话（threadKey，原文和前后文一起记下：还没人评论过的
// 句子没有帖子，页面靠它找回位置、画线）、一条评论（c: 加 GitHub 上那条评论的 id）。
//
// 存在 SQLite 文件里（Node 自带的 node:sqlite），Docker 里挂在卷上，重建容器不丢。

import { DatabaseSync } from "node:sqlite";
import type { LikeSet, QuoteThread } from "../../src/lib/thread.ts";

export class Likes {
  private readonly db: DatabaseSync;

  /** `file` 是数据库文件；测试用 ":memory:"。 */
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS likes (
        post TEXT NOT NULL,
        key TEXT NOT NULL,
        reader TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (key, reader)
      );
      CREATE INDEX IF NOT EXISTS likes_post ON likes (post);
      CREATE TABLE IF NOT EXISTS quotes (
        key TEXT PRIMARY KEY,
        post TEXT NOT NULL,
        ref TEXT NOT NULL
      );
    `);
  }

  /** 喜欢或取消；返回这样东西现在几个人喜欢。重复喜欢、取消没喜欢过的都不算错，照样返回此刻的数。 */
  set(post: string, key: string, reader: string, on: boolean, now: number, ref?: QuoteThread): number {
    if (on) {
      this.db.prepare("INSERT OR IGNORE INTO likes (post, key, reader, at) VALUES (?, ?, ?, ?)").run(post, key, reader, now);
      // 一句话的原文和前后文：记第一次的那一份，后来的不覆盖。前后文是用来分辨同一句话在文章里出现好几次的，服务只核对
      // 原文在不在文章里、不核对前后文；能覆盖的话，谁都能把别人喜欢的那一句的线挪到另一处。
      if (ref) this.db.prepare("INSERT OR IGNORE INTO quotes (key, post, ref) VALUES (?, ?, ?)").run(key, post, JSON.stringify(ref));
    } else {
      this.db.prepare("DELETE FROM likes WHERE key = ? AND reader = ?").run(key, reader);
    }
    return this.count(key);
  }

  count(key: string): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM likes WHERE key = ?").get(key) as { n: number } | undefined;
    return Number(row?.n ?? 0);
  }

  /** 一篇文章上的喜欢；`reader` 给了就连同这个浏览器喜欢过哪些。被喜欢的句子只给现在还有人喜欢的。 */
  forPost(post: string, reader?: string): LikeSet {
    const counts: Record<string, number> = {};
    for (const r of this.db.prepare("SELECT key, COUNT(*) AS n FROM likes WHERE post = ? GROUP BY key").all(post) as { key: string; n: number }[]) {
      counts[r.key] = Number(r.n);
    }
    const quotes: QuoteThread[] = [];
    for (const r of this.db.prepare("SELECT key, ref FROM quotes WHERE post = ?").all(post) as { key: string; ref: string }[]) {
      if (!counts[r.key]) continue;
      try {
        quotes.push(JSON.parse(r.ref) as QuoteThread);
      } catch {
        // 坏了的一行不拖累别的。
      }
    }
    const mine = reader
      ? (this.db.prepare("SELECT key FROM likes WHERE post = ? AND reader = ?").all(post, reader) as { key: string }[]).map((r) => r.key)
      : [];
    return { counts, quotes, mine };
  }
}
