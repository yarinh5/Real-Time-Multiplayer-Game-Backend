import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import { healthChecker } from '@game/shared';
import { appConfig, validateConfig } from '../../../config';

dotenv.config();
validateConfig();

const app = express();
const server = createServer(app);
const PORT = appConfig.PORT;

// WebSocket server
const io = new SocketIOServer(server, {
  cors: {
    origin: appConfig.ALLOWED_ORIGINS,
    methods: ['GET', 'POST']
  }
});

// JWT Authentication middleware
const authenticateToken = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  try {
    const decoded = jwt.verify(token, appConfig.JWT_SECRET) as any;
    (req as any).user = decoded;
    next();
  } catch (error) {
    return res.status(403).json({ error: 'Invalid or expired token' });
  }
};

// WebSocket authentication
io.use((socket, next) => {
  const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return next(new Error('Authentication error: No token provided'));
  }

  try {
    const decoded = jwt.verify(token, appConfig.JWT_SECRET) as any;
    (socket as any).user = decoded;
    next();
  } catch (error) {
    next(new Error('Authentication error: Invalid token'));
  }
});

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

app.use(express.json());

// Health check endpoint
app.get('/health', async (_req, res) => {
  try {
    const healthCheck = await healthChecker.getHealthCheck('gateway-service');
    res.status(200).json(healthCheck);
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      service: 'gateway-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Readiness check endpoint
app.get('/ready', async (_req, res) => {
  try {
    const readinessCheck = await healthChecker.getReadinessCheck('gateway-service');
    const statusCode = readinessCheck.status === 'ready' ? 200 : 503;
    res.status(statusCode).json(readinessCheck);
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      service: 'gateway-service',
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Proxy routes with authentication
app.use('/auth', createProxyMiddleware({
  target: process.env.AUTH_SERVICE_URL || 'http://localhost:3001',
  changeOrigin: true,
  pathRewrite: {
    '^/auth': ''
  }
}));

// Protected routes require authentication
app.use('/game', authenticateToken, createProxyMiddleware({
  target: process.env.GAME_SERVICE_URL || 'http://localhost:3002',
  changeOrigin: true,
  pathRewrite: {
    '^/game': ''
  }
}));

app.use('/chat', authenticateToken, createProxyMiddleware({
  target: process.env.CHAT_SERVICE_URL || 'http://localhost:3003',
  changeOrigin: true,
  pathRewrite: {
    '^/chat': ''
  }
}));

app.use('/leaderboard', authenticateToken, createProxyMiddleware({
  target: process.env.LEADERBOARD_SERVICE_URL || 'http://localhost:3004',
  changeOrigin: true,
  pathRewrite: {
    '^/leaderboard': ''
  }
}));

app.get('/', (req, res) => {
  res.json({ 
    message: 'API Gateway is running',
    services: {
      auth: '/auth',
      game: '/game',
      chat: '/chat',
      leaderboard: '/leaderboard'
    }
  });
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log(`🔌 WebSocket connected: ${socket.id}`);
  
  socket.on('join_room', (data) => {
    const { roomId } = data;
    socket.join(roomId);
    socket.emit('joined_room', { roomId, userId: (socket as any).user.userId });
    console.log(`👤 User ${(socket as any).user.userId} joined room ${roomId}`);
  });
  
  socket.on('leave_room', (data) => {
    const { roomId } = data;
    socket.leave(roomId);
    socket.emit('left_room', { roomId, userId: (socket as any).user.userId });
    console.log(`👤 User ${(socket as any).user.userId} left room ${roomId}`);
  });
  
  socket.on('disconnect', () => {
    console.log(`🔌 WebSocket disconnected: ${socket.id}`);
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`🚀 API Gateway running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔍 Readiness check: http://localhost:${PORT}/ready`);
  console.log(`🌍 Environment: ${appConfig.NODE_ENV}`);
  console.log(`📦 Build Version: ${appConfig.BUILD_VERSION}`);
  console.log(`🔑 Git SHA: ${appConfig.GIT_SHA}`);
  console.log(`🔌 WebSocket server ready for connections`);
});
