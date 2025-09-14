import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { createClient } from 'redis';
import { PrismaClient } from '@prisma/client';
import { healthChecker } from '@game/shared';
import { appConfig, validateConfig } from '../../../config';
import { SyncService } from './services/SyncService';

dotenv.config();
validateConfig();

const app = express();
const server = createServer(app);
const PORT = appConfig.PORT + 7; // 3007

// Redis client
const redisClient = createClient({
  url: appConfig.REDIS_URI,
  password: appConfig.REDIS_PASSWORD
});

// Prisma client
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: appConfig.POSTGRES_URI
    }
  }
});

// Initialize sync service
const syncService = new SyncService(redisClient, prisma);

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
    const healthCheck = await healthChecker.getHealthCheck('sync-service', prisma.$queryRaw`SELECT 1`, redisClient);
    res.status(200).json(healthCheck);
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      service: 'sync-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Readiness check endpoint
app.get('/ready', async (_req, res) => {
  try {
    const readinessCheck = await healthChecker.getReadinessCheck('sync-service', prisma.$queryRaw`SELECT 1`, redisClient);
    const statusCode = readinessCheck.status === 'ready' ? 200 : 503;
    res.status(statusCode).json(readinessCheck);
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'sync-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Manual sync endpoint
app.post('/sync/leaderboard', async (req, res) => {
  try {
    const { matchId } = req.body;
    
    if (!matchId) {
      return res.status(400).json({ error: 'matchId is required' });
    }

    const result = await syncService.syncLeaderboard(matchId);
    
    res.json({
      success: true,
      message: 'Leaderboard synced successfully',
      syncedCount: result.syncedCount,
      matchId
    });
  } catch (error) {
    console.error('Error syncing leaderboard:', error);
    res.status(500).json({
      error: 'Failed to sync leaderboard',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Sync all active matches
app.post('/sync/all', async (_req, res) => {
  try {
    const result = await syncService.syncAllActiveMatches();
    
    res.json({
      success: true,
      message: 'All active matches synced successfully',
      syncedMatches: result.syncedMatches,
      totalSynced: result.totalSynced
    });
  } catch (error) {
    console.error('Error syncing all matches:', error);
    res.status(500).json({
      error: 'Failed to sync all matches',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Get sync status
app.get('/sync/status', async (_req, res) => {
  try {
    const status = await syncService.getSyncStatus();
    res.json(status);
  } catch (error) {
    console.error('Error getting sync status:', error);
    res.status(500).json({
      error: 'Failed to get sync status',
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

// Connect to database
prisma.$connect().then(() => {
  console.log('✅ Connected to PostgreSQL');
}).catch((error) => {
  console.error('❌ Failed to connect to PostgreSQL:', error);
});

redisClient.connect().catch(console.error);

// Start periodic sync
const SYNC_INTERVAL = 30000; // 30 seconds
setInterval(async () => {
  try {
    await syncService.syncAllActiveMatches();
  } catch (error) {
    console.error('Error in periodic sync:', error);
  }
}, SYNC_INTERVAL);

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Sync Service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔍 Readiness check: http://localhost:${PORT}/ready`);
  console.log(`🌍 Environment: ${appConfig.NODE_ENV}`);
  console.log(`📦 Build Version: ${appConfig.BUILD_VERSION}`);
  console.log(`🔑 Git SHA: ${appConfig.GIT_SHA}`);
  console.log(`🔄 Sync interval: ${SYNC_INTERVAL}ms`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  await redisClient.quit();
  await prisma.$disconnect();
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  await redisClient.quit();
  await prisma.$disconnect();
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

export default app;
