import { createClient, RedisClientType } from 'redis';
import { PrismaClient } from '@prisma/client';

export interface SyncResult {
  syncedCount: number;
  errors: string[];
  matchId: string;
}

export interface BulkSyncResult {
  syncedMatches: string[];
  totalSynced: number;
  errors: string[];
}

export interface SyncStatus {
  lastSync: Date;
  totalMatches: number;
  activeMatches: number;
  pendingSyncs: number;
  errors: string[];
}

export class SyncService {
  private redisClient: RedisClientType;
  private prisma: PrismaClient;
  private lastSync: Date = new Date();

  constructor(redisClient: RedisClientType, prisma: PrismaClient) {
    this.redisClient = redisClient;
    this.prisma = prisma;
  }

  async syncLeaderboard(matchId: string): Promise<SyncResult> {
    const result: SyncResult = {
      syncedCount: 0,
      errors: [],
      matchId
    };

    try {
      // Get leaderboard from Redis
      const leaderboard = await this.getRedisLeaderboard(matchId);
      
      if (leaderboard.length === 0) {
        console.log(`No leaderboard data found for match ${matchId}`);
        return result;
      }

      // Get existing scores from database
      const existingScores = await this.prisma.score.findMany({
        where: { matchId },
        select: { userId: true, score: true }
      });

      const existingScoresMap = new Map(
        existingScores.map(score => [score.userId, score.score])
      );

      // Prepare bulk upsert data
      const upsertData = leaderboard.map((entry, index) => ({
        userId: entry.userId,
        matchId,
        score: entry.score,
        rank: index + 1
      }));

      // Perform bulk upsert
      for (const data of upsertData) {
        await this.prisma.score.upsert({
          where: {
            userId_matchId: {
              userId: data.userId,
              matchId: data.matchId
            }
          },
          update: {
            score: data.score,
            rank: data.rank,
            updatedAt: new Date()
          },
          create: {
            userId: data.userId,
            matchId: data.matchId,
            score: data.score,
            rank: data.rank
          }
        });
      }

      result.syncedCount = upsertData.length;
      console.log(`Synced ${result.syncedCount} scores for match ${matchId}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      result.errors.push(errorMessage);
      console.error(`Error syncing leaderboard for match ${matchId}:`, error);
    }

    return result;
  }

  async syncAllActiveMatches(): Promise<BulkSyncResult> {
    const result: BulkSyncResult = {
      syncedMatches: [],
      totalSynced: 0,
      errors: []
    };

    try {
      // Get all active matches from Redis
      const activeMatches = await this.getActiveMatchesFromRedis();
      
      if (activeMatches.length === 0) {
        console.log('No active matches found for sync');
        return result;
      }

      console.log(`Starting sync for ${activeMatches.length} active matches`);

      // Sync each match
      for (const matchId of activeMatches) {
        try {
          const syncResult = await this.syncLeaderboard(matchId);
          result.totalSynced += syncResult.syncedCount;
          
          if (syncResult.syncedCount > 0) {
            result.syncedMatches.push(matchId);
          }
          
          if (syncResult.errors.length > 0) {
            result.errors.push(...syncResult.errors);
          }
        } catch (error) {
          const errorMessage = `Match ${matchId}: ${error instanceof Error ? error.message : 'Unknown error'}`;
          result.errors.push(errorMessage);
        }
      }

      this.lastSync = new Date();
      console.log(`Bulk sync completed: ${result.totalSynced} scores synced across ${result.syncedMatches.length} matches`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      result.errors.push(errorMessage);
      console.error('Error in bulk sync:', error);
    }

    return result;
  }

  private async getRedisLeaderboard(matchId: string): Promise<Array<{ userId: string; score: number }>> {
    try {
      const key = `leaderboard:${matchId}`;
      const results = await this.redisClient.zRevRangeWithScores(key, 0, 99); // Top 100
      
      return results.map(result => ({
        userId: result.value,
        score: result.score
      }));
    } catch (error) {
      console.error(`Error getting Redis leaderboard for match ${matchId}:`, error);
      return [];
    }
  }

  private async getActiveMatchesFromRedis(): Promise<string[]> {
    try {
      const pattern = 'leaderboard:*';
      const keys = await this.redisClient.keys(pattern);
      
      return keys
        .map(key => key.replace('leaderboard:', ''))
        .filter(matchId => matchId.length > 0);
    } catch (error) {
      console.error('Error getting active matches from Redis:', error);
      return [];
    }
  }

  async getSyncStatus(): Promise<SyncStatus> {
    try {
      const activeMatches = await this.getActiveMatchesFromRedis();
      const totalMatches = await this.prisma.match.count();
      const pendingSyncs = await this.getPendingSyncsCount();

      return {
        lastSync: this.lastSync,
        totalMatches,
        activeMatches: activeMatches.length,
        pendingSyncs,
        errors: []
      };
    } catch (error) {
      console.error('Error getting sync status:', error);
      return {
        lastSync: this.lastSync,
        totalMatches: 0,
        activeMatches: 0,
        pendingSyncs: 0,
        errors: [error instanceof Error ? error.message : 'Unknown error']
      };
    }
  }

  private async getPendingSyncsCount(): Promise<number> {
    try {
      // Count Redis leaderboards that haven't been synced recently
      const activeMatches = await this.getActiveMatchesFromRedis();
      let pendingCount = 0;

      for (const matchId of activeMatches) {
        const lastScoreUpdate = await this.getLastScoreUpdateTime(matchId);
        const now = Date.now();
        
        // If last update was more than 1 minute ago, consider it pending
        if (lastScoreUpdate && (now - lastScoreUpdate) > 60000) {
          pendingCount++;
        }
      }

      return pendingCount;
    } catch (error) {
      console.error('Error getting pending syncs count:', error);
      return 0;
    }
  }

  private async getLastScoreUpdateTime(matchId: string): Promise<number | null> {
    try {
      const key = `leaderboard:${matchId}`;
      const ttl = await this.redisClient.ttl(key);
      
      if (ttl > 0) {
        // Calculate when the key was last updated
        const now = Date.now();
        const keyAge = (7200 - ttl) * 1000; // Assuming 2 hour TTL
        return now - keyAge;
      }
      
      return null;
    } catch (error) {
      console.error(`Error getting last score update time for match ${matchId}:`, error);
      return null;
    }
  }

  // Recovery: Rebuild Redis from database
  async rebuildRedisFromDatabase(matchId: string): Promise<void> {
    try {
      console.log(`Rebuilding Redis leaderboard for match ${matchId} from database`);
      
      // Get scores from database
      const scores = await this.prisma.score.findMany({
        where: { matchId },
        orderBy: { score: 'desc' },
        take: 100 // Top 100
      });

      if (scores.length === 0) {
        console.log(`No scores found in database for match ${matchId}`);
        return;
      }

      // Clear existing Redis leaderboard
      const redisKey = `leaderboard:${matchId}`;
      await this.redisClient.del(redisKey);

      // Rebuild Redis leaderboard
      for (const score of scores) {
        await this.redisClient.zAdd(redisKey, {
          score: score.score,
          value: score.userId
        });
      }

      // Set TTL
      await this.redisClient.expire(redisKey, 7200); // 2 hours

      console.log(`Rebuilt Redis leaderboard for match ${matchId} with ${scores.length} scores`);
    } catch (error) {
      console.error(`Error rebuilding Redis from database for match ${matchId}:`, error);
      throw error;
    }
  }

  // Get leaderboard with fallback
  async getLeaderboardWithFallback(matchId: string, limit: number = 10): Promise<Array<{ userId: string; score: number; rank: number }>> {
    try {
      // Try Redis first
      const redisLeaderboard = await this.getRedisLeaderboard(matchId);
      
      if (redisLeaderboard.length >= limit) {
        return redisLeaderboard.slice(0, limit).map((entry, index) => ({
          ...entry,
          rank: index + 1
        }));
      }

      // Fallback to database
      console.log(`Redis leaderboard incomplete, falling back to database for match ${matchId}`);
      
      const dbScores = await this.prisma.score.findMany({
        where: { matchId },
        orderBy: { score: 'desc' },
        take: limit,
        include: {
          user: {
            select: {
              username: true
            }
          }
        }
      });

      return dbScores.map((score, index) => ({
        userId: score.userId,
        score: score.score,
        rank: index + 1
      }));
    } catch (error) {
      console.error(`Error getting leaderboard for match ${matchId}:`, error);
      return [];
    }
  }
}
