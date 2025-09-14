import { Router, Request, Response } from 'express';
import { ChatManager } from '../services/ChatManager';

export class ChatRoutes {
  private router: Router;
  private chatManager: ChatManager;

  constructor(chatManager: ChatManager) {
    this.router = Router();
    this.chatManager = chatManager;
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Get active rooms
    this.router.get('/rooms', this.getActiveRooms.bind(this));
    
    // Create new room
    this.router.post('/rooms/create', this.createRoom.bind(this));
    
    // Get room users
    this.router.get('/rooms/:roomId/users', this.getRoomUsers.bind(this));
    
    // Get room history
    this.router.get('/rooms/:roomId/history', this.getRoomHistory.bind(this));
    
    // Get chat stats
    this.router.get('/stats', this.getChatStats.bind(this));
  }

  getRouter(): Router {
    return this.router;
  }

  private async getActiveRooms(_req: Request, res: Response): Promise<void> {
    try {
      const rooms = await this.chatManager.getActiveRooms();
      
      res.json({
        success: true,
        data: rooms,
        count: rooms.length,
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting active rooms:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get active rooms',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async createRoom(req: Request, res: Response): Promise<void> {
    try {
      const { name, type, maxUsers } = req.body;

      // Validation
      if (!name || !type || !maxUsers) {
        res.status(400).json({
          success: false,
          error: 'Missing required fields',
          required: ['name', 'type', 'maxUsers']
        });
        return;
      }

      if (maxUsers < 2 || maxUsers > 1000) {
        res.status(400).json({
          success: false,
          error: 'maxUsers must be between 2 and 1000'
        });
        return;
      }

      if (!['game', 'global', 'private'].includes(type)) {
        res.status(400).json({
          success: false,
          error: 'Invalid room type',
          validTypes: ['game', 'global', 'private']
        });
        return;
      }

      const room = await this.chatManager.createRoom({
        name,
        type: type as 'game' | 'global' | 'private',
        maxUsers
      });

      res.status(201).json({
        success: true,
        data: room,
        message: 'Chat room created successfully',
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error creating room:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create chat room',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async getRoomUsers(req: Request, res: Response): Promise<void> {
    try {
      const { roomId } = req.params;
      
      if (!roomId) {
        res.status(400).json({
          success: false,
          error: 'Room ID is required'
        });
        return;
      }

      const users = await this.chatManager.getRoomUsers(roomId);
      
      res.json({
        success: true,
        data: users,
        count: users.length,
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting room users:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get room users',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async getRoomHistory(req: Request, res: Response): Promise<void> {
    try {
      const { roomId } = req.params;
      const limit = parseInt(req.query.limit as string) || 50;
      
      if (!roomId) {
        res.status(400).json({
          success: false,
          error: 'Room ID is required'
        });
        return;
      }

      if (limit > 100) {
        res.status(400).json({
          success: false,
          error: 'Limit cannot exceed 100'
        });
        return;
      }

      const messages = await this.chatManager.getRoomHistory(roomId, limit);
      
      res.json({
        success: true,
        data: messages,
        count: messages.length,
        pagination: {
          limit,
          total: messages.length
        },
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting room history:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get room history',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async getChatStats(_req: Request, res: Response): Promise<void> {
    try {
      const stats = {
        totalMessages: this.chatManager.getTotalMessages(),
        activeRooms: (await this.chatManager.getActiveRooms()).length,
        timestamp: new Date()
      };
      
      res.json({
        success: true,
        data: stats,
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting chat stats:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get chat stats',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }
}
