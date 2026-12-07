// 一键创建评论用的 GitHub App（GitHub 的 manifest 流程）：在自己电脑上跑，浏览器里点一下「创建」，
// 拿到的 App 编号、密钥直接写进 server/comments/.env，不经过别处、不打印出来。
//
//   node server/comments/create-app.ts --public-url https://comments.你的域名
//
// 可选：--name 「App 的名字」（GitHub 上要独一无二），--site、--repo、--category（默认见 .env.example）。

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1] ?? "");

const publicUrl = (args.get("public-url") ?? "").replace(/\/$/, "");
if (!/^https:\/\/[^/]+$/.test(publicUrl)) {
  console.error("要给这个服务对外的地址，比如：node server/comments/create-app.ts --public-url https://comments.example.com");
  process.exit(1);
}
const site = (args.get("site") ?? "https://anchorite-no.github.io").replace(/\/$/, "");
const repo = args.get("repo") ?? "Anchorite-no/Anchorite-no.github.io";
const category = args.get("category") ?? "评论";
const name = args.get("name") ?? `${repo.split("/")[0]} comments`;
const port = 3999;
const state = randomBytes(12).toString("base64url");

const manifest = {
  name,
  url: site,
  description: "博客的评论：用 GitHub 账号在博客上评论、喜欢一句话。评论存在博客仓库的 Discussions 里。",
  redirect_url: `http://127.0.0.1:${port}/done`,
  callback_urls: [`${publicUrl}/callback`],
  // 公开：别的读者才能用它登录。别人把它装到自己的仓库也拿不到什么，登录服务只认博客仓库。
  public: true,
  default_permissions: { discussions: "write", metadata: "read" },
  default_events: [],
  hook_attributes: { url: `${publicUrl}/hook`, active: false },
  request_oauth_on_install: false,
  setup_on_update: false,
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const page = (body: string) =>
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>评论用的 GitHub App</title>
<style>body{font:16px/1.7 system-ui,sans-serif;margin:3em auto;max-width:34em;padding:0 20px}button{font:inherit;padding:6px 14px}code{font-size:.9em}</style>${body}</html>`;

const envLine = (k: string, v: string) => `${k}=${v}`;

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      page(`<p>点下面的按钮去 GitHub 创建「${esc(name)}」：权限只有 Discussions 读写，登录完回到 <code>${esc(publicUrl)}/callback</code>。</p>
<form action="https://github.com/settings/apps/new?state=${state}" method="post">
<input type="hidden" name="manifest" value="${esc(JSON.stringify(manifest))}">
<button>去 GitHub 创建</button></form>`),
    );
    return;
  }
  if (url.pathname === "/done") {
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.get("state") !== state) {
      res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
      res.end(page("<p>GitHub 送回来的东西对不上，回到终端重新跑一次脚本。</p>"));
      return;
    }
    const r = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "anchorite-comments" },
    });
    const app: any = await r.json().catch(() => null);
    if (!r.ok || !app?.id) {
      res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
      res.end(page(`<p>没拿到 App 的信息（${esc(String(app?.message ?? r.status))}）。码一小时内有效，回到终端重新跑一次脚本。</p>`));
      return;
    }
    const file = join(here, ".env");
    if (existsSync(file)) writeFileSync(`${file}.bak`, readFileSync(file));
    writeFileSync(
      file,
      [
        "# create-app.ts 写的。这份文件里有密钥：不要提交，只拷到服务器上。",
        envLine("SITE", site),
        envLine("REPO", repo),
        envLine("CATEGORY", category),
        envLine("PUBLIC_URL", publicUrl),
        envLine("DEV_ORIGINS", Array.from({ length: 15 }, (_, i) => `http://localhost:${4321 + i}`).join(",")),
        envLine("GITHUB_APP_ID", String(app.id)),
        envLine("GITHUB_CLIENT_ID", app.client_id),
        envLine("GITHUB_CLIENT_SECRET", app.client_secret),
        envLine("GITHUB_PRIVATE_KEY", String(app.pem).trim().replace(/\r?\n/g, "\\n")),
        envLine("PORT", "8787"),
        envLine("TRUST_PROXY", "1"),
        envLine("CHECK_POSTS", "1"),
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    const install = `${app.html_url}/installations/new`;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      page(`<p>建好了：<a href="${esc(app.html_url)}">${esc(app.slug)}</a>。编号和密钥写进了 <code>server/comments/.env</code>。</p>
<p>下一步：<a href="${esc(install)}">把它装到博客仓库</a>（选 Only select repositories → ${esc(repo)}）。</p>`),
    );
    console.log(`建好了 ${app.slug}（编号 ${app.id}），写进了 ${file}。`);
    console.log(`下一步：把它装到博客仓库 ${install}`);
    setTimeout(() => process.exit(0), 500);
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(port, "127.0.0.1", () => {
  console.log(`在浏览器里打开 http://127.0.0.1:${port}/ ，点「去 GitHub 创建」。`);
});
