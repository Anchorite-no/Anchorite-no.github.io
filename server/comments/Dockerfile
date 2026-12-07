# 评论登录服务。在仓库根目录构建（要用到 src/lib/thread.ts）：
#   docker compose -f server/comments/compose.yaml up -d --build
FROM node:24-alpine
WORKDIR /app
# 没有依赖：Node 24 直接跑 .ts。标成 ES 模块。
RUN echo '{"type":"module"}' > package.json
COPY src/lib/thread.ts src/lib/thread.ts
COPY server/comments/main.ts server/comments/github.ts server/comments/logic.ts server/comments/likes.ts server/comments/
# 喜欢存在这里（compose.yaml 挂卷）：先建好、交给 node，新卷第一次挂上时照这个属主。
RUN mkdir -p data && chown node:node data
USER node
ENV PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "server/comments/main.ts"]
