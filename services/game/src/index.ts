import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { Kafka, Producer, Consumer } from 'kafkajs';
import { GameSession, GameEvent, GameEventType, Player, GameStatus, GameType } from '@game/shared';
import { GameManager } from './services/GameManager';
import { GameMetrics } from './services/GameMetrics';
import { GameRoutes } from './routes/game';

// Load environment variables
dotenv.config();

const app = express();
const server = createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: process.env.NODE_ENV === 'production' 
      ? ['https://yourdomain.com'] 
      : ['http://localhost:3000', 'http://localhost:3001'],
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3002;
const METRICS_PORT = process.env.METRICS_PORT || 9092;

// Initialize services (demo mode)
const pool = {} as Pool;
console.log('⚠️ Running in demo mode without database');

const redisClient = {} as any;
console.log('⚠️ Running in demo mode without Redis');

const kafka = {} as any;
console.log('⚠️ Running in demo mode without Kafka');

const producer = {} as any;
const consumer = {} as any;

// Initialize game services
const gameManager = new GameManager(pool, redisClient, producer);
const gameMetrics = new GameMetrics();
const gameRoutes = new GameRoutes(gameManager);

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? ['https://yourdomain.com'] 
    : ['http://localhost:3000', 'http://localhost:3001']
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // limit each IP to 1000 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check endpoint
app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'healthy',
    service: 'game-service',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    activeSessions: gameManager.getActiveSessionsCount(),
    activeConnections: io.engine.clientsCount
  });
});

// Metrics endpoint for Prometheus
app.get('/metrics', async (_req, res) => {
  const metrics = await gameMetrics.getMetrics();
  res.set('Content-Type', 'text/plain');
  res.send(metrics);
});

// Mount game routes
app.use('/game', gameRoutes.getRouter());

// Basic routes
app.get('/', (_req, res) => {
  res.json({
    message: 'Game Service is running',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    activeSessions: gameManager.getActiveSessionsCount(),
    activeConnections: io.engine.clientsCount,
    endpoints: {
      sessions: '/game/sessions',
      create: '/game/sessions/create',
      join: '/game/sessions/join',
      leave: '/game/sessions/leave'
    }
  });
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log(`🔌 New game connection: ${socket.id}`);
  gameMetrics.incrementConnection();

  // Join game session
  socket.on('join_session', async (data: { sessionId: string; userId: string; username: string }) => {
    try {
      const result = await gameManager.joinSession(data.sessionId, data.userId, data.username, socket);
      if (result.success) {
        socket.join(data.sessionId);
        socket.emit('joined_session', { success: true, session: result.session });
        
        // Notify other players
        socket.to(data.sessionId).emit('player_joined', {
          player: result.player,
          timestamp: new Date()
        });

        // Publish to Kafka
        await producer.send({
          topic: 'game-events',
          messages: [{
            key: data.sessionId,
            value: JSON.stringify({
              type: 'PLAYER_JOIN',
              sessionId: data.sessionId,
              playerId: data.userId,
              username: data.username,
              timestamp: new Date()
            })
          }]
        });
      } else {
        socket.emit('joined_session', { success: false, error: result.error });
      }
    } catch (error) {
      console.error('Error joining session:', error);
      socket.emit('joined_session', { success: false, error: 'Failed to join session' });
    }
  });

  // Player action (e.g., move, shoot)
  socket.on('player_action', async (data: { sessionId: string; userId: string; action: string; payload: any }) => {
    try {
      const result = await gameManager.processPlayerAction(data.sessionId, data.userId, data.action, data.payload);
      if (result.success) {
        // Broadcast to all players in session
        io.to(data.sessionId).emit('player_action', {
          playerId: data.userId,
          action: data.action,
          payload: data.payload,
          timestamp: new Date()
        });

        // Publish to Kafka for other services
        await producer.send({
          topic: 'game-events',
          messages: [{
            key: data.sessionId,
            value: JSON.stringify({
              type: 'PLAYER_ACTION',
              sessionId: data.sessionId,
              playerId: data.userId,
              action: data.action,
              payload: data.payload,
              timestamp: new Date()
            })
          }]
        });
      }
    } catch (error) {
      console.error('Error processing player action:', error);
    }
  });

  // Leave session
  socket.on('leave_session', async (data: { sessionId: string; userId: string }) => {
    try {
      const result = await gameManager.leaveSession(data.sessionId, data.userId);
      if (result.success) {
        socket.leave(data.sessionId);
        socket.emit('left_session', { success: true });
        
        // Notify other players
        socket.to(data.sessionId).emit('player_left', {
          playerId: data.userId,
          timestamp: new Date()
        });

        // Publish to Kafka
        await producer.send({
          topic: 'game-events',
          messages: [{
            key: data.sessionId,
            value: JSON.stringify({
              type: 'PLAYER_LEAVE',
              sessionId: data.sessionId,
              playerId: data.userId,
              timestamp: new Date()
            })
          }]
        });
      }
    } catch (error) {
      console.error('Error leaving session:', error);
    }
  });

  // Disconnect handling
  socket.on('disconnect', () => {
    console.log(`🔌 Game connection closed: ${socket.id}`);
    gameMetrics.decrementConnection();
    
    // Clean up any sessions this socket was in
    gameManager.handleSocketDisconnect(socket.id);
  });
});

// Kafka consumer for game events
async function startKafkaConsumer() {
  try {
    await consumer.connect();
    await consumer.subscribe({ topic: 'game-events', fromBeginning: false });
    
    await consumer.run({
      eachMessage: async ({ topic, partition, message }: any) => {
        try {
          const event = JSON.parse(message.value?.toString() || '{}');
          console.log(`📨 Received Kafka event: ${event.type}`);
          
          // Process different event types
          switch (event.type) {
            case 'SCORE_UPDATE':
              await gameManager.updateScore(event.sessionId, event.playerId, event.score);
              break;
            case 'GAME_END':
              await gameManager.endGame(event.sessionId);
              break;
            default:
              console.log(`Unknown event type: ${event.type}`);
          }
        } catch (error) {
          console.error('Error processing Kafka message:', error);
        }
      }
    });
    
    console.log('✅ Kafka consumer started');
  } catch (error) {
    console.error('❌ Failed to start Kafka consumer:', error);
  }
}

// Error handling middleware
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Error:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong'
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Route ${req.originalUrl} not found`
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Game Service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`📈 Metrics: http://localhost:${PORT}/metrics`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
});

// Start Kafka consumer (demo mode - skip)
console.log('⚠️ Running in demo mode - skipping Kafka consumer');

// Graceful shutdown (demo mode)
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

export default app;
