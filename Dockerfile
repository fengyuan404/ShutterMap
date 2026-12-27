# ShutterMap 生产镜像：多阶段构建（支持 x64 与 ARM NAS）
# builder 阶段在容器内编译原生模块（better-sqlite3），运行阶段只带运行时依赖。
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/package.json ./package.json
EXPOSE 3001
# 指标端口（§7.20）：由 compose 以 expose 声明为仅内网可达；此处仅为文档性声明
EXPOSE 9101
VOLUME ["/app/data"]
CMD ["./node_modules/.bin/tsx", "src/server/index.ts"]
