# ═══════════════════════════════════════════════════════
#  Osiris — FFC IT Consumables
#  Dockerfile for Node.js + Express backend
#  Tuned for low-memory hosts (e.g. AWS 1GB RAM instances)
# ═══════════════════════════════════════════════════════

FROM node:20-alpine

# Ghostscript powers automatic PDF compression for Completed Works uploads
# (Info Library module). If this package is ever unavailable, the app
# gracefully falls back to storing the original, uncompressed file.
# postgresql16-client provides pg_dump/pg_restore for the Administration →
# Backup & Restore feature (matches the postgres:16-alpine DB image).
RUN apk add --no-cache ghostscript postgresql16-client

# Set working directory
WORKDIR /app

# Install dependencies first (layer caching) — npm ci is faster and
# reproducible from package-lock.json, and --omit=dev + cache clean
# keep the image (and therefore RAM used to unpack it) small.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Create non-root user for security
RUN addgroup -S osiris && adduser -S osiris -G osiris
# Scheduled backups (Administration → Backup & Restore) are written here — mounted as a volume.
RUN mkdir -p /data/backups && chown osiris:osiris /data/backups

# Copy application files
COPY --chown=osiris:osiris server.js ./
COPY --chown=osiris:osiris public/ ./public/

USER osiris

# Cap the V8 heap so Node can't balloon past what a 1GB host can spare
# once Postgres and the OS have taken their share. Adjust via
# NODE_OPTIONS env override in docker-compose.yml if the host has more RAM.
ENV NODE_OPTIONS="--max-old-space-size=256"

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/api/health || exit 1

# Start server
CMD ["node", "server.js"]
