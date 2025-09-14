import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Kafka, Producer, Consumer } from 'kafkajs';
import { createClient } from 'redis';
import { v4 as uuidv4 } from 'uuid';
import { healthChecker } from '@game/shared';
import { appConfig, validateConfig } from '../../../config';
import { EventService } from './services/EventService';
import { IdempotencyService } from './services/IdempotencyService';

dotenv.config();
validateConfig();

const app = express();
const server = createServer(app);
const PORT = appConfig.PORT + 6; // 3006

// Kafka setup
const kafka = new Kafka({
  clientId: appConfig.KAFKA_CLIENT_ID + '-events',
  brokers: [appConfig.KAFKA_BROKERS]
});

const producer = kafka.producer();
const consumer = kafka.consumer({ groupId: 'events-service-group' });

// Redis client
const redisClient = createClient({
  url: appConfig.REDIS_URI,
  password: appConfig.REDIS_PASSWORD
});

// Initialize services
const idempotencyService = new IdempotencyService(redisClient);
const eventService = new EventService(producer, consumer, idempotencyService);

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
    const healthCheck = await healthChecker.getHealthCheck('events-service', undefined, redisClient, kafka);
    res.status(200).json(healthCheck);
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      service: 'events-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Readiness check endpoint
app.get('/ready', async (_req, res) => {
  try {
    const readinessCheck = await healthChecker.getReadinessCheck('events-service', undefined, redisClient, kafka);
    const statusCode = readinessCheck.status === 'ready' ? 200 : 503;
    res.status(statusCode).json(readinessCheck);
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'events-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Publish game event
app.post('/events/game', async (req, res) => {
  try {
    const { userId, matchId, type, data } = req.body;
    
    if (!userId || !matchId || !type) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const eventId = uuidv4();
    const event = {
      eventId,
      userId,
      matchId,
      type,
      data,
      timestamp: Date.now()
    };

    await eventService.publishGameEvent(event);
    
    res.json({
      success: true,
      eventId,
      message: 'Game event published successfully'
    });
  } catch (error) {
    console.error('Error publishing game event:', error);
    res.status(500).json({
      error: 'Failed to publish game event',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Publish leaderboard update
app.post('/events/leaderboard', async (req, res) => {
  try {
    const { matchId, userId, score, rank } = req.body;
    
    if (!matchId || !userId || score === undefined) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const eventId = uuidv4();
    const event = {
      eventId,
      matchId,
      userId,
      score,
      rank,
      timestamp: Date.now()
    };

    await eventService.publishLeaderboardUpdate(event);
    
    res.json({
      success: true,
      eventId,
      message: 'Leaderboard update published successfully'
    });
  } catch (error) {
    console.error('Error publishing leaderboard update:', error);
    res.status(500).json({
      error: 'Failed to publish leaderboard update',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Get event status
app.get('/events/:eventId/status', async (req, res) => {
  try {
    const { eventId } = req.params;
    const status = await eventService.getEventStatus(eventId);
    res.json(status);
  } catch (error) {
    console.error('Error getting event status:', error);
    res.status(500).json({
      error: 'Failed to get event status',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Connect to Redis
redisClient.on('error', (err) => {
  console.error('Redis Client Error:', err);
});

redisClient.on('connect', () => {
  console.log('✅ Connected to Redis');
});

// Connect to Kafka
async function connectKafka() {
  try {
    await producer.connect();
    console.log('✅ Kafka producer connected');
    
    await consumer.connect();
    console.log('✅ Kafka consumer connected');
    
    // Subscribe to topics
    await consumer.subscribe({ topic: 'game.events', fromBeginning: false });
    await consumer.subscribe({ topic: 'leaderboard.updates', fromBeginning: false });
    await consumer.subscribe({ topic: 'audit.logs', fromBeginning: false });
    
    // Start consuming
    await consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        try {
          const event = JSON.parse(message.value?.toString() || '{}');
          await eventService.processEvent(topic, event);
        } catch (error) {
          console.error('Error processing message:', error);
        }
      }
    });
    
    console.log('✅ Kafka consumer started');
  } catch (error) {
    console.error('Kafka connection error:', error);
  }
}

redisClient.connect().then(() => {
  connectKafka();
});

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Events Service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔍 Readiness check: http://localhost:${PORT}/ready`);
  console.log(`🌍 Environment: ${appConfig.NODE_ENV}`);
  console.log(`📦 Build Version: ${appConfig.BUILD_VERSION}`);
  console.log(`🔑 Git SHA: ${appConfig.GIT_SHA}`);
  console.log(`📡 Kafka topics: game.events, leaderboard.updates, audit.logs`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  await producer.disconnect();
  await consumer.disconnect();
  await redisClient.quit();
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  await producer.disconnect();
  await consumer.disconnect();
  await redisClient.quit();
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

export default app;
