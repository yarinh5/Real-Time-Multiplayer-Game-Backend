import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';

// Load environment variables
dotenv.config();

const app = express();
const server = createServer(app);
const PORT = process.env['PORT'] || 3000;

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env['ALLOWED_ORIGINS'] || 'http://localhost:3000'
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

// Simple health check endpoint
app.get('/health', (_req, res) => {
  res.json({
    status: 'healthy',
    service: 'gateway-service',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    buildVersion: process.env['BUILD_VERSION'] || 'dev',
    gitSha: process.env['GIT_SHA'] || 'local'
  });
});

// Simple readiness check endpoint
app.get('/ready', (_req, res) => {
  res.json({
    status: 'ready',
    service: 'gateway-service',
    timestamp: new Date().toISOString()
  });
});

// Simple proxy endpoints
app.use('/auth', (req, res) => {
  res.json({
    message: 'Auth service proxy',
    method: req.method,
    path: req.path,
    timestamp: new Date().toISOString()
  });
});

app.use('/game', (req, res) => {
  res.json({
    message: 'Game service proxy',
    method: req.method,
    path: req.path,
    timestamp: new Date().toISOString()
  });
});

app.use('/chat', (req, res) => {
  res.json({
    message: 'Chat service proxy',
    method: req.method,
    path: req.path,
    timestamp: new Date().toISOString()
  });
});

app.use('/leaderboard', (req, res) => {
  res.json({
    message: 'Leaderboard service proxy',
    method: req.method,
    path: req.path,
    timestamp: new Date().toISOString()
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Gateway Service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔍 Readiness check: http://localhost:${PORT}/ready`);
  console.log(`🌍 Environment: ${process.env['NODE_ENV'] || 'development'}`);
  console.log(`📦 Build Version: ${process.env['BUILD_VERSION'] || 'dev'}`);
  console.log(`🔑 Git SHA: ${process.env['GIT_SHA'] || 'local'}`);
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

