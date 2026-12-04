FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts/build.mjs scripts/
COPY public/ public/
COPY tgcloud/lib/game/ tgcloud/lib/game/
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=4392 LIFT_DATABASE_PATH=/data/lift.sqlite
RUN install -d -o node -g node /data
COPY --chown=node:node package.json ./
COPY --from=build --chown=node:node /app/dist/ dist/
COPY --chown=node:node server/ server/
COPY --chown=node:node tgcloud/lib/ tgcloud/lib/
USER node
VOLUME ["/data"]
EXPOSE 4392
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.mjs"]
