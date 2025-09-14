import { Pool } from 'pg';
import { createClient } from 'redis';
import { LeaderboardMetrics } from './LeaderboardMetrics';

export interface LeaderboardEntry {
  userId: string;
  username: string;
  score: number;
  rank: number;
  gamesPlayed: number;
  lastUpdated: Date;
}

export interface ScoreUpdate {
  userId: string;
  username: string;
  score: number;
  gameId: string;
  gameType: string;
}

export class LeaderboardManager {
  private db: Pool;
  private redis: any; // Using any to avoid type conflicts
  private metrics: LeaderboardMetrics;

  constructor(db: Pool, redis: any) {
    this.db = db;
    this.redis = redis;
    this.metrics = new LeaderboardMetrics();
  }

  // Record score update for metrics
  recordScoreUpdate(status: 'success' | 'error', duration: number) {
    this.metrics.recordScoreUpdate(status, duration);
  }

  // Get global leaderboard
  async getGlobalLeaderboard(limit: number = 100, offset: number = 0): Promise<LeaderboardEntry[]> {
    const startTime = Date.now();
    
    try {
      // Try cache first
      const cacheKey = `leaderboard:global:${limit}:${offset}`;
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        this.metrics.recordCacheHit('global_leaderboard');
        this.metrics.recordCacheOperation('get', (Date.now() - startTime) / 1000);
        return JSON.parse(cached);
      }

      // Cache miss - get from database
      this.metrics.recordCacheMiss('global_leaderboard');
      
      const query = `
        SELECT 
          u.id as user_id,
          u.username,
          COALESCE(us.total_score, 0) as score,
          ROW_NUMBER() OVER (ORDER BY COALESCE(us.total_score, 0) DESC) as rank,
          COALESCE(us.games_played, 0) as games_played,
          us.updated_at as last_updated
        FROM users u
        LEFT JOIN user_stats us ON u.id = us.user_id
        ORDER BY score DESC, username ASC
        LIMIT $1 OFFSET $2
      `;

      const result = await this.db.query(query, [limit, offset]);
      const entries: LeaderboardEntry[] = result.rows.map(row => ({
        userId: row.user_id,
        username: row.username,
        score: row.score,
        rank: row.rank,
        gamesPlayed: row.games_played,
        lastUpdated: row.last_updated
      }));

      // Cache the result for 5 minutes
      await this.redis.setEx(cacheKey, 300, JSON.stringify(entries));
      
      // Update metrics
      this.metrics.updateActiveLeaderboardEntries(entries.length);
      this.metrics.recordLeaderboardRequest('global', 'success');
      this.metrics.recordCacheOperation('set', (Date.now() - startTime) / 1000);
      
      return entries;
    } catch (error) {
      this.metrics.recordLeaderboardRequest('global', 'error');
      throw error;
    }
  }

  // Get top players
  async getTopPlayers(limit: number = 10): Promise<LeaderboardEntry[]> {
    const startTime = Date.now();
    
    try {
      const cacheKey = `leaderboard:top:${limit}`;
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        this.metrics.recordCacheHit('top_players');
        this.metrics.recordCacheOperation('get', (Date.now() - startTime) / 1000);
        return JSON.parse(cached);
      }

      this.metrics.recordCacheMiss('top_players');
      
      const query = `
        SELECT 
          u.id as user_id,
          u.username,
          COALESCE(us.total_score, 0) as score,
          ROW_NUMBER() OVER (ORDER BY COALESCE(us.total_score, 0) DESC) as rank,
          COALESCE(us.games_played, 0) as games_played,
          us.updated_at as last_updated
        FROM users u
        LEFT JOIN user_stats us ON u.id = us.user_id
        ORDER BY score DESC, username ASC
        LIMIT $1
      `;

      const result = await this.db.query(query, [limit]);
      const entries: LeaderboardEntry[] = result.rows.map(row => ({
        userId: row.user_id,
        username: row.username,
        score: row.score,
        rank: row.rank,
        gamesPlayed: row.games_played,
        lastUpdated: row.last_updated
      }));

      // Cache for 2 minutes
      await this.redis.setEx(cacheKey, 120, JSON.stringify(entries));
      
      this.metrics.recordLeaderboardRequest('top', 'success');
      this.metrics.recordCacheOperation('set', (Date.now() - startTime) / 1000);
      
      return entries;
    } catch (error) {
      this.metrics.recordLeaderboardRequest('top', 'error');
      throw error;
    }
  }

  // Get user rank
  async getUserRank(userId: string): Promise<LeaderboardEntry | null> {
    const startTime = Date.now();
    
    try {
      const cacheKey = `leaderboard:user:${userId}`;
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        this.metrics.recordCacheHit('user_rank');
        this.metrics.recordCacheOperation('get', (Date.now() - startTime) / 1000);
        return JSON.parse(cached);
      }

      this.metrics.recordCacheMiss('user_rank');
      
      const query = `
        WITH ranked_users AS (
          SELECT 
            u.id as user_id,
            u.username,
            COALESCE(us.total_score, 0) as score,
            ROW_NUMBER() OVER (ORDER BY COALESCE(us.total_score, 0) DESC) as rank,
            COALESCE(us.games_played, 0) as games_played,
            us.updated_at as last_updated
          FROM users u
          LEFT JOIN user_stats us ON u.id = us.user_id
        )
        SELECT * FROM ranked_users WHERE user_id = $1
      `;

      const result = await this.db.query(query, [userId]);
      
      if (result.rows.length === 0) {
        this.metrics.recordLeaderboardRequest('user_rank', 'success');
        return null;
      }

      const entry: LeaderboardEntry = {
        userId: result.rows[0].user_id,
        username: result.rows[0].username,
        score: result.rows[0].score,
        rank: result.rows[0].rank,
        gamesPlayed: result.rows[0].games_played,
        lastUpdated: result.rows[0].last_updated
      };

      // Cache for 1 minute
      await this.redis.setEx(cacheKey, 60, JSON.stringify(entry));
      
      this.metrics.recordLeaderboardRequest('user_rank', 'success');
      this.metrics.recordCacheOperation('set', (Date.now() - startTime) / 1000);
      
      return entry;
    } catch (error) {
      this.metrics.recordLeaderboardRequest('user_rank', 'error');
      throw error;
    }
  }

  // Update score
  async updateScore(scoreUpdate: ScoreUpdate): Promise<void> {
    const startTime = Date.now();
    
    try {
      // Update database
      await this.db.query(`
        INSERT INTO user_stats (user_id, total_score, games_played, updated_at)
        VALUES ($1, $2, 1, NOW())
        ON CONFLICT (user_id) 
        DO UPDATE SET 
          total_score = user_stats.total_score + $2,
          games_played = user_stats.games_played + 1,
          updated_at = NOW()
      `, [scoreUpdate.userId, scoreUpdate.score]);

      // Clear relevant caches
      await this.clearLeaderboardCaches();
      
      this.metrics.recordScoreUpdate('success', (Date.now() - startTime) / 1000);
    } catch (error) {
      this.metrics.recordScoreUpdate('error', (Date.now() - startTime) / 1000);
      throw error;
    }
  }

  // Finalize game results
  async finalizeGameResults(gameId: string, gameType: string): Promise<void> {
    try {
      // Get final scores for the game
      const result = await this.db.query(`
        SELECT 
          sp.user_id,
          sp.final_score,
          u.username
        FROM session_players sp
        JOIN users u ON sp.user_id = u.id
        WHERE sp.session_id = $1
      `, [gameId]);

      // Update leaderboard for each player
      for (const row of result.rows) {
        await this.updateScore({
          userId: row.user_id,
          username: row.username,
          score: row.final_score,
          gameId,
          gameType
        });
      }

      this.metrics.recordGameResultFinalized(gameType);
    } catch (error) {
      throw error;
    }
  }

  // Clear leaderboard caches
  private async clearLeaderboardCaches(): Promise<void> {
    const keys = await this.redis.keys('leaderboard:*');
    if (keys.length > 0) {
      await this.redis.del(keys);
    }
  }

  // Get leaderboard statistics
  async getLeaderboardStats(): Promise<{
    totalPlayers: number;
    averageScore: number;
    topScore: number;
    activePlayers: number;
  }> {
    try {
      const result = await this.db.query(`
        SELECT 
          COUNT(DISTINCT u.id) as total_players,
          COALESCE(AVG(us.total_score), 0) as average_score,
          COALESCE(MAX(us.total_score), 0) as top_score,
          COUNT(DISTINCT CASE WHEN us.updated_at > NOW() - INTERVAL '7 days' THEN u.id END) as active_players
        FROM users u
        LEFT JOIN user_stats us ON u.id = us.user_id
      `);

      const stats = result.rows[0];
      
      // Update metrics
      this.metrics.updateAverageScore(stats.average_score);
      this.metrics.updateActiveLeaderboardEntries(stats.active_players);

      return {
        totalPlayers: parseInt(stats.total_players),
        averageScore: parseFloat(stats.average_score),
        topScore: parseInt(stats.top_score),
        activePlayers: parseInt(stats.active_players)
      };
    } catch (error) {
      throw error;
    }
  }

  // Get metrics
  getMetrics(): Promise<string> {
    return this.metrics.getMetrics();
  }
}
