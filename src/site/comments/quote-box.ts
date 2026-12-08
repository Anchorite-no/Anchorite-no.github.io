// 对一句话写评论的框：选字的小条（bar.ts）和句尾标记长出来的浮层（pop.ts）里是同一种框。发、没发出去记成草稿、
// 再打开时说清楚上次为什么没发出去，这些规则两边共用这一份；「框还开着吗」各看各的，由调用的一方告诉这里。

import type { QuoteThread, Thread } from "../../lib/thread.ts";
import { makeComposer, type Composer } from "./compose.ts";
import { keepFailed, putDraft, takeDraft } from "./drafts.ts";
import { grow } from "./grow.ts";
import { appendMissing, renderComment } from "./list.ts";
import { authFor, post, type Change, type Page } from "./page.ts";

export interface QuoteBoxOptions {
  key: string;
  ref: QuoteThread;
  /** 这一句已有的评论：发出去的接在后面、长出来。 */
  list: HTMLElement;
  /** 一开始放进框里的字；不给就取走这一句的草稿（框拿着它，关掉时再记）。 */
  text?: string;
  keep(body: string): void;
  /** 一开始就展开（见 ComposeOptions.open）。 */
  open?: boolean;
  /** 发的途中这个框已经关了：没发出去的字和为什么记下来，再打开这一句时放回去、说清楚。 */
  closed(k: Composer): boolean;
  /** 发出去了、这个框还看着：清掉框、新的一条接在后面。不给就是一直看着。 */
  shown?(k: Composer): boolean;
  /** 新的一条按哪个帖子画；不给就用发出去时拿回来的那个。 */
  thread?: Thread;
  /** 新的一条长出来以后。 */
  sent?(): void;
}

export function quoteBox(p: Page, o: QuoteBoxOptions): Composer {
  const k = makeComposer({
    placeholder: "对这一句说点什么",
    auth: authFor(p),
    account: false,
    keep: o.keep,
    open: o.open,
    text: o.text ?? takeDraft(p, o.key),
    onSend: async (body, html) => {
      p.sending.add(k);
      let sent: Awaited<ReturnType<typeof post>>;
      try {
        sent = await post(p, o.ref, body, undefined, html);
      } catch (e) {
        if (o.closed(k)) keepFailed(p, o.key, body, e, k);
        throw e;
      } finally {
        p.sending.delete(k);
      }
      // 发出去的接在评论后面、长出来；框不收（还能接着说）。这一句的线、句尾的标记由数据变了那边画出来（marks.ts）。
      if (o.shown && !o.shown(k)) return;
      k.clear();
      const el = renderComment(p, o.thread ?? sent.thread, sent.comment);
      o.list.append(el);
      grow(el);
      o.sent?.();
    },
  });
  return k;
}

/** 这个框此刻开着：登记成这一句的框，早先往这一句发的没发出去，直接回到这里说；上次关着时没发出去的，现在说。 */
export function holdBox(p: Page, key: string, k: Composer): void {
  p.boxes.set(key, k);
  sayFailed(p, key, k);
}

/** 上次在这一句发的途中关掉了、没发出去：框里说为什么（字已经从草稿放回来了）。 */
export function sayFailed(p: Page, key: string, k: Composer): void {
  if (p.failed.has(key)) {
    k.failed(p.failed.get(key), true);
    p.failed.delete(key);
  }
}

/**
 * 关掉这一句的框：写着的字记成草稿，再打开这一句时放回去。正在发的那个框不记（写着的就是正在发的）；这时草稿里
 * 要是正好留着同一段，也删掉：不然发出去了，下次打开这一句框里又是已经发过的字。没发出去的话 keepFailed 会把它记回来，
 * 不会丢。收起了就不算开着：这一句早先发的没发出去，记进草稿、下次打开时说。
 */
export function releaseBox(p: Page, key: string, k: Composer): void {
  if (p.sending.has(k)) {
    if (p.drafts.get(key) === k.value()) p.drafts.delete(key);
  } else putDraft(p, key, k.value());
  if (p.boxes.get(key) === k) p.boxes.delete(key);
}

/**
 * 别处（文末、小条、浮层）往这一句发了一条：框开着就加进 list（这里发的已经在了，不重复）。alive：框还开着；
 * thread：按哪个帖子画，不给就用数据变了时带来的那个。
 */
export function followQuote(p: Page, key: string, list: HTMLElement, alive: () => boolean, thread?: Thread): void {
  const off = (c: Change) => {
    if (!alive()) return p.listeners.delete(off);
    if (c.kind === "thread" && c.thread.key === key && c.comment) {
      const cm = c.comment;
      const th = thread ?? c.thread;
      setTimeout(() => alive() && appendMissing(p, list, th, cm, c.parent));
    }
  };
  p.listeners.add(off);
}
