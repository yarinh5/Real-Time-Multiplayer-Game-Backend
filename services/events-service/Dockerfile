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
COPY services/events-service/package*.json ./
COPY services/events-service/tsconfig.json ./

RUN npm install

COPY services/events-service/src/ ./src/

RUN npx tsc

# ---------- RUNTIME STAGE ----------
FROM node:18-alpine AS runtime
WORKDIR /app

COPY services/events-service/package*.json ./

RUN npm install --omit=dev

COPY --from=build /app/dist ./dist

RUN addgroup -g 1001 -S nodejs
RUN adduser -S nodejs -u 1001

RUN chown -R nodejs:nodejs /app
USER nodejs

EXPOSE 3006

CMD ["node", "dist/index.js"]
