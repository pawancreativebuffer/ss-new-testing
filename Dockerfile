# The portal and its socket, in one image.
#
# Two processes run from this image and the task definition picks which by the
# command it gives:
#
#   web     → cd /app/web && node server.js      (Next, port 3000)
#   socket  → npx tsx socket-server/index.ts     (socket.io, port 4001)
#
# One image rather than two because they are one deploy: the socket speaks the
# same tokens and reads the same database as the app beside it, and a version
# skew between them is a bug nobody would look for.
#
# Nothing here reads a `.env` file. The socket falls back to `process.env`, so
# ECS task environment and Secrets Manager are enough — and secrets stay out of
# the image, which is the whole point.

# ---------------------------------------------------------------- dependencies
FROM node:22-slim AS deps
WORKDIR /app

# openssl is Prisma's; it refuses to generate a client without it.
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# The schema comes with the manifest: `postinstall` runs `prisma generate`, and
# that needs it here rather than after the whole source is copied.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ---------------------------------------------------------------------- build
FROM node:22-slim AS build
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY --from=deps /app/node_modules ./node_modules
# The Prisma client `postinstall` generated in the last stage. It is not in the
# repository (and is ignored by the build context), so it has to be carried
# across or `@/generated/prisma` resolves to nothing.
COPY --from=deps /app/src/generated ./src/generated
COPY . .

# The one value that cannot wait for runtime.
#
# `NEXT_PUBLIC_*` is written into the bundle as the build runs, so the address
# the school is reached at has to be known here — it is what a password-reset
# link, a donation receipt and a camp confirmation all point back to. Left
# unset it falls back to localhost, and those emails lead nowhere.
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL

# The socket's address, for the same reason: the browser opens that connection,
# so the value has to be in the bundle. Left unset, a deployed page tries
# localhost and chat never goes live — messages still send, they just do not
# appear until the screen asks again.
ARG NEXT_PUBLIC_SOCKET_URL=http://localhost:4001
ENV NEXT_PUBLIC_SOCKET_URL=$NEXT_PUBLIC_SOCKET_URL

# `output: "standalone"` in next.config.ts — the build writes a server that
# carries only the modules it actually imports.
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# -------------------------------------------------------------------- runtime
FROM node:22-slim AS runtime
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Where the socket's scheduler calls the background jobs (`socket-server/scheduler.ts`):
# the same address the bundle was built with, so the socket task needs no extra
# setting. A `CRON_BASE_URL` in the task environment still wins. The default is
# the deployed portal, because the ECS build does not pass this argument — left
# at localhost the scheduler would call its own container and every job fail.
ARG NEXT_PUBLIC_APP_URL=https://ss.creativebuffer.com
ENV CRON_BASE_URL=$NEXT_PUBLIC_APP_URL

# What the socket needs to run: the production modules, and `tsx` to read its
# TypeScript. `--ignore-scripts` keeps `postinstall` from reaching for the
# Prisma CLI, which is a dev dependency; the generated client is copied in
# below instead of being rebuilt here.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
  && npm install --no-save --ignore-scripts tsx@4 \
  && npm cache clean --force

COPY --from=build /app/src/generated ./src/generated
# The roster rule the socket shares with the portal, so both decide who is in a
# chat the same way. Left out, the socket died on start with "Cannot find
# module '../src/features/messaging/lib/group-roster'".
COPY --from=build /app/src/features/messaging/lib ./src/features/messaging/lib
COPY --from=build /app/socket-server ./socket-server
COPY --from=build /app/tsconfig.json ./tsconfig.json

# The schema changes, and the runner that applies them — see the web command
# at the foot of this file.
COPY --from=build /app/prisma/sql ./prisma/sql
COPY --from=build /app/scripts/migrate.mjs ./scripts/migrate.mjs

# The web server, in its own directory: the standalone output brings its own
# `node_modules` and would otherwise merge with the socket's.
COPY --from=build /app/.next/standalone ./web
COPY --from=build /app/.next/static ./web/.next/static
COPY --from=build /app/public ./web/public

# Next writes as it serves — the optimised copy of every image goes under
# `.next/cache`. Everything copied above belongs to root, so the unprivileged
# user could not create that directory and each image request ended in
# EACCES. The one directory the server writes to is handed to it.
RUN mkdir -p /app/web/.next/cache/images \
  && chown -R node:node /app/web/.next
# Testing server only: no S3, so uploads are written to disk here.
RUN mkdir -p /app/web/public/uploads \
  && chown -R node:node /app/web/public/uploads

# Neither process needs to be root.
USER node

# Next reads PORT; the socket reads SOCKET_PORT (see its config).
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV SOCKET_PORT=4001
EXPOSE 3000 4001

# The database is brought level, then the app starts.
#
# The schema is introspected rather than generated, so each change is a `.sql`
# file — and a second database (the RDS one) fell behind the moment there was
# more than one place to run. The runner applies only what is missing, holds a
# lock so two starting containers cannot both do it, and says "nothing to do"
# the rest of the time. It runs before the server so no request is ever served
# against a schema the code does not expect.
#
# The socket service overrides this in its task definition with:
#   ["npx","tsx","socket-server/index.ts"]
CMD ["sh", "-c", "node /app/scripts/migrate.mjs && cd /app/web && node server.js"]
