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
COPY services/leaderboard/package*.json ./
COPY services/leaderboard/tsconfig.json ./

# התקן את כל התלויות כולל dev (בלי NODE_ENV=production!)
# npm install רגיל כי אין package-lock.json
RUN npm install

# העתק קוד
COPY services/leaderboard/src ./src

# קומפילציה
RUN npx tsc

# ---------- RUNTIME STAGE ----------
FROM node:18-alpine AS runtime
WORKDIR /app

# העתקים רק את מה שצריך לריצה
COPY services/leaderboard/package*.json ./

# התקן prod deps בלבד
RUN npm install --omit=dev

# העתק את build מהשלב הקודם
COPY --from=build /app/dist ./dist

# אם יש קבצי env/config נוספים – העתק כאן

EXPOSE 3004
CMD ["node", "dist/index.js"]
