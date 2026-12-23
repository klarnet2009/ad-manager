# syntax=docker/dockerfile:1

# ============================================
# Stage 1: Dependencies
# ============================================
FROM node:26-alpine AS deps
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci

# ============================================
# Stage 2: Build
# ============================================
FROM node:26-alpine AS builder
WORKDIR /app

# Copy dependencies from deps stage
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build the application
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ============================================
# Stage 3: Production Runner
# ============================================
FROM node:26-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Create non-root user for security
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy built application (public may not exist, create empty dir if needed)
RUN mkdir -p ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# Copy public if exists (using wildcard to avoid failure)
COPY --from=builder /app/public* ./public/

# Pre-create /app/data with proper ownership. When Docker mounts a
# fresh named volume over this path, it copies the directory's UID/GID from
# the image layer — so a brand-new volume comes up owned by nextjs:nodejs
# instead of root, which is what better-sqlite3 needs to create the .db file.
RUN mkdir -p /app/data

# Set ownership for everything (including /app/data)
RUN chown -R nextjs:nodejs /app

USER nextjs

EXPOSE 3100

ENV PORT=3100
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]
