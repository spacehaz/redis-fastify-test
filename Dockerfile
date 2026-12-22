# ---- build stage: install all deps (incl. TypeScript) and compile ----
FROM node:22-alpine AS build
WORKDIR /app

RUN corepack enable
# to make yarn available

# Copy manifests first so dependency install is cached unless they change
COPY package.json yarn.lock .yarnrc.yml ./
RUN yarn install --immutable
# immutable to make sure package.json and yarn.lock are in sync

COPY tsconfig.json ./
COPY src ./src
RUN yarn build

# ---- runtime stage: only what's needed to run ----
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

# node:22-alpine ships an unprivileged "node" user
USER node

EXPOSE 3000
CMD ["node", "dist/index.js"]