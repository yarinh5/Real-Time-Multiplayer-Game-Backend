import { createClient, RedisClientType } from 'redis';

export class RedisService {
  private client: RedisClientType;

  constructor(client: RedisClientType) {
    this.client = client;
  }

  // Session management
  async setSession(userId: string, matchId: string, socketId: string, data: any): Promise<void> {
    const key = `session:${userId}`;
    const sessionData = {
      userId,
      matchId,
      socketId,
      lastActive: Date.now(),
      ...data
    };
    
    await this.client.hSet(key, sessionData);
    await this.client.expire(key, 3600); // 1 hour TTL
  }

  async getSession(userId: string): Promise<any> {
    const key = `session:${userId}`;
    const session = await this.client.hGetAll(key);
    return Object.keys(session).length > 0 ? session : null;
  }

  async deleteSession(userId: string): Promise<void> {
    const key = `session:${userId}`;
    await this.client.del(key);
  }

  // Leaderboard management using Redis Sorted Sets
  async updateScore(matchId: string, userId: string, score: number): Promise<void> {
    const key = `leaderboard:${matchId}`;
    await this.client.zAdd(key, { score, value: userId });
    await this.client.expire(key, 7200); // 2 hours TTL
  }

  async getLeaderboard(matchId: string, limit: number = 10): Promise<Array<{ userId: string; score: number; rank: number }>> {
    const key = `leaderboard:${matchId}`;
    const results = await this.client.zRevRangeWithScores(key, 0, limit - 1);
    
    return results.map((result, index) => ({
      userId: result.value,
      score: result.score,
      rank: index + 1
    }));
  }

  async getUserRank(matchId: string, userId: string): Promise<number> {
    const key = `leaderboard:${matchId}`;
    const rank = await this.client.zRevRank(key, userId);
    return rank !== null ? rank + 1 : -1;
  }

  // Pub/Sub for real-time updates
  async publishScoreUpdate(matchId: string, userId: string, score: number, rank: number): Promise<void> {
    const message = {
      matchId,
      userId,
      score,
      rank,
      timestamp: Date.now()
    };
    
    await this.client.publish(`score_update:${matchId}`, JSON.stringify(message));
  }

  async subscribeToScoreUpdates(matchId: string, callback: (data: any) => void): Promise<void> {
    const subscriber = this.client.duplicate();
    await subscriber.connect();
    
    await subscriber.subscribe(`score_update:${matchId}`, (message) => {
      try {
        const data = JSON.parse(message);
        callback(data);
      } catch (error) {
        console.error('Error parsing score update message:', error);
      }
    });
  }

  // Anti-cheat rate limiting
  async checkRateLimit(userId: string, action: string, windowMs: number, maxRequests: number): Promise<boolean> {
    const key = `rate_limit:${userId}:${action}`;
    const current = await this.client.incr(key);
    
    if (current === 1) {
      await this.client.expire(key, Math.ceil(windowMs / 1000));
    }
    
    return current <= maxRequests;
  }

  // Game state management
  async setGameState(matchId: string, state: any): Promise<void> {
    const key = `game_state:${matchId}`;
    await this.client.hSet(key, state);
    await this.client.expire(key, 7200); // 2 hours TTL
  }

  async getGameState(matchId: string): Promise<any> {
    const key = `game_state:${matchId}`;
    const state = await this.client.hGetAll(key);
    return Object.keys(state).length > 0 ? state : null;
  }

  // Player activity tracking
  async updatePlayerActivity(userId: string, matchId: string, action: string): Promise<void> {
    const key = `activity:${userId}:${matchId}`;
    const activity = {
      action,
      timestamp: Date.now()
    };
    
    await this.client.lPush(key, JSON.stringify(activity));
    await this.client.lTrim(key, 0, 99); // Keep last 100 activities
    await this.client.expire(key, 3600); // 1 hour TTL
  }

  async getPlayerActivity(userId: string, matchId: string, limit: number = 10): Promise<any[]> {
    const key = `activity:${userId}:${matchId}`;
    const activities = await this.client.lRange(key, 0, limit - 1);
    
    return activities.map(activity => {
      try {
        return JSON.parse(activity);
      } catch (error) {
        return null;
      }
    }).filter(Boolean);
  }

  // Health check
  async ping(): Promise<boolean> {
    try {
      const result = await this.client.ping();
      return result === 'PONG';
    } catch (error) {
      return false;
    }
  }
}
