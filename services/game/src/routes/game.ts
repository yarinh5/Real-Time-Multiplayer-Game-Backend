import { Router, Request, Response } from 'express';
import { GameManager } from '../services/GameManager';
import { GameType, GameStatus } from '@game/shared';

export class GameRoutes {
  private router: Router;
  private gameManager: GameManager;

  constructor(gameManager: GameManager) {
    this.router = Router();
    this.gameManager = gameManager;
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Get all active sessions
    this.router.get('/sessions', this.getActiveSessions.bind(this));
    
    // Create new game session
    this.router.post('/sessions/create', this.createSession.bind(this));
    
    // Join game session
    this.router.post('/sessions/join', this.joinSession.bind(this));
    
    // Leave game session
    this.router.post('/sessions/leave', this.leaveSession.bind(this));
    
    // Get session details
    this.router.get('/sessions/:sessionId', this.getSessionDetails.bind(this));
    
    // Get session players
    this.router.get('/sessions/:sessionId/players', this.getSessionPlayers.bind(this));
    
    // Update player score
    this.router.put('/sessions/:sessionId/players/:playerId/score', this.updatePlayerScore.bind(this));
    
    // Start game session
    this.router.post('/sessions/:sessionId/start', this.startGame.bind(this));
    
    // End game session
    this.router.post('/sessions/:sessionId/end', this.endGame.bind(this));
  }

  getRouter(): Router {
    return this.router;
  }

  private async getActiveSessions(_req: Request, res: Response): Promise<void> {
    try {
      const sessions = await this.gameManager.getActiveSessions();
      res.json({
        success: true,
        data: sessions,
        count: sessions.length,
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting active sessions:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get active sessions',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async createSession(req: Request, res: Response): Promise<void> {
    try {
      const { name, maxPlayers, gameType, timeLimit, scoreMultiplier, allowSpectators } = req.body;

      // Validation
      if (!name || !maxPlayers || !gameType) {
        res.status(400).json({
          success: false,
          error: 'Missing required fields',
          required: ['name', 'maxPlayers', 'gameType']
        });
        return;
      }

      if (maxPlayers < 2 || maxPlayers > 100) {
        res.status(400).json({
          success: false,
          error: 'maxPlayers must be between 2 and 100'
        });
        return;
      }

      if (!Object.values(GameType).includes(gameType)) {
        res.status(400).json({
          success: false,
          error: 'Invalid game type',
          validTypes: Object.values(GameType)
        });
        return;
      }

      const session = await this.gameManager.createSession({
        name,
        maxPlayers,
        gameType,
        timeLimit: timeLimit || undefined,
        scoreMultiplier: scoreMultiplier || 1.0,
        allowSpectators: allowSpectators !== false
      });

      res.status(201).json({
        success: true,
        data: session,
        message: 'Game session created successfully',
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error creating session:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create game session',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async joinSession(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId, userId, username } = req.body;

      if (!sessionId || !userId || !username) {
        res.status(400).json({
          success: false,
          error: 'Missing required fields',
          required: ['sessionId', 'userId', 'username']
        });
        return;
      }

      // Note: In a real implementation, you'd need to pass a socket object
      // For now, we'll create a mock socket for the API endpoint
      const mockSocket = { id: `mock_${Date.now()}` } as any;
      
      const result = await this.gameManager.joinSession(sessionId, userId, username, mockSocket);

      if (result.success) {
        res.json({
          success: true,
          data: {
            session: result.session,
            player: result.player
          },
          message: 'Successfully joined game session',
          timestamp: new Date()
        });
      } else {
        res.status(400).json({
          success: false,
          error: result.error,
          timestamp: new Date()
        });
      }
    } catch (error) {
      console.error('Error joining session:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to join game session',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async leaveSession(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId, userId } = req.body;

      if (!sessionId || !userId) {
        res.status(400).json({
          success: false,
          error: 'Missing required fields',
          required: ['sessionId', 'userId']
        });
        return;
      }

      const result = await this.gameManager.leaveSession(sessionId, userId);

      if (result.success) {
        res.json({
          success: true,
          message: 'Successfully left game session',
          timestamp: new Date()
        });
      } else {
        res.status(400).json({
          success: false,
          error: 'Failed to leave session',
          timestamp: new Date()
        });
      }
    } catch (error) {
      console.error('Error leaving session:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to leave game session',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async getSessionDetails(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId } = req.params;
      const sessions = await this.gameManager.getActiveSessions();
      const session = sessions.find(s => s.id === sessionId);

      if (!session) {
        res.status(404).json({
          success: false,
          error: 'Session not found',
          timestamp: new Date()
        });
        return;
      }

      res.json({
        success: true,
        data: session,
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting session details:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get session details',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async getSessionPlayers(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId } = req.params;
      const sessions = await this.gameManager.getActiveSessions();
      const session = sessions.find(s => s.id === sessionId);

      if (!session) {
        res.status(404).json({
          success: false,
          error: 'Session not found',
          timestamp: new Date()
        });
        return;
      }

      res.json({
        success: true,
        data: {
          players: session.players,
          count: session.players.length
        },
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error getting session players:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get session players',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async updatePlayerScore(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId, playerId } = req.params;
      const { score } = req.body;

      if (typeof score !== 'number' || score < 0) {
        res.status(400).json({
          success: false,
          error: 'Score must be a positive number',
          timestamp: new Date()
        });
        return;
      }

      await this.gameManager.updateScore(sessionId, playerId, score);

      res.json({
        success: true,
        message: 'Player score updated successfully',
        data: { sessionId, playerId, score },
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error updating player score:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update player score',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async startGame(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId } = req.params;
      
      // This would typically be called internally, but we'll expose it as an API endpoint
      // In a real implementation, you might want to add authorization checks here
      
      res.json({
        success: true,
        message: 'Game start request received',
        data: { sessionId },
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error starting game:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to start game',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }

  private async endGame(req: Request, res: Response): Promise<void> {
    try {
      const { sessionId } = req.params;
      
      // This would typically be called internally, but we'll expose it as an API endpoint
      // In a real implementation, you might want to add authorization checks here
      
      res.json({
        success: true,
        message: 'Game end request received',
        data: { sessionId },
        timestamp: new Date()
      });
    } catch (error) {
      console.error('Error ending game:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to end game',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : 'Something went wrong'
      });
    }
  }
}
