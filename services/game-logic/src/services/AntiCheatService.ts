import { RedisService } from './RedisService';

export interface GameAction {
  type: string;
  payload: any;
  timestamp: number;
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export class AntiCheatService {
  private redisService: RedisService;
  private rateLimits: Map<string, RateLimitConfig>;

  constructor(redisService: RedisService) {
    this.redisService = redisService;
    this.rateLimits = new Map();
    
    // Configure rate limits for different actions
    this.rateLimits.set('move', { windowMs: 1000, maxRequests: 10 }); // 10 moves per second
    this.rateLimits.set('shoot', { windowMs: 1000, maxRequests: 5 }); // 5 shots per second
    this.rateLimits.set('jump', { windowMs: 1000, maxRequests: 3 }); // 3 jumps per second
    this.rateLimits.set('interact', { windowMs: 1000, maxRequests: 2 }); // 2 interactions per second
  }

  async validateAction(userId: string, matchId: string, action: string, payload: any): Promise<boolean> {
    try {
      // 1. Rate limiting check
      const rateLimitConfig = this.rateLimits.get(action);
      if (rateLimitConfig) {
        const isWithinLimit = await this.redisService.checkRateLimit(
          userId,
          action,
          rateLimitConfig.windowMs,
          rateLimitConfig.maxRequests
        );
        
        if (!isWithinLimit) {
          console.warn(`Rate limit exceeded for user ${userId}, action ${action}`);
          return false;
        }
      }

      // 2. Action-specific validation
      const isValidAction = await this.validateActionPayload(action, payload);
      if (!isValidAction) {
        console.warn(`Invalid action payload for user ${userId}, action ${action}`);
        return false;
      }

      // 3. Suspicious activity detection
      const isSuspicious = await this.detectSuspiciousActivity(userId, matchId, action, payload);
      if (isSuspicious) {
        console.warn(`Suspicious activity detected for user ${userId}, action ${action}`);
        return false;
      }

      // 4. Record activity for analysis
      await this.redisService.updatePlayerActivity(userId, matchId, action);

      return true;
    } catch (error) {
      console.error('Anti-cheat validation error:', error);
      return false;
    }
  }

  private async validateActionPayload(action: string, payload: any): Promise<boolean> {
    switch (action) {
      case 'move':
        return this.validateMoveAction(payload);
      case 'shoot':
        return this.validateShootAction(payload);
      case 'jump':
        return this.validateJumpAction(payload);
      case 'interact':
        return this.validateInteractAction(payload);
      default:
        return true; // Allow unknown actions for extensibility
    }
  }

  private validateMoveAction(payload: any): boolean {
    if (!payload || typeof payload !== 'object') return false;
    
    const { x, y, timestamp } = payload;
    
    // Validate coordinates
    if (typeof x !== 'number' || typeof y !== 'number') return false;
    if (x < 0 || x > 1000 || y < 0 || y > 1000) return false;
    
    // Validate timestamp
    if (typeof timestamp !== 'number') return false;
    const now = Date.now();
    if (timestamp > now + 1000 || timestamp < now - 5000) return false; // Allow 1s future, 5s past
    
    return true;
  }

  private validateShootAction(payload: any): boolean {
    if (!payload || typeof payload !== 'object') return false;
    
    const { x, y, direction, timestamp } = payload;
    
    // Validate coordinates
    if (typeof x !== 'number' || typeof y !== 'number') return false;
    if (x < 0 || x > 1000 || y < 0 || y > 1000) return false;
    
    // Validate direction
    if (typeof direction !== 'number') return false;
    if (direction < 0 || direction >= 360) return false;
    
    // Validate timestamp
    if (typeof timestamp !== 'number') return false;
    const now = Date.now();
    if (timestamp > now + 1000 || timestamp < now - 5000) return false;
    
    return true;
  }

  private validateJumpAction(payload: any): boolean {
    if (!payload || typeof payload !== 'object') return false;
    
    const { x, y, timestamp } = payload;
    
    // Validate coordinates
    if (typeof x !== 'number' || typeof y !== 'number') return false;
    if (x < 0 || x > 1000 || y < 0 || y > 1000) return false;
    
    // Validate timestamp
    if (typeof timestamp !== 'number') return false;
    const now = Date.now();
    if (timestamp > now + 1000 || timestamp < now - 5000) return false;
    
    return true;
  }

  private validateInteractAction(payload: any): boolean {
    if (!payload || typeof payload !== 'object') return false;
    
    const { objectId, action, timestamp } = payload;
    
    // Validate object ID
    if (typeof objectId !== 'string' || objectId.length === 0) return false;
    
    // Validate action
    if (typeof action !== 'string' || action.length === 0) return false;
    
    // Validate timestamp
    if (typeof timestamp !== 'number') return false;
    const now = Date.now();
    if (timestamp > now + 1000 || timestamp < now - 5000) return false;
    
    return true;
  }

  private async detectSuspiciousActivity(userId: string, matchId: string, action: string, payload: any): Promise<boolean> {
    try {
      // Get recent activity
      const recentActivity = await this.redisService.getPlayerActivity(userId, matchId, 20);
      
      if (recentActivity.length < 5) return false; // Not enough data
      
      // Check for impossible movement patterns
      if (action === 'move') {
        const lastMove = recentActivity.find(a => a.action === 'move');
        if (lastMove && lastMove.payload) {
          const timeDiff = payload.timestamp - lastMove.payload.timestamp;
          const distance = Math.sqrt(
            Math.pow(payload.x - lastMove.payload.x, 2) + 
            Math.pow(payload.y - lastMove.payload.y, 2)
          );
          
          // Check for impossible speed (more than 100 units per 100ms)
          const maxSpeed = 100;
          const maxDistance = maxSpeed * (timeDiff / 1000);
          
          if (distance > maxDistance) {
            console.warn(`Impossible movement detected for user ${userId}: ${distance} units in ${timeDiff}ms`);
            return true;
          }
        }
      }
      
      // Check for action spam
      const recentActions = recentActivity.filter(a => a.action === action);
      if (recentActions.length > 10) {
        const timeSpan = recentActions[0].timestamp - recentActions[9].timestamp;
        if (timeSpan < 1000) { // More than 10 actions in 1 second
          console.warn(`Action spam detected for user ${userId}: ${action}`);
          return true;
        }
      }
      
      return false;
    } catch (error) {
      console.error('Suspicious activity detection error:', error);
      return false;
    }
  }

  // Get player statistics for monitoring
  async getPlayerStats(userId: string, matchId: string): Promise<{
    totalActions: number;
    actionsPerSecond: number;
    suspiciousFlags: number;
    lastActivity: number;
  }> {
    try {
      const activities = await this.redisService.getPlayerActivity(userId, matchId, 100);
      
      const now = Date.now();
      const oneMinuteAgo = now - 60000;
      const recentActivities = activities.filter(a => a.timestamp > oneMinuteAgo);
      
      return {
        totalActions: activities.length,
        actionsPerSecond: recentActivities.length / 60,
        suspiciousFlags: 0, // This would be tracked separately in a real implementation
        lastActivity: activities.length > 0 ? activities[0].timestamp : 0
      };
    } catch (error) {
      console.error('Error getting player stats:', error);
      return {
        totalActions: 0,
        actionsPerSecond: 0,
        suspiciousFlags: 0,
        lastActivity: 0
      };
    }
  }
}
