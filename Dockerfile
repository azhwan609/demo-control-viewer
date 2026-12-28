FROM node:22.23.4-slim AS dependencies
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable \
    && corepack prepare pnpm@11.25.0 --activate \
    && pnpm install --frozen-lockfile --prod

FROM node:22.23.4-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000

COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./package.json
COPY server.js ./server.js
COPY server ./server
COPY public ./public

USER node
EXPOSE 3000
CMD ["node", "server.js"]
