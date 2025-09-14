import { Router, Request, Response } from 'express';
import { LeaderboardManager } from '../services/LeaderboardManager';

const router = Router();

// Get global leaderboard
router.get('/global', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 100;
    const offset = parseInt(req.query.offset as string) || 0;
    
    const leaderboard = await req.app.locals.leaderboardManager.getGlobalLeaderboard(limit, offset);
    
    res.json({
      success: true,
      data: leaderboard,
      pagination: {
        limit,
        offset,
        total: leaderboard.length
      }
    });
  } catch (error) {
    console.error('Error getting global leaderboard:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred'
    });
  }
});

// Get top players
router.get('/top', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 10;
    const leaderboard = await req.app.locals.leaderboardManager.getTopPlayers(limit);
    
    res.json({
      success: true,
      data: leaderboard,
      count: leaderboard.length
    });
  } catch (error) {
    console.error('Error getting top players:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred'
    });
  }
});

// Get user rank
router.get('/user/:userId', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const userRank = await req.app.locals.leaderboardManager.getUserRank(userId);
    
    if (!userRank) {
      return res.status(404).json({
        success: false,
        error: 'User not found in leaderboard'
      });
    }
    
    res.json({
      success: true,
      data: userRank
    });
  } catch (error) {
    console.error('Error getting user rank:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred'
    });
  }
});

// Update score
router.post('/update', async (req: Request, res: Response) => {
  try {
    const { userId, username, score, gameId, gameType } = req.body;
    
    if (!userId || !username || score === undefined || !gameId || !gameType) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: userId, username, score, gameId, gameType'
      });
    }
    
    await req.app.locals.leaderboardManager.updateScore({
      userId,
      username,
      score: parseInt(score),
      gameId,
      gameType
    });
    
    res.json({
      success: true,
      message: 'Score updated successfully'
    });
  } catch (error) {
    console.error('Error updating score:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred'
    });
  }
});

// Get leaderboard statistics
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const stats = await req.app.locals.leaderboardManager.getLeaderboardStats();
    
    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error('Error getting leaderboard stats:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred'
    });
  }
});

// Finalize game results
router.post('/finalize-game', async (req: Request, res: Response) => {
  try {
    const { gameId, gameType } = req.body;
    
    if (!gameId || !gameType) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: gameId, gameType'
      });
    }
    
    await req.app.locals.leaderboardManager.finalizeGameResults(gameId, gameType);
    
    res.json({
      success: true,
      message: 'Game results finalized successfully'
    });
  } catch (error) {
    console.error('Error finalizing game results:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred'
    });
  }
});

export default router;
