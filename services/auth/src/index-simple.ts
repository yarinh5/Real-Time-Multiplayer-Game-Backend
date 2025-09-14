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
const PORT = process.env['PORT'] || 3001;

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
    service: 'auth-service',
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
    service: 'auth-service',
    timestamp: new Date().toISOString()
  });
});

// Simple auth endpoints
app.post('/auth/register', (req, res) => {
  res.json({
    success: true,
    message: 'User registered successfully',
    data: {
      token: 'demo-token-' + Date.now(),
      user: {
        id: 'demo-user-id',
        username: req.body.username || 'demo-user'
      }
    }
  });
});

app.post('/auth/login', (req, res) => {
  res.json({
    success: true,
    message: 'User logged in successfully',
    data: {
      token: 'demo-token-' + Date.now(),
      user: {
        id: 'demo-user-id',
        username: req.body.username || 'demo-user'
      }
    }
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Auth Service running on port ${PORT}`);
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
