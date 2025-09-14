import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createClient } from 'redis';
import { Kafka, Producer, Consumer } from 'kafkajs';
import { ChatMessage, ChatMessageType } from '@game/shared';
import { ChatManager } from './services/ChatManager';
import { ChatMetrics } from './services/ChatMetrics';
import { ChatRoutes } from './routes/chat';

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

const PORT = process.env.PORT || 3003;
const METRICS_PORT = process.env.METRICS_PORT || 9093;

// Initialize services (demo mode)
const redisClient = {} as any;
console.log('⚠️ Running in demo mode without Redis');

const kafka = {} as any;
console.log('⚠️ Running in demo mode without Kafka');

const producer = {} as any;
const consumer = {} as any;

// Initialize chat services
const chatManager = new ChatManager(redisClient, producer);
const chatMetrics = new ChatMetrics();
const chatRoutes = new ChatRoutes(chatManager);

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
    service: 'chat-service',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    activeConnections: io.engine.clientsCount,
    totalMessages: 0 // Demo mode
  });
});

// Metrics endpoint for Prometheus
app.get('/metrics', async (_req, res) => {
  const metrics = await chatMetrics.getMetrics();
  res.set('Content-Type', 'text/plain');
  res.send(metrics);
});

// Mount chat routes
app.use('/chat', chatRoutes.getRouter());

// Basic routes
app.get('/', (_req, res) => {
  res.json({
    message: 'Chat Service is running',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    activeConnections: io.engine.clientsCount,
    totalMessages: 0, // Demo mode
    endpoints: {
      messages: '/chat/messages',
      history: '/chat/history',
      stats: '/chat/stats'
    }
  });
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log(`🔌 New chat connection: ${socket.id}`);
  chatMetrics.incrementConnection();

  // Join chat room
  socket.on('join_room', async (data: { roomId: string; userId: string; username: string }) => {
    try {
      const result = await chatManager.joinRoom(data.roomId, data.userId, data.username, socket);
      if (result.success) {
        socket.join(data.roomId);
        socket.emit('joined_room', { success: true, room: result.room });
        
        // Notify other users in room
        socket.to(data.roomId).emit('user_joined', {
          userId: data.userId,
          username: data.username,
          timestamp: new Date()
        });

        // Publish to Kafka
        await producer.send({
          topic: 'chat-events',
          messages: [{
            key: data.roomId,
            value: JSON.stringify({
              type: 'USER_JOINED_CHAT',
              roomId: data.roomId,
              userId: data.userId,
              username: data.username,
              timestamp: new Date()
            })
          }]
        });
      } else {
        socket.emit('joined_room', { success: false, error: result.error });
      }
    } catch (error) {
      console.error('Error joining room:', error);
      socket.emit('joined_room', { success: false, error: 'Failed to join room' });
    }
  });

  // Send message
  socket.on('send_message', async (data: { roomId: string; userId: string; username: string; message: string; type?: ChatMessageType }) => {
    try {
      const messageData = {
        roomId: data.roomId,
        userId: data.userId,
        username: data.username,
        message: data.message,
        type: data.type || ChatMessageType.TEXT
      };

      const result = await chatManager.sendMessage(messageData);
      if (result.success) {
        // Broadcast to all users in room
        io.to(data.roomId).emit('new_message', {
          id: result.messageId,
          userId: data.userId,
          username: data.username,
          message: data.message,
          type: data.type || ChatMessageType.TEXT,
          timestamp: new Date()
        });

        // Publish to Kafka
        await producer.send({
          topic: 'chat-events',
          messages: [{
            key: data.roomId,
            value: JSON.stringify({
              type: 'NEW_MESSAGE',
              roomId: data.roomId,
              userId: data.userId,
              username: data.username,
              message: data.message,
              messageType: data.type || ChatMessageType.TEXT,
              timestamp: new Date()
            })
          }]
        });

        // Record metrics
        chatMetrics.recordMessageSent(data.type || ChatMessageType.TEXT);
      } else {
        socket.emit('message_error', { error: result.error });
      }
    } catch (error) {
      console.error('Error sending message:', error);
      socket.emit('message_error', { error: 'Failed to send message' });
    }
  });

  // Leave room
  socket.on('leave_room', async (data: { roomId: string; userId: string }) => {
    try {
      const result = await chatManager.leaveRoom(data.roomId, data.userId);
      if (result.success) {
        socket.leave(data.roomId);
        socket.emit('left_room', { success: true });
        
        // Notify other users in room
        socket.to(data.roomId).emit('user_left', {
          userId: data.userId,
          timestamp: new Date()
        });

        // Publish to Kafka
        await producer.send({
          topic: 'chat-events',
          messages: [{
            key: data.roomId,
            value: JSON.stringify({
              type: 'USER_LEFT_CHAT',
              roomId: data.roomId,
              userId: data.userId,
              timestamp: new Date()
            })
          }]
        });
      }
    } catch (error) {
      console.error('Error leaving room:', error);
    }
  });

  // Typing indicator
  socket.on('typing_start', (data: { roomId: string; userId: string; username: string }) => {
    socket.to(data.roomId).emit('user_typing', {
      userId: data.userId,
      username: data.username,
      isTyping: true
    });
  });

  socket.on('typing_stop', (data: { roomId: string; userId: string }) => {
    socket.to(data.roomId).emit('user_typing', {
      userId: data.userId,
      isTyping: false
    });
  });

  // Disconnect handling
  socket.on('disconnect', () => {
    console.log(`🔌 Chat connection closed: ${socket.id}`);
    chatMetrics.decrementConnection();
    
    // Clean up any rooms this socket was in
    chatManager.handleSocketDisconnect(socket.id);
  });
});

// Kafka consumer for chat events
async function startKafkaConsumer() {
  try {
    await consumer.connect();
    await consumer.subscribe({ topic: 'chat-events', fromBeginning: false });
    
    await consumer.run({
      eachMessage: async ({ topic, partition, message }: any) => {
        try {
          const event = JSON.parse(message.value?.toString() || '{}');
          console.log(`📨 Received Kafka event: ${event.type}`);
          
          // Process different event types
          switch (event.type) {
            case 'USER_JOINED_GAME':
              // Handle user joining game (might want to auto-join chat room)
              break;
            case 'USER_LEFT_GAME':
              // Handle user leaving game (might want to auto-leave chat room)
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
  console.log(`🚀 Chat Service running on port ${PORT}`);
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
