# 评论登录服务。在仓库根目录构建（要用到 src/lib 里前后端共用的那部分）：
#   docker compose -f server/comments/compose.yaml up -d --build
FROM node:24-alpine
WORKDIR /app
# 没有依赖：Node 24 直接跑 .ts。标成 ES 模块。
RUN echo '{"type":"module"}' > package.json
# 按目录拷，不逐个列文件：这里多一个文件、共用的那部分引了旁边的文件，镜像里都不会缺。
# 服务这边只拷 .ts：.env 和私钥不进镜像。
COPY src/lib/ src/lib/
COPY server/comments/*.ts server/comments/
# 把代码加载一遍（不起服务）：引用了没拷进来的文件，构建到这一步就报错，不等到容器起不来。
RUN node --input-type=module -e "await import('./server/comments/routes.ts'); await import('./server/comments/likes.ts')"
# 喜欢存在这里（compose.yaml 挂卷）：先建好、交给 node，新卷第一次挂上时照这个属主。
RUN mkdir -p data && chown node:node data
USER node
ENV PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "server/comments/main.ts"]
