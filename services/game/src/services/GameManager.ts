import { Pool } from 'pg';
import { createClient } from 'redis';
import { Producer } from 'kafkajs';
import { Socket } from 'socket.io';
import { GameSession, Player, GameStatus, GameType, GameEvent } from '@game/shared';

export interface GameSessionData {
  id: string;
  name: string;
  maxPlayers: number;
  currentPlayers: number;
  status: GameStatus;
  gameType: GameType;
  timeLimit?: number;
  scoreMultiplier: number;
  allowSpectators: boolean;
  createdAt: Date;
  startedAt?: Date;
  endedAt?: Date;
}

export interface PlayerData {
  id: string;
  userId: string;
  username: string;
  avatar?: string;
  score: number;
  isReady: boolean;
  joinedAt: Date;
  lastSeen: Date;
  socketId?: string;
}

export interface JoinSessionResult {
  success: boolean;
  session?: GameSession;
  player?: Player;
  error?: string;
}

export interface PlayerActionResult {
  success: boolean;
  score?: number;
  error?: string;
}

export class GameManager {
  private pool: Pool;
  private redisClient: any; // Using any to avoid type conflicts
  private producer: Producer;
  private activeSessions: Map<string, GameSessionData> = new Map();
  private sessionPlayers: Map<string, Map<string, PlayerData>> = new Map();
  private socketToSession: Map<string, string> = new Map();
  private socketToPlayer: Map<string, string> = new Map();

  constructor(pool: Pool, redisClient: any, producer: Producer) {
    this.pool = pool;
    this.redisClient = redisClient;
    this.producer = producer;
    this.loadActiveSessions();
  }

  async createSession(sessionData: Omit<GameSessionData, 'id' | 'currentPlayers' | 'status' | 'createdAt'>): Promise<GameSessionData> {
    const session: GameSessionData = {
      ...sessionData,
      id: this.generateSessionId(),
      currentPlayers: 0,
      status: GameStatus.WAITING,
      createdAt: new Date()
    };

    // Store in memory for fast access
    this.activeSessions.set(session.id, session);
    this.sessionPlayers.set(session.id, new Map());

    // Store in Redis for persistence
    await this.redisClient.hSet(`session:${session.id}`, {
      id: session.id,
      name: session.name,
      maxPlayers: session.maxPlayers.toString(),
      currentPlayers: session.currentPlayers.toString(),
      status: session.status,
      gameType: session.gameType,
      timeLimit: session.timeLimit?.toString() || '',
      scoreMultiplier: session.scoreMultiplier.toString(),
      allowSpectators: session.allowSpectators.toString(),
      createdAt: session.createdAt.toISOString(),
      startedAt: session.startedAt?.toISOString() || '',
      endedAt: session.endedAt?.toISOString() || ''
    });

    // Store in PostgreSQL for long-term storage
    try {
      const query = `
        INSERT INTO game_sessions (id, name, max_players, game_type, time_limit, score_multiplier, allow_spectators, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
      `;
      
      const values = [
        session.id,
        session.name,
        session.maxPlayers,
        session.gameType,
        session.timeLimit,
        session.scoreMultiplier,
        session.allowSpectators,
        session.createdAt
      ];

      await this.pool.query(query, values);
    } catch (error) {
      console.error('Failed to store session in database:', error);
    }

    // Publish to Kafka
    await this.producer.send({
      topic: 'game-events',
      messages: [{
        key: session.id,
        value: JSON.stringify({
          type: 'SESSION_CREATED',
          sessionId: session.id,
          sessionData: session,
          timestamp: new Date()
        })
      }]
    });

    return session;
  }

  async joinSession(sessionId: string, userId: string, username: string, socket: Socket): Promise<JoinSessionResult> {
    const session = this.activeSessions.get(sessionId);
    if (!session) {
      return { success: false, error: 'Session not found' };
    }

    if (session.status !== GameStatus.WAITING) {
      return { success: false, error: 'Session is not accepting players' };
    }

    if (session.currentPlayers >= session.maxPlayers) {
      return { success: false, error: 'Session is full' };
    }

    const players = this.sessionPlayers.get(sessionId) || new Map();
    if (players.has(userId)) {
      return { success: false, error: 'Player already in session' };
    }

    const player: PlayerData = {
      id: this.generatePlayerId(),
      userId,
      username,
      score: 0,
      isReady: false,
      joinedAt: new Date(),
      lastSeen: new Date(),
      socketId: socket.id
    };

    // Add player to session
    players.set(userId, player);
    session.currentPlayers++;
    
    // Update Redis
    await this.redisClient.hSet(`session:${sessionId}`, {
      currentPlayers: session.currentPlayers.toString()
    });

    // Update PostgreSQL
    try {
      const query = `
        INSERT INTO session_players (session_id, user_id, username, avatar, score, is_ready, joined_at, last_seen)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `;
      
      const values = [
        sessionId,
        userId,
        username,
        player.avatar || null,
        player.score,
        player.isReady,
        player.joinedAt,
        player.lastSeen
      ];

      await this.pool.query(query, values);
    } catch (error) {
      console.error('Failed to store player in database:', error);
    }

    // Track socket mappings
    this.socketToSession.set(socket.id, sessionId);
    this.socketToPlayer.set(socket.id, userId);

    // Publish to Kafka
    await this.producer.send({
      topic: 'game-events',
      messages: [{
        key: sessionId,
        value: JSON.stringify({
          type: 'PLAYER_JOIN',
          sessionId,
          playerId: userId,
          username,
          timestamp: new Date()
        })
      }]
    });

    return {
      success: true,
      session: this.mapToGameSession(session, players),
      player: this.mapToPlayer(player)
    };
  }

  async leaveSession(sessionId: string, userId: string): Promise<{ success: boolean }> {
    const session = this.activeSessions.get(sessionId);
    if (!session) {
      return { success: false };
    }

    const players = this.sessionPlayers.get(sessionId);
    if (!players || !players.has(userId)) {
      return { success: false };
    }

    const player = players.get(userId)!;
    
    // Remove player from session
    players.delete(userId);
    session.currentPlayers--;

    // Clean up socket mappings
    if (player.socketId) {
      this.socketToSession.delete(player.socketId);
      this.socketToPlayer.delete(player.socketId);
    }

    // Update Redis
    await this.redisClient.hSet(`session:${sessionId}`, {
      currentPlayers: session.currentPlayers.toString()
    });

    // Update PostgreSQL
    try {
      const query = 'DELETE FROM session_players WHERE session_id = $1 AND user_id = $2';
      await this.pool.query(query, [sessionId, userId]);
    } catch (error) {
      console.error('Failed to remove player from database:', error);
    }

    // Check if session should be ended
    if (session.currentPlayers === 0) {
      await this.endGame(sessionId);
    }

    return { success: true };
  }

  async processPlayerAction(sessionId: string, userId: string, action: string, payload: any): Promise<PlayerActionResult> {
    const session = this.activeSessions.get(sessionId);
    if (!session) {
      return { success: false, error: 'Session not found' };
    }

    const players = this.sessionPlayers.get(sessionId);
    if (!players || !players.has(userId)) {
      return { success: false, error: 'Player not in session' };
    }

    const player = players.get(userId)!;
    
    // Process different action types
    switch (action) {
      case 'MOVE':
        // Update player position
        player.lastSeen = new Date();
        break;
      
      case 'SHOOT':
        // Calculate score based on game logic
        const score = this.calculateScore(action, payload, session.scoreMultiplier);
        player.score += score;
        player.lastSeen = new Date();
        
        // Update Redis
        await this.redisClient.hSet(`player:${sessionId}:${userId}`, {
          score: player.score.toString(),
          lastSeen: player.lastSeen.toISOString()
        });

        // Update PostgreSQL
        try {
          const query = 'UPDATE session_players SET score = $1, last_seen = $2 WHERE session_id = $3 AND user_id = $4';
          await this.pool.query(query, [player.score, player.lastSeen, sessionId, userId]);
        } catch (error) {
          console.error('Failed to update player score in database:', error);
        }

        // Publish score update to Kafka
        await this.producer.send({
          topic: 'game-events',
          messages: [{
            key: sessionId,
            value: JSON.stringify({
              type: 'SCORE_UPDATE',
              sessionId,
              playerId: userId,
              score: player.score,
              action,
              timestamp: new Date()
            })
          }]
        });

        return { success: true, score: player.score };
      
      case 'READY':
        player.isReady = true;
        player.lastSeen = new Date();
        
        // Check if all players are ready to start
        const allReady = Array.from(players.values()).every(p => p.isReady);
        if (allReady && players.size >= 2) {
          await this.startGame(sessionId);
        }
        break;
      
      default:
        console.log(`Unknown action: ${action}`);
        return { success: false, error: 'Unknown action' };
    }

    return { success: true };
  }

  async updateScore(sessionId: string, playerId: string, score: number): Promise<void> {
    const players = this.sessionPlayers.get(sessionId);
    if (players && players.has(playerId)) {
      const player = players.get(playerId)!;
      player.score = score;
      
      // Update Redis
      await this.redisClient.hSet(`player:${sessionId}:${playerId}`, {
        score: score.toString()
      });
    }
  }

  async endGame(sessionId: string): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;

    session.status = GameStatus.FINISHED;
    session.endedAt = new Date();

    // Update Redis
    await this.redisClient.hSet(`session:${sessionId}`, {
      status: session.status,
      endedAt: session.endedAt.toISOString()
    });

    // Update PostgreSQL
    try {
      const query = 'UPDATE game_sessions SET status = $1, ended_at = $2 WHERE id = $3';
      await this.pool.query(query, [session.status, session.endedAt, sessionId]);
    } catch (error) {
      console.error('Failed to update session status in database:', error);
    }

    // Publish game end event
    await this.producer.send({
      topic: 'game-events',
      messages: [{
        key: sessionId,
        value: JSON.stringify({
          type: 'GAME_END',
          sessionId,
          timestamp: new Date()
        })
      }]
    });
  }

  async startGame(sessionId: string): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;

    session.status = GameStatus.PLAYING;
    session.startedAt = new Date();

    // Update Redis
    await this.redisClient.hSet(`session:${sessionId}`, {
      status: session.status,
      startedAt: session.startedAt.toISOString()
    });

    // Update PostgreSQL
    try {
      const query = 'UPDATE game_sessions SET status = $1, started_at = $2 WHERE id = $3';
      await this.pool.query(query, [session.status, session.startedAt, sessionId]);
    } catch (error) {
      console.error('Failed to update session status in database:', error);
    }

    // Publish game start event
    await this.producer.send({
      topic: 'game-events',
      messages: [{
        key: sessionId,
        value: JSON.stringify({
          type: 'GAME_START',
          sessionId,
          timestamp: new Date()
        })
      }]
    });
  }

  handleSocketDisconnect(socketId: string): void {
    const sessionId = this.socketToSession.get(socketId);
    const playerId = this.socketToPlayer.get(socketId);
    
    if (sessionId && playerId) {
      this.leaveSession(sessionId, playerId);
    }
  }

  getActiveSessionsCount(): number {
    return this.activeSessions.size;
  }

  async getActiveSessions(): Promise<GameSession[]> {
    const sessions: GameSession[] = [];
    
    for (const [sessionId, sessionData] of this.activeSessions) {
      const players = this.sessionPlayers.get(sessionId) || new Map();
      sessions.push(this.mapToGameSession(sessionData, players));
    }
    
    return sessions;
  }

  private async loadActiveSessions(): Promise<void> {
    try {
      // Load from Redis first (faster)
      const sessionKeys = await this.redisClient.keys('session:*');
      
      for (const key of sessionKeys) {
        const sessionId = key.replace('session:', '');
        const sessionData = await this.redisClient.hGetAll(key);
        
        if (sessionData.id) {
          const session: GameSessionData = {
            id: sessionData.id,
            name: sessionData.name,
            maxPlayers: parseInt(sessionData.maxPlayers),
            currentPlayers: parseInt(sessionData.currentPlayers),
            status: sessionData.status as GameStatus,
            gameType: sessionData.gameType as GameType,
            timeLimit: sessionData.timeLimit ? parseInt(sessionData.timeLimit) : undefined,
            scoreMultiplier: parseFloat(sessionData.scoreMultiplier),
            allowSpectators: sessionData.allowSpectators === 'true',
            createdAt: new Date(sessionData.createdAt),
            startedAt: sessionData.startedAt ? new Date(sessionData.startedAt) : undefined,
            endedAt: sessionData.endedAt ? new Date(sessionData.endedAt) : undefined
          };
          
          this.activeSessions.set(sessionId, session);
          this.sessionPlayers.set(sessionId, new Map());
        }
      }
    } catch (error) {
      console.error('Failed to load active sessions from Redis:', error);
    }
  }

  private calculateScore(action: string, payload: any, multiplier: number): number {
    // Simple scoring logic - can be enhanced
    let baseScore = 10;
    
    if (action === 'SHOOT') {
      if (payload.hit) {
        baseScore = 100;
        if (payload.headshot) baseScore = 200;
        if (payload.distance > 100) baseScore += 50;
      }
    }
    
    return Math.floor(baseScore * multiplier);
  }

  private generateSessionId(): string {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private generatePlayerId(): string {
    return `player_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private mapToGameSession(sessionData: GameSessionData, players: Map<string, PlayerData>): GameSession {
    return {
      id: sessionData.id,
      name: sessionData.name,
      maxPlayers: sessionData.maxPlayers,
      currentPlayers: sessionData.currentPlayers,
      status: sessionData.status,
      players: Array.from(players.values()).map(p => this.mapToPlayer(p)),
      createdAt: sessionData.createdAt,
      startedAt: sessionData.startedAt,
      endedAt: sessionData.endedAt,
      settings: {
        gameType: sessionData.gameType,
        timeLimit: sessionData.timeLimit,
        scoreMultiplier: sessionData.scoreMultiplier,
        allowSpectators: sessionData.allowSpectators
      }
    };
  }

  private mapToPlayer(playerData: PlayerData): Player {
    return {
      id: playerData.id,
      userId: playerData.userId,
      username: playerData.username,
      avatar: playerData.avatar,
      score: playerData.score,
      isReady: playerData.isReady,
      joinedAt: playerData.joinedAt,
      lastSeen: playerData.lastSeen
    };
  }
}
