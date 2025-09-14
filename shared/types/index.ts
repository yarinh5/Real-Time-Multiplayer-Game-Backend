// Shared types for all microservices

export interface User {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  avatar?: string;
  isVerified: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  stats?: UserStats;
}

export interface UserCreate {
  username: string;
  email: string;
  password: string;
}

export interface UserUpdate {
  username?: string;
  email?: string;
  avatar?: string;
  isVerified?: boolean;
  isActive?: boolean;
}

export interface UserStats {
  gamesPlayed: number;
  gamesWon: number;
  totalScore: number;
  averageScore: number;
  bestScore: number;
  rank: number;
}

export interface GameSession {
  id: string;
  name: string;
  maxPlayers: number;
  currentPlayers: number;
  status: GameStatus;
  players: Player[];
  createdAt: Date;
  startedAt?: Date;
  endedAt?: Date;
  settings: GameSettings;
}

export interface Player {
  id: string;
  userId: string;
  username: string;
  avatar?: string;
  score: number;
  isReady: boolean;
  joinedAt: Date;
  lastSeen: Date;
}

export interface GameSettings {
  gameType: GameType;
  timeLimit?: number; // in seconds
  scoreMultiplier: number;
  allowSpectators: boolean;
}

export enum GameStatus {
  WAITING = 'waiting',
  STARTING = 'starting',
  PLAYING = 'playing',
  FINISHED = 'finished',
  CANCELLED = 'cancelled'
}

export enum GameType {
  BATTLE_ROYALE = 'battle_royale',
  TEAM_DEATHMATCH = 'team_deathmatch',
  CAPTURE_THE_FLAG = 'capture_the_flag',
  SURVIVAL = 'survival'
}

export interface GameEvent {
  id: string;
  type: GameEventType;
  sessionId: string;
  playerId?: string;
  data: any;
  timestamp: Date;
}

export enum GameEventType {
  PLAYER_JOIN = 'player_join',
  PLAYER_LEAVE = 'player_leave',
  PLAYER_READY = 'player_ready',
  GAME_START = 'game_start',
  GAME_END = 'game_end',
  SCORE_UPDATE = 'score_update',
  PLAYER_HIT = 'player_hit',
  PLAYER_KILL = 'player_kill',
  GAME_TICK = 'game_tick'
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  userId: string;
  username: string;
  message: string;
  timestamp: Date;
  type: ChatMessageType;
}

export enum ChatMessageType {
  TEXT = 'text',
  SYSTEM = 'system',
  EMOTE = 'emote',
  COMMAND = 'command'
}

export interface LeaderboardEntry {
  userId: string;
  username: string;
  avatar?: string;
  score: number;
  rank: number;
  gamesPlayed: number;
  gamesWon: number;
  lastGameAt: Date;
}

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timestamp: Date;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface WebSocketMessage {
  type: string;
  payload: any;
  timestamp: Date;
  sessionId?: string;
  userId?: string;
}

export interface KafkaMessage {
  topic: string;
  key: string;
  value: any;
  timestamp: Date;
  partition: number;
  offset: number;
}

export interface RedisPubSubMessage {
  channel: string;
  message: string;
  timestamp: Date;
}

export interface ServiceHealth {
  service: string;
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: Date;
  uptime: number;
  version: string;
  dependencies: {
    database: boolean;
    redis: boolean;
    kafka: boolean;
  };
}

export interface Metrics {
  service: string;
  timestamp: Date;
  requests: {
    total: number;
    successful: number;
    failed: number;
    averageResponseTime: number;
  };
  websockets: {
    activeConnections: number;
    totalConnections: number;
    messagesSent: number;
    messagesReceived: number;
  };
  database: {
    queries: number;
    averageQueryTime: number;
    connections: number;
  };
  redis: {
    operations: number;
    cacheHits: number;
    cacheMisses: number;
  };
  kafka: {
    messagesProduced: number;
    messagesConsumed: number;
    lag: number;
  };
}

// Re-export utilities
export * from '../utils';
