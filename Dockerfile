# syntax=docker/dockerfile:1

# ---------- Dépendances ----------
FROM node:24-alpine AS deps
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# ---------- Build ----------
FROM node:24-alpine AS builder
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate \
 && npx next build \
 && npm prune --omit=dev

# ---------- Exécution ----------
FROM node:24-alpine AS runner
# Correctifs de sécurité d'Alpine parus depuis la publication de l'image Node.
RUN apk upgrade --no-cache && apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=6104 \
    HOSTNAME=0.0.0.0

# npm, npx, corepack et yarn ne servent pas à l'exécution : ils embarquent leurs propres
# dépendances, que les scanners d'images signalent à chaque faille. Node 24 plutôt que 22 :
# son npm (11) n'embarque plus cross-spawn, alors que celui de Node 22 (npm 10) garde
# cross-spawn 7.0.6 (CVE-2026-137199) dans la couche de base, que ce rm ne fait que masquer.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
RUN addgroup -S laponie && adduser -S laponie -G laponie
COPY --from=builder --chown=laponie:laponie /app/package.json ./package.json
COPY --from=builder --chown=laponie:laponie /app/node_modules ./node_modules
COPY --from=builder --chown=laponie:laponie /app/.next ./.next
COPY --from=builder --chown=laponie:laponie /app/public ./public
COPY --from=builder --chown=laponie:laponie /app/prisma ./prisma
COPY --chown=laponie:laponie docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

USER laponie
EXPOSE 6104
ENTRYPOINT ["./docker-entrypoint.sh"]
