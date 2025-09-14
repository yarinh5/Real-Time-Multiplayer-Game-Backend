# ---------- BUILD STAGE ----------
FROM node:18-alpine AS build
WORKDIR /app

# Copy shared package first
COPY shared ./shared
WORKDIR /app/shared
RUN npm install
RUN npm run build

# Copy service files
WORKDIR /app
COPY services/auth/package*.json ./
COPY services/auth/tsconfig.json ./

# Install dependencies (including dev for TypeScript compilation)
RUN npm install

# Copy source code
COPY services/auth/src/index-simple.ts ./src/index.ts

# Build the application
RUN npx tsc

# ---------- RUNTIME STAGE ----------
FROM node:18-alpine AS runtime
WORKDIR /app

# Copy package files
COPY services/auth/package*.json ./

# Install production dependencies only
RUN npm install --omit=dev

# Copy built application from build stage
COPY --from=build /app/dist ./dist

# Create non-root user
RUN addgroup -g 1001 -S nodejs
RUN adduser -S nodejs -u 1001

# Change ownership of the app directory
RUN chown -R nodejs:nodejs /app
USER nodejs

# Expose port
EXPOSE 3001

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node dist/health.js

# Start the application
CMD ["node", "dist/index.js"]

