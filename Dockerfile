FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core ./packages/core
COPY packages/vscode-ext/package.json ./packages/vscode-ext/package.json

RUN npm ci --workspace=@shopintel/mcp-server --ignore-scripts \
  && npm run build --workspace=@shopintel/mcp-server

FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY packages/vscode-ext/package.json ./packages/vscode-ext/package.json

RUN npm ci --omit=dev --omit=optional --workspace=@shopintel/mcp-server --ignore-scripts \
  && npm cache clean --force

COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/core/README.md ./packages/core/README.md
COPY --from=builder /app/packages/core/LICENSE ./packages/core/LICENSE
COPY LICENSE ./LICENSE

USER node

ENTRYPOINT ["node", "packages/core/dist/cli.js"]
