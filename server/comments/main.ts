// 博客评论的登录服务。博客在 GitHub Pages 上，只能发现成的文件；读者用 GitHub 登录、换令牌这一步要一把不能
// 放进网页的密钥，所以放在这里。评论在博客仓库的 GitHub Discussions 里，这里不存；喜欢不用登录，这里记数（likes.ts）。
//
//   GET  /login?return=<文章网址>   带读者去 GitHub 授权（文章页开一个小窗口打开它）
//   GET  /callback                  GitHub 送回来：换令牌，交给文章页
//   POST /claim     {code}           整页跳回来的（小窗口被拦了）：拿一次性的码换令牌
//   POST /refresh   {refresh}        令牌过期了换新的
//   GET  /threads?post=<id>          一篇文章的帖子和评论（没登录的读者看的；记 30 秒）
//   POST /threads   {帖子描述}       找到或开一个帖子（要带读者的令牌）：第一次评论之前
//   GET  /likes?post=<id>&reader=<记号>   一篇文章上的喜欢，和这个浏览器喜欢过哪些（不用登录）
//   POST /likes     {post, key, on, reader, ref?}   喜欢或取消（不用登录），回这样东西现在几个人喜欢
//   GET  /health
//
// 每个地址做什么在 routes.ts；这里读配置、起服务。配置见 .env.example。没有依赖，Node 24 直接跑：node server/comments/main.ts

import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { GitHub, type Config } from "./github.ts";
import { Likes } from "./likes.ts";
import { serve } from "./routes.ts";

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") {
    console.error(`缺少环境变量 ${name}（见 server/comments/.env.example）`);
    process.exit(1);
  }
  return v;
}

const site = env("SITE", "https://anchorite-no.github.io").replace(/\/$/, "");
const [owner, repo] = env("REPO", "Anchorite-no/Anchorite-no.github.io").split("/");
const keyFile = process.env.GITHUB_PRIVATE_KEY_FILE;
const cfg: Config = {
  appId: env("GITHUB_APP_ID"),
  clientId: env("GITHUB_CLIENT_ID"),
  clientSecret: env("GITHUB_CLIENT_SECRET"),
  privateKey: keyFile ? readFileSync(keyFile, "utf8") : env("GITHUB_PRIVATE_KEY").replace(/\\n/g, "\n"),
  owner,
  repo,
  category: env("CATEGORY", "评论"),
  site,
  publicUrl: env("PUBLIC_URL").replace(/\/$/, ""),
};
const port = Number(process.env.PORT ?? 8787);
/** 喜欢存在哪：Docker 里是挂了卷的 /app/data（compose.yaml）。 */
const likesFile = process.env.LIKES_DB ?? "data/likes.db";
mkdirSync(dirname(likesFile), { recursive: true });

createServer(
  serve({
    site,
    publicUrl: cfg.publicUrl,
    // 能来调的网页：博客自己，加上本地开发的地址（DEV_ORIGINS，逗号隔开）。
    origins: [site, ...(process.env.DEV_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)],
    behindProxy: process.env.TRUST_PROXY !== "0",
    checkPosts: process.env.CHECK_POSTS !== "0",
    gh: new GitHub(cfg),
    likes: new Likes(likesFile),
  }),
).listen(port, () => {
  console.log(`评论登录服务在 :${port}，博客 ${site}，仓库 ${owner}/${repo}，分类「${cfg.category}」`);
});
