# 🚀 Quick Start Guide

מדריך התחלה מהירה למערכת Real-Time Multiplayer Game Backend.

## ⚡ התחלה מהירה (5 דקות)

### 1. **הפעלת התשתית**
```bash
# הפעלת PostgreSQL, Redis, Kafka
docker-compose up -d postgres redis zookeeper kafka
```

### 2. **בניית Shared Package**
```bash
cd shared
npm install
npm run build
cd ..
```

### 3. **הפעלת שירות בודד (פיתוח)**
```bash
# Auth Service
npm run dev:auth

# Game Service  
npm run dev:game

# Chat Service
npm run dev:chat

# Leaderboard Service
npm run dev:leaderboard
```

### 4. **בדיקת בריאות**
```bash
# Auth Service
curl http://localhost:3001/health

# Game Service
curl http://localhost:3002/health

# Chat Service
curl http://localhost:3003/health

# Leaderboard Service
curl http://localhost:3004/health
```

## 🐳 הפעלה עם Docker (מומלץ)

### **הפעלת כל השירותים**
```bash
npm run docker:up
```

### **בדיקת סטטוס**
```bash
docker-compose ps
```

### **צפייה בלוגים**
```bash
npm run docker:logs
```

## 🧪 בדיקות מהירות

### **Load Testing עם k6**
```bash
# התקנת k6
# Windows: choco install k6
# macOS: brew install k6
# Linux: sudo apt-get install k6

# הרצת test בסיסי
npm run load:test
```

### **Health Check מקיף**
```bash
npm run health:check
```

## 📊 Monitoring

### **Grafana Dashboard**
- **URL**: http://localhost:3000
- **Username**: admin
- **Password**: admin

### **Prometheus Metrics**
- **URL**: http://localhost:9090

## 🔧 פתרון בעיות נפוצות

### **Port already in use**
```bash
# Windows
netstat -ano | findstr :3001
taskkill /PID <process_id> /F

# Linux/Mac
lsof -i :3001
kill -9 <process_id>
```

### **Database connection failed**
```bash
# בדיקת PostgreSQL
docker exec -it game-postgres psql -U game_user -d multiplayer_game

# בדיקת Redis
docker exec -it game-redis redis-cli ping
```

### **Build errors**
```bash
# ניקוי node_modules
rm -rf node_modules package-lock.json
npm install

# בנייה מחדש של shared
cd shared && npm run build && cd ..
```

## 📱 API Testing

### **User Registration**
```bash
curl -X POST http://localhost:3001/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "testuser",
    "email": "test@example.com",
    "password": "password123"
  }'
```

### **Create Game Session**
```bash
curl -X POST http://localhost:3002/game/sessions/create \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Test Game",
    "maxPlayers": 4,
    "gameType": "battle_royale"
  }'
```

### **Get Leaderboard**
```bash
curl http://localhost:3004/leaderboard/global
```

## 🎮 WebSocket Testing

### **Game Events**
```javascript
// התחברות ל-Game Service
const socket = io('http://localhost:3002');

// הצטרפות למשחק
socket.emit('join_session', {
  sessionId: 'game-123',
  userId: 'user-456',
  username: 'Player1'
});

// האזנה לאירועים
socket.on('joined_session', (data) => {
  console.log('Joined session:', data);
});
```

### **Chat Events**
```javascript
// התחברות ל-Chat Service
const socket = io('http://localhost:3003');

// הצטרפות לחדר
socket.emit('join_room', {
  roomId: 'room-123',
  userId: 'user-456',
  username: 'Player1'
});

// שליחת הודעה
socket.emit('send_message', {
  roomId: 'room-123',
  userId: 'user-456',
  username: 'Player1',
  message: 'Hello everyone!',
  type: 'text'
});
```

## 📈 Performance Testing

### **k6 Load Test Scenarios**
- **Light Load**: 100 concurrent users
- **Medium Load**: 1,000 concurrent users  
- **Heavy Load**: 5,000 concurrent users
- **Stress Test**: 10,000 concurrent users

### **Custom Load Test**
```bash
npm run load:test:custom
```

## 🚀 Next Steps

1. **Frontend Client**: צור React/Vue.js game client
2. **Mobile App**: צור React Native mobile client
3. **Game Logic**: הוסף לוגיקת משחק מתקדמת
4. **AI Bots**: הוסף שחקנים מלאכותיים
5. **Analytics**: הוסף ניתוח נתונים מתקדם

---

**🎉 מערכת מוכנה! התחילו לשחק! 🎮**

**Need help? Check the main [README.md](README.md) for detailed documentation.**
