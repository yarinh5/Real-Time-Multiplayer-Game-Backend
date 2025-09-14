import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createClient } from 'redis';
import { healthChecker } from '@game/shared';
import { appConfig, validateConfig } from '../../../config';
import { GameLogicService } from './services/GameLogicService';
import { AntiCheatService } from './services/AntiCheatService';
import { RedisService } from './services/RedisService';

dotenv.config();
validateConfig();

const app = express();
const server = createServer(app);
const PORT = appConfig.PORT + 5; // 3005

// Redis client
const redisClient = createClient({
  url: appConfig.REDIS_URI,
  password: appConfig.REDIS_PASSWORD
});

// WebSocket server
const io = new SocketIOServer(server, {
  cors: {
    origin: appConfig.ALLOWED_ORIGINS,
    methods: ['GET', 'POST']
  }
});

// Initialize services
const redisService = new RedisService(redisClient);
const antiCheatService = new AntiCheatService(redisService);
const gameLogicService = new GameLogicService(redisService, antiCheatService);

// Security middleware
app.use(helmet());
app.use(cors({
  origin: appConfig.ALLOWED_ORIGINS
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: appConfig.RATE_LIMIT_WINDOW_MS,
  max: appConfig.RATE_LIMIT_MAX_REQUESTS,
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

app.use(express.json({ limit: '10mb' }));

// Health check endpoint
app.get('/health', async (_req, res) => {
  try {
    const healthCheck = await healthChecker.getHealthCheck('game-logic-service', undefined, redisClient);
    res.status(200).json(healthCheck);
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      service: 'game-logic-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Readiness check endpoint
app.get('/ready', async (_req, res) => {
  try {
    const readinessCheck = await healthChecker.getReadinessCheck('game-logic-service', undefined, redisClient);
    const statusCode = readinessCheck.status === 'ready' ? 200 : 503;
    res.status(statusCode).json(readinessCheck);
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'game-logic-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Game action endpoint
app.post('/action', async (req, res) => {
  try {
    const { userId, matchId, action, payload } = req.body;
    
    if (!userId || !matchId || !action) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Anti-cheat validation
    const isValidAction = await antiCheatService.validateAction(userId, matchId, action, payload);
    if (!isValidAction) {
      return res.status(429).json({ error: 'Action rate limit exceeded or invalid' });
    }

    // Process game action
    const result = await gameLogicService.processAction(userId, matchId, action, payload);
    
    res.json(result);
  } catch (error) {
    console.error('Game action error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log(`🔌 Game Logic WebSocket connected: ${socket.id}`);
  
  socket.on('join_match', async (data) => {
    try {
      const { userId, matchId } = data;
      await gameLogicService.joinMatch(userId, matchId, socket.id);
      socket.join(`match:${matchId}`);
      socket.emit('joined_match', { matchId, userId });
      console.log(`👤 User ${userId} joined match ${matchId}`);
    } catch (error) {
      socket.emit('error', { message: 'Failed to join match' });
    }
  });
  
  socket.on('game_action', async (data) => {
    try {
      const { userId, matchId, action, payload } = data;
      
      // Anti-cheat validation
      const isValidAction = await antiCheatService.validateAction(userId, matchId, action, payload);
      if (!isValidAction) {
        socket.emit('action_rejected', { reason: 'Rate limit exceeded or invalid action' });
        return;
      }

      // Process action
      const result = await gameLogicService.processAction(userId, matchId, action, payload);
      
      // Broadcast to match room
      socket.to(`match:${matchId}`).emit('game_event', {
        userId,
        matchId,
        action,
        payload,
        result,
        timestamp: Date.now()
      });
      
      socket.emit('action_processed', result);
    } catch (error) {
      socket.emit('error', { message: 'Failed to process action' });
    }
  });
  
  socket.on('leave_match', async (data) => {
    try {
      const { userId, matchId } = data;
      await gameLogicService.leaveMatch(userId, matchId);
      socket.leave(`match:${matchId}`);
      socket.emit('left_match', { matchId, userId });
      console.log(`👤 User ${userId} left match ${matchId}`);
    } catch (error) {
      socket.emit('error', { message: 'Failed to leave match' });
    }
  });
  
  socket.on('disconnect', () => {
    console.log(`🔌 Game Logic WebSocket disconnected: ${socket.id}`);
  });
});

// Connect to Redis
redisClient.on('error', (err) => {
  console.error('Redis Client Error:', err);
});

redisClient.on('connect', () => {
  console.log('✅ Connected to Redis');
});

redisClient.connect().catch(console.error);

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Game Logic Service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔍 Readiness check: http://localhost:${PORT}/ready`);
  console.log(`🌍 Environment: ${appConfig.NODE_ENV}`);
  console.log(`📦 Build Version: ${appConfig.BUILD_VERSION}`);
  console.log(`🔑 Git SHA: ${appConfig.GIT_SHA}`);
  console.log(`🔌 WebSocket server ready for game actions`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  await redisClient.quit();
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  await redisClient.quit();
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

export default app;
