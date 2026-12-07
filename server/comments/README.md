# 评论的登录服务

博客在 GitHub Pages 上，只能发现成的文件。评论存在博客仓库的 GitHub Discussions 里，读者用自己的 GitHub 账号评论；
「用 GitHub 登录、换令牌」这一步要一把不能放进网页的密钥，所以单独放在这个小服务里。它不存评论。

喜欢不用登录，由这个服务记数（`likes.ts`，存在 `data/likes.db`，Docker 里挂在卷 `likes` 上）：每个浏览器第一次点时
生成一个随机记号，同一个记号对同一样东西只算一次；按 IP 和记号限频（只在内存里，不存 IP）。清掉浏览器数据的人能再点一次。
要备份的只有这个卷。数据库开着 WAL，服务在跑时备份要连 `likes.db-wal`、`likes.db-shm` 一起拷，或者导出一份再拷出来
（`backup.db` 已经在的话先删掉，VACUUM INTO 不覆盖；导出的文件在卷里，用 `docker compose cp` 拷到外面）：
`docker compose -f server/comments/compose.yaml exec comments node -e "new (require('node:sqlite').DatabaseSync)('data/likes.db').exec(\"VACUUM INTO 'data/backup.db'\")"`

评论在 Discussions 里怎么放：一篇文章一个帖子，有人评论过的一句话也是一个帖子（`src/lib/thread.ts`）。
帖子由这个服务用 GitHub App 的身份开；评论、回复由读者的浏览器拿着读者自己的令牌直接去 GitHub。

## 一次性的设置

### 1. 博客仓库打开 Discussions，建一个分类

仓库 Settings → General → Features → 勾上 Discussions。然后在 Discussions 页面左边 Categories 旁边的铅笔 → New category：

- 名字：`评论`（和 `.env` 里的 `CATEGORY` 一样）
- 格式（Discussion Format）：**Announcement**。这样只有你和这个 App 能开新帖，读者只能回复，帖子都是博客开的。

### 2. 创建 GitHub App（在自己电脑上）

先给服务挑一个子域名，比如 `comments.你的域名`，然后在仓库根目录：

```sh
node server/comments/create-app.ts --public-url https://comments.你的域名
```

浏览器打开它给的地址，点「去 GitHub 创建」，在 GitHub 上确认。建好以后编号和密钥会写进 `server/comments/.env`
（这份文件不提交）。最后一页有「把它装到博客仓库」的链接：选 Only select repositories，只选博客仓库。

### 3. 服务器

子域名加一条 A 记录指到服务器。服务器上：

```sh
git clone https://github.com/Anchorite-no/Anchorite-no.github.io.git blog && cd blog
# 把自己电脑上的 server/comments/.env 拷到服务器的同一个位置
docker compose -f server/comments/compose.yaml up -d --build
curl http://127.0.0.1:8787/health   # {"ok":true}
```

没有 Docker 也行：`node server/comments/main.ts`（Node 24，要先把 `.env` 里的变量导进环境）。

### 4. 加上 HTTPS

博客是 HTTPS 页面，浏览器不让它调 HTTP 的接口。

Caddy（自动签证书）：

```
comments.你的域名 {
	reverse_proxy 127.0.0.1:8787
}
```

Nginx（证书用 certbot 签）：

```nginx
server {
    listen 443 ssl;
    server_name comments.你的域名;
    ssl_certificate     /etc/letsencrypt/live/comments.你的域名/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/comments.你的域名/privkey.pem;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

服务器在大陆的话，域名要先备案，不然 80、443 端口会被拦。

最后在浏览器里打开 `https://comments.你的域名/health`，看到 `{"ok":true}` 就好了。

## 更新

```sh
cd blog && git pull && docker compose -f server/comments/compose.yaml up -d --build
```
