import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Pool } from 'pg';
import { createClient } from 'redis';
import leaderboardRoutes from './routes/leaderboard';
import { LeaderboardManager } from './services/LeaderboardManager';

const app = express();
const PORT = process.env.PORT || 3004;

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // limit each IP to 1000 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Database connection (demo mode)
const pool = {} as Pool;
console.log('⚠️ Running in demo mode without database');

// Redis connection (demo mode)
const redis = {} as any;
console.log('⚠️ Running in demo mode without Redis');

// Initialize services
const leaderboardManager = new LeaderboardManager(pool, redis);

// Store services in app.locals for route access
app.locals.leaderboardManager = leaderboardManager;

// Routes
app.use('/leaderboard', leaderboardRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'leaderboard-service',
    timestamp: new Date(),
    uptime: process.uptime()
  });
});

// Metrics endpoint
app.get('/metrics', async (req, res) => {
  try {
    const metrics = await leaderboardManager.getMetrics();
    res.set('Content-Type', 'text/plain');
    res.send(metrics);
  } catch (error) {
    console.error('Error getting metrics:', error);
    res.status(500).send('Error getting metrics');
  }
});

// Basic routes
app.get('/', (req, res) => {
  res.json({
    message: 'Leaderboard Service is running',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    endpoints: {
      global: '/leaderboard/global',
      top: '/leaderboard/top',
      user: '/leaderboard/user/:userId',
      update: '/leaderboard/update',
      stats: '/leaderboard/stats'
    }
  });
});

// Error handling middleware
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    error: 'Internal server error'
  });
});

// Graceful shutdown
const gracefulShutdown = async () => {
  console.log('Received shutdown signal, closing connections...');
  
  try {
    await pool.end();
    await redis.quit();
    console.log('Connections closed successfully');
    process.exit(0);
  } catch (error) {
    console.error('Error during shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

// Start server
const startServer = async () => {
  try {
    // Demo mode - skip database connections
    console.log('⚠️ Running in demo mode - skipping database connections');

    app.listen(PORT, () => {
      console.log(`🚀 Leaderboard Service running on port ${PORT}`);
      console.log(`📊 Metrics available at http://localhost:${PORT}/metrics`);
      console.log(`🏥 Health check at http://localhost:${PORT}/health`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
