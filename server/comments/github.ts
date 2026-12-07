// 登录服务里和 GitHub 打交道的部分：用 GitHub App 的身份读帖子、开帖子；替读者拿令牌、续令牌；认出令牌是谁的。
// 读者的评论、回复、喜欢不经过这里：读者的浏览器拿着自己的令牌直接去 GitHub。

import { parseThreadBody, threadBody, threadKey, threadTitle, type Comment, type PostThreads, type Thread, type ThreadRef } from "../../src/lib/thread.ts";
import { appJwt, toGrant, type Grant } from "./logic.ts";

export interface Config {
  appId: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  owner: string;
  repo: string;
  /** Discussions 里放评论的那个分类（名字或 slug）。 */
  category: string;
  /** 博客的地址（帖子正文里回到文章的链接用它）。 */
  site: string;
  /** 这个服务自己对外的地址（GitHub 登录完回到 <publicUrl>/callback）。 */
  publicUrl: string;
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const API = "https://api.github.com";
const UA = "anchorite-comments";
const TIMEOUT = 15_000;
/** 帖子列表记多久（毫秒）：开了新帖马上作废。读的人多时不至于每次都去问 GitHub。 */
const LIST_TTL = 30_000;

async function call(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new GitHubError(`GitHub 回了看不懂的东西（${res.status}）`, 502);
  }
  if (!res.ok) throw new GitHubError(body?.message ?? `GitHub 回了 ${res.status}`, res.status);
  return body;
}

const COMMENT = `id url createdAt isMinimized bodyHTML authorAssociation
  author { login avatarUrl url }
  reactionGroups { content reactors { totalCount } }`;

const LIST = `query($owner: String!, $repo: String!, $category: ID!, $after: String) {
  repository(owner: $owner, name: $repo) {
    discussions(first: 50, after: $after, categoryId: $category, orderBy: { field: CREATED_AT, direction: ASC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id number url body
        reactionGroups { content reactors { totalCount } }
        comments(first: 30) {
          totalCount
          nodes { ${COMMENT} replies(first: 10) { totalCount nodes { ${COMMENT} } } }
        }
      }
    }
  }
}`;

const hearts = (groups: any[] | undefined) => groups?.find((g) => g.content === "HEART")?.reactors?.totalCount ?? 0;

function toComment(c: any): Comment {
  return {
    id: c.id,
    url: c.url,
    author: c.author ? { login: c.author.login, avatar: c.author.avatarUrl, url: c.author.url } : null,
    owner: c.authorAssociation === "OWNER",
    createdAt: c.createdAt,
    html: c.bodyHTML,
    hearts: hearts(c.reactionGroups),
    minimized: c.isMinimized,
    replyCount: c.replies?.totalCount ?? 0,
    replies: (c.replies?.nodes ?? []).map(toComment),
  };
}

export class GitHub {
  private readonly cfg: Config;
  private inst: { token: string; until: number } | null = null;
  private ids: { repositoryId: string; categoryId: string } | null = null;
  private list: { at: number; threads: Thread[] } | null = null;
  private loading: Promise<Thread[]> | null = null;
  private opening = new Map<string, Promise<Thread>>();

  constructor(cfg: Config) {
    this.cfg = cfg;
  }

  /** 装在博客仓库上的那个安装的令牌（一小时有效，提前五分钟换新的）。 */
  private async installationToken(): Promise<string> {
    const now = Date.now();
    if (this.inst && now < this.inst.until) return this.inst.token;
    const headers = {
      authorization: `Bearer ${appJwt(this.cfg.appId, this.cfg.privateKey, Math.floor(now / 1000))}`,
      accept: "application/vnd.github+json",
      "user-agent": UA,
      "x-github-api-version": "2022-11-28",
    };
    const inst = await call(`${API}/repos/${this.cfg.owner}/${this.cfg.repo}/installation`, { headers });
    const tok = await call(`${API}/app/installations/${inst.id}/access_tokens`, { method: "POST", headers });
    this.inst = { token: tok.token, until: Date.parse(tok.expires_at) - 5 * 60_000 };
    return tok.token;
  }

  async graphql(query: string, variables: Record<string, unknown>, token?: string): Promise<any> {
    const t = token ?? (await this.installationToken());
    const body = await call(`${API}/graphql`, {
      method: "POST",
      headers: { authorization: `bearer ${t}`, "content-type": "application/json", "user-agent": UA },
      body: JSON.stringify({ query, variables }),
    });
    if (body?.errors?.length) throw new GitHubError(body.errors.map((e: any) => e.message).join("；"), 502);
    return body.data;
  }

  private async repoIds(): Promise<{ repositoryId: string; categoryId: string }> {
    if (this.ids) return this.ids;
    const data = await this.graphql(
      `query($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { id discussionCategories(first: 50) { nodes { id name slug } } } }`,
      { owner: this.cfg.owner, repo: this.cfg.repo },
    );
    const cat = data.repository.discussionCategories.nodes.find((c: any) => c.name === this.cfg.category || c.slug === this.cfg.category);
    if (!cat) throw new GitHubError(`Discussions 里没有叫「${this.cfg.category}」的分类`, 500);
    this.ids = { repositoryId: data.repository.id, categoryId: cat.id };
    return this.ids;
  }

  // ---- 登录 ----

  authorizeUrl(state: string): string {
    const u = new URL("https://github.com/login/oauth/authorize");
    u.searchParams.set("client_id", this.cfg.clientId);
    u.searchParams.set("redirect_uri", `${this.cfg.publicUrl}/callback`);
    u.searchParams.set("state", state);
    return u.href;
  }

  private async oauth(params: Record<string, string>): Promise<Grant | string> {
    const res = await call("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "user-agent": UA },
      body: JSON.stringify({ client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, ...params }),
    });
    // 换不到令牌时 GitHub 的英文原因只进日志，读者看到的是 toGrant 换成的中文。
    if (typeof res?.error === "string") console.error(new Date().toISOString(), "GitHub 换令牌出错", res.error, res.error_description ?? "");
    return toGrant(res ?? {}, Date.now());
  }

  /** 登录完 GitHub 给的一次性 code → 读者的令牌。 */
  exchange(code: string): Promise<Grant | string> {
    return this.oauth({ code, redirect_uri: `${this.cfg.publicUrl}/callback` });
  }

  /** 令牌过期了，用续期令牌换一个新的（续期令牌半年有效，用一次换一个新的）。 */
  refresh(refreshToken: string): Promise<Grant | string> {
    return this.oauth({ grant_type: "refresh_token", refresh_token: refreshToken });
  }

  /** 这个令牌是谁的。令牌不对、过期了返回 null。 */
  /**
   * 一条评论（或回复）在哪篇文章下面：问 GitHub 它所在的讨论，从讨论的正文认出是哪个帖子。不是博客的评论、不存在，
   * 返回 null；连不上 GitHub 照样抛出去（读者看到「过一会儿再试」，不当成评论没了）。喜欢一条评论之前核对用（列表有缓存，
   * 刚发的评论还不在里面）。
   */
  async commentPost(id: string): Promise<string | null> {
    // 编出来的 id：GitHub 回「找不到这个节点」，当成不是博客的评论（记十秒），不当成 GitHub 出错。
    const data = await this.graphql(`query($id: ID!) { node(id: $id) { ... on DiscussionComment { discussion { body repository { nameWithOwner } } } } }`, { id }).catch((e) => {
      if (e instanceof GitHubError && /resolve to a node|not found|invalid/i.test(e.message)) return { node: null };
      throw e;
    });
    const d = data?.node?.discussion;
    if (!d || d.repository?.nameWithOwner?.toLowerCase() !== `${this.cfg.owner}/${this.cfg.repo}`.toLowerCase()) return null;
    return parseThreadBody(String(d.body ?? ""))?.post ?? null;
  }

  async viewer(token: string): Promise<{ login: string } | null> {
    try {
      const u = await call(`${API}/user`, { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": UA } });
      return typeof u?.login === "string" ? { login: u.login } : null;
    } catch (e) {
      if (e instanceof GitHubError && e.status === 401) return null;
      throw e;
    }
  }

  // ---- 帖子 ----

  /** 评论分类下博客开的所有帖子（认不出的跳过）。记 LIST_TTL；force 时重新去问。几个人同时要时只问一次。 */
  async threads(force = false): Promise<Thread[]> {
    if (!force && this.list && Date.now() - this.list.at < LIST_TTL) return this.list.threads;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const { categoryId } = await this.repoIds();
      const out: Thread[] = [];
      let after: string | null = null;
      do {
        const data: any = await this.graphql(LIST, { owner: this.cfg.owner, repo: this.cfg.repo, category: categoryId, after });
        const page = data.repository.discussions;
        for (const d of page.nodes) {
          const ref = parseThreadBody(d.body ?? "");
          if (!ref) continue;
          const { key, ...plain } = ref;
          out.push({
            id: d.id,
            number: d.number,
            url: d.url,
            key,
            ref: plain as ThreadRef,
            hearts: hearts(d.reactionGroups),
            commentCount: d.comments.totalCount,
            comments: d.comments.nodes.map(toComment),
          });
        }
        after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      } while (after);
      this.list = { at: Date.now(), threads: out };
      return out;
    })();
    try {
      return await this.loading;
    } finally {
      this.loading = null;
    }
  }

  /** 一篇文章的帖子：文章帖（可能还没有）和各句的帖。 */
  async forPost(post: string): Promise<PostThreads> {
    const all = await this.threads();
    return {
      post: all.find((t) => t.ref.kind === "post" && t.ref.post === post) ?? null,
      quotes: all.filter((t) => t.ref.kind === "quote" && t.ref.post === post),
    };
  }

  /** 找到这个帖子，没有就开一个。同一个帖子几个人同时要开，只开一次。 */
  ensure(ref: ThreadRef): Promise<Thread> {
    const key = threadKey(ref);
    const going = this.opening.get(key);
    if (going) return going;
    const p = (async () => {
      const found = (await this.threads()).find((t) => t.key === key) ?? (await this.threads(true)).find((t) => t.key === key);
      if (found) return found;
      const { repositoryId, categoryId } = await this.repoIds();
      const data = await this.graphql(
        `mutation($r: ID!, $c: ID!, $t: String!, $b: String!) {
          createDiscussion(input: { repositoryId: $r, categoryId: $c, title: $t, body: $b }) { discussion { id number url } }
        }`,
        { r: repositoryId, c: categoryId, t: threadTitle(ref), b: threadBody(this.cfg.site, ref) },
      );
      this.list = null;
      const d = data.createDiscussion.discussion;
      return { id: d.id, number: d.number, url: d.url, key, ref, hearts: 0, commentCount: 0, comments: [] };
    })();
    this.opening.set(key, p);
    p.finally(() => this.opening.delete(key)).catch(() => {});
    return p;
  }
}
