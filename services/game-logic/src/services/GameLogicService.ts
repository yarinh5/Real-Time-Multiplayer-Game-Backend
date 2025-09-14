import { RedisService } from './RedisService';
import { AntiCheatService } from './AntiCheatService';

export interface GameAction {
  type: string;
  payload: any;
  timestamp: number;
}

export interface GameResult {
  success: boolean;
  score?: number;
  message?: string;
  data?: any;
}

export interface Player {
  userId: string;
  username: string;
  score: number;
  position: { x: number; y: number };
  lastActive: number;
}

export class GameLogicService {
  private redisService: RedisService;
  private antiCheatService: AntiCheatService;

  constructor(redisService: RedisService, antiCheatService: AntiCheatService) {
    this.redisService = redisService;
    this.antiCheatService = antiCheatService;
  }

  async joinMatch(userId: string, matchId: string, socketId: string): Promise<void> {
    try {
      // Set up player session
      await this.redisService.setSession(userId, matchId, socketId, {
        username: `Player_${userId.slice(-4)}`,
        score: 0,
        position: { x: 0, y: 0 },
        joinedAt: Date.now()
      });

      // Initialize player in leaderboard
      await this.redisService.updateScore(matchId, userId, 0);

      // Initialize game state if not exists
      const gameState = await this.redisService.getGameState(matchId);
      if (!gameState) {
        await this.redisService.setGameState(matchId, {
          status: 'active',
          startTime: Date.now(),
          playerCount: 1
        });
      } else {
        // Update player count
        const currentCount = parseInt(gameState.playerCount || '0');
        await this.redisService.setGameState(matchId, {
          ...gameState,
          playerCount: currentCount + 1
        });
      }

      console.log(`Player ${userId} joined match ${matchId}`);
    } catch (error) {
      console.error('Error joining match:', error);
      throw error;
    }
  }

  async leaveMatch(userId: string, matchId: string): Promise<void> {
    try {
      // Remove player session
      await this.redisService.deleteSession(userId);

      // Update game state
      const gameState = await this.redisService.getGameState(matchId);
      if (gameState) {
        const currentCount = parseInt(gameState.playerCount || '1');
        await this.redisService.setGameState(matchId, {
          ...gameState,
          playerCount: Math.max(0, currentCount - 1)
        });
      }

      console.log(`Player ${userId} left match ${matchId}`);
    } catch (error) {
      console.error('Error leaving match:', error);
      throw error;
    }
  }

  async processAction(userId: string, matchId: string, action: string, payload: any): Promise<GameResult> {
    try {
      // Validate action through anti-cheat
      const isValidAction = await this.antiCheatService.validateAction(userId, matchId, action, payload);
      if (!isValidAction) {
        return {
          success: false,
          message: 'Action rejected by anti-cheat system'
        };
      }

      // Process the action
      let result: GameResult;
      
      switch (action) {
        case 'move':
          result = await this.processMoveAction(userId, matchId, payload);
          break;
        case 'shoot':
          result = await this.processShootAction(userId, matchId, payload);
          break;
        case 'jump':
          result = await this.processJumpAction(userId, matchId, payload);
          break;
        case 'interact':
          result = await this.processInteractAction(userId, matchId, payload);
          break;
        default:
          result = {
            success: false,
            message: 'Unknown action type'
          };
      }

      // Update score if action was successful
      if (result.success && result.score !== undefined) {
        await this.updatePlayerScore(userId, matchId, result.score);
      }

      return result;
    } catch (error) {
      console.error('Error processing action:', error);
      return {
        success: false,
        message: 'Internal server error'
      };
    }
  }

  private async processMoveAction(userId: string, matchId: string, payload: any): Promise<GameResult> {
    try {
      const { x, y, timestamp } = payload;
      
      // Update player position
      const session = await this.redisService.getSession(userId);
      if (session) {
        await this.redisService.setSession(userId, matchId, session.socketId, {
          ...session,
          position: { x, y },
          lastActive: timestamp
        });
      }

      // Simple scoring: movement gives small points
      const score = 1;

      return {
        success: true,
        score,
        message: 'Movement processed',
        data: { position: { x, y } }
      };
    } catch (error) {
      console.error('Error processing move action:', error);
      return {
        success: false,
        message: 'Failed to process movement'
      };
    }
  }

  private async processShootAction(userId: string, matchId: string, payload: any): Promise<GameResult> {
    try {
      const { x, y, direction, timestamp } = payload;
      
      // Simple hit detection (in a real game, this would be more complex)
      const hitChance = Math.random();
      const isHit = hitChance > 0.7; // 30% hit chance
      
      let score = 0;
      if (isHit) {
        score = 10; // Points for hitting
      }

      return {
        success: true,
        score,
        message: isHit ? 'Hit!' : 'Miss',
        data: { 
          position: { x, y }, 
          direction, 
          hit: isHit 
        }
      };
    } catch (error) {
      console.error('Error processing shoot action:', error);
      return {
        success: false,
        message: 'Failed to process shot'
      };
    }
  }

  private async processJumpAction(userId: string, matchId: string, payload: any): Promise<GameResult> {
    try {
      const { x, y, timestamp } = payload;
      
      // Update player position
      const session = await this.redisService.getSession(userId);
      if (session) {
        await this.redisService.setSession(userId, matchId, session.socketId, {
          ...session,
          position: { x, y },
          lastActive: timestamp
        });
      }

      // Jumping gives points
      const score = 2;

      return {
        success: true,
        score,
        message: 'Jump processed',
        data: { position: { x, y } }
      };
    } catch (error) {
      console.error('Error processing jump action:', error);
      return {
        success: false,
        message: 'Failed to process jump'
      };
    }
  }

  private async processInteractAction(userId: string, matchId: string, payload: any): Promise<GameResult> {
    try {
      const { objectId, action, timestamp } = payload;
      
      // Simple interaction scoring
      let score = 0;
      let message = 'Interaction processed';
      
      switch (action) {
        case 'collect':
          score = 5;
          message = 'Item collected';
          break;
        case 'activate':
          score = 3;
          message = 'Object activated';
          break;
        case 'destroy':
          score = 8;
          message = 'Object destroyed';
          break;
        default:
          score = 1;
          message = 'Interaction completed';
      }

      return {
        success: true,
        score,
        message,
        data: { objectId, action }
      };
    } catch (error) {
      console.error('Error processing interact action:', error);
      return {
        success: false,
        message: 'Failed to process interaction'
      };
    }
  }

  private async updatePlayerScore(userId: string, matchId: string, scoreIncrease: number): Promise<void> {
    try {
      // Get current score
      const leaderboard = await this.redisService.getLeaderboard(matchId, 1000);
      const playerEntry = leaderboard.find(entry => entry.userId === userId);
      const currentScore = playerEntry ? playerEntry.score : 0;
      
      // Update score
      const newScore = currentScore + scoreIncrease;
      await this.redisService.updateScore(matchId, userId, newScore);
      
      // Get new rank
      const newRank = await this.redisService.getUserRank(matchId, userId);
      
      // Publish score update
      await this.redisService.publishScoreUpdate(matchId, userId, newScore, newRank);
      
      console.log(`Player ${userId} score updated: ${currentScore} -> ${newScore} (rank: ${newRank})`);
    } catch (error) {
      console.error('Error updating player score:', error);
    }
  }

  async getMatchLeaderboard(matchId: string, limit: number = 10): Promise<Array<{ userId: string; score: number; rank: number }>> {
    try {
      return await this.redisService.getLeaderboard(matchId, limit);
    } catch (error) {
      console.error('Error getting match leaderboard:', error);
      return [];
    }
  }

  async getPlayerStats(userId: string, matchId: string): Promise<{
    score: number;
    rank: number;
    actions: number;
    suspiciousFlags: number;
  }> {
    try {
      const [leaderboard, antiCheatStats] = await Promise.all([
        this.redisService.getLeaderboard(matchId, 1000),
        this.antiCheatService.getPlayerStats(userId, matchId)
      ]);
      
      const playerEntry = leaderboard.find(entry => entry.userId === userId);
      const score = playerEntry ? playerEntry.score : 0;
      const rank = playerEntry ? playerEntry.rank : -1;
      
      return {
        score,
        rank,
        actions: antiCheatStats.totalActions,
        suspiciousFlags: antiCheatStats.suspiciousFlags
      };
    } catch (error) {
      console.error('Error getting player stats:', error);
      return {
        score: 0,
        rank: -1,
        actions: 0,
        suspiciousFlags: 0
      };
    }
  }
}
