# ── Stage 1: Dependencies (bun.lock is the single source of truth) ──
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# ── Stage 2: Build ──────────────────────────────────────────
# 22.23.5 bundles OpenSSL 3.5.9, which implements X25519MLKEM768.
FROM node:22.23.5-alpine AS builder
WORKDIR /app

# Static frontend only. The /api backend (server/, api/index.ts) runs as a Vercel Function;
# point /api/* at it with a reverse proxy if you self-host this image.
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ── Stage 3: Serve ─────────────────────────────────────────
# 1.31.10 on Alpine 3.24 is linked with OpenSSL 3.5, which implements the same hybrid group.
# This server listens on port 80 only, so the client group list is set in Node (server/tls-groups.ts).
FROM nginx:1.31.10-alpine3.24 AS production

# Custom nginx config for SPA routing
COPY --from=builder /app/dist /usr/share/nginx/html

RUN echo 'server { \
    listen 80; \
    root /usr/share/nginx/html; \
    index index.html; \
    location / { \
        try_files $uri $uri/ /index.html; \
    } \
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff2?)$ { \
        expires 1y; \
        add_header Cache-Control "public, immutable"; \
    } \
    gzip on; \
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml text/javascript image/svg+xml; \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
