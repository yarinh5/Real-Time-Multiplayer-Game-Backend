import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Pool } from 'pg';
import { AuthRoutes } from './routes/auth';
import { healthChecker } from '@game/shared';
// import { appConfig, validateConfig } from '../../../config';

// Load environment variables
dotenv.config();

// Validate configuration
// validateConfig();

const app = express();
const server = createServer(app);
const PORT = process.env.PORT || 3001;

// Initialize routes without database for now
const authRoutes = new AuthRoutes({} as Pool);
console.log('⚠️ Running in demo mode without database');

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS || 'http://localhost:3000'
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check endpoint
app.get('/health', async (_req, res) => {
  try {
    const healthCheck = await healthChecker.getHealthCheck('auth-service');
    res.status(200).json(healthCheck);
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      service: 'auth-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Readiness check endpoint
app.get('/ready', async (_req, res) => {
  try {
    const readinessCheck = await healthChecker.getReadinessCheck('auth-service');
    const statusCode = readinessCheck.status === 'ready' ? 200 : 503;
    res.status(statusCode).json(readinessCheck);
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'auth-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Mount auth routes
app.use('/auth', authRoutes.getRouter());

// Basic routes
app.get('/', (_req, res) => {
  res.json({
    message: 'Auth Service is running',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    endpoints: {
      register: '/auth/register',
      login: '/auth/login',
      profile: '/auth/me',
      refresh: '/auth/refresh'
    }
  });
});

// Error handling middleware
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Error:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: process.env['NODE_ENV'] === 'development' ? err.message : 'Something went wrong'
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
  console.log(`🚀 Auth Service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔍 Readiness check: http://localhost:${PORT}/ready`);
        console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
        console.log(`📦 Build Version: ${process.env.BUILD_VERSION || 'dev'}`);
        console.log(`🔑 Git SHA: ${process.env.GIT_SHA || 'local'}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  server.close(() => {
    console.log('Process terminated');
    process.exit(0);
  });
});

export default app;
