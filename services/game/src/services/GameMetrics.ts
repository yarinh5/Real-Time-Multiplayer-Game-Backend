import { Registry, Counter, Histogram, Gauge } from 'prom-client';

export class GameMetrics {
  private registry: Registry;
  
  // Counters
  private totalConnections!: Counter;
  private totalDisconnections!: Counter;
  private totalActions!: Counter;
  private totalSessions!: Counter;
  private totalScoreUpdates!: Counter;
  
  // Gauges
  private activeConnections!: Gauge;
  private activeSessions!: Gauge;
  private activePlayers!: Gauge;
  
  // Histograms
  private actionLatency!: Histogram;
  private sessionDuration!: Histogram;
  private scoreUpdateLatency!: Histogram;

  constructor() {
    this.registry = new Registry();
    
    // Initialize metrics
    this.initializeMetrics();
  }

  private initializeMetrics(): void {
    // Counters
    this.totalConnections = new Counter({
      name: 'game_total_connections',
      help: 'Total number of WebSocket connections',
      labelNames: ['service']
    });

    this.totalDisconnections = new Counter({
      name: 'game_total_disconnections',
      help: 'Total number of WebSocket disconnections',
      labelNames: ['service']
    });

    this.totalActions = new Counter({
      name: 'game_total_actions',
      help: 'Total number of player actions',
      labelNames: ['action_type', 'service']
    });

    this.totalSessions = new Counter({
      name: 'game_total_sessions',
      help: 'Total number of game sessions created',
      labelNames: ['game_type', 'service']
    });

    this.totalScoreUpdates = new Counter({
      name: 'game_total_score_updates',
      help: 'Total number of score updates',
      labelNames: ['service']
    });

    // Gauges
    this.activeConnections = new Gauge({
      name: 'game_active_connections',
      help: 'Number of active WebSocket connections',
      labelNames: ['service']
    });

    this.activeSessions = new Gauge({
      name: 'game_active_sessions',
      help: 'Number of active game sessions',
      labelNames: ['service']
    });

    this.activePlayers = new Gauge({
      name: 'game_active_players',
      help: 'Number of active players across all sessions',
      labelNames: ['service']
    });

    // Histograms
    this.actionLatency = new Histogram({
      name: 'game_action_latency_seconds',
      help: 'Latency of player actions in seconds',
      labelNames: ['action_type', 'service'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5]
    });

    this.sessionDuration = new Histogram({
      name: 'game_session_duration_seconds',
      help: 'Duration of game sessions in seconds',
      labelNames: ['game_type', 'service'],
      buckets: [10, 30, 60, 300, 600, 1800, 3600, 7200]
    });

    this.scoreUpdateLatency = new Histogram({
      name: 'game_score_update_latency_seconds',
      help: 'Latency of score updates in seconds',
      labelNames: ['service'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1]
    });

    // Register all metrics
    this.registry.registerMetric(this.totalConnections);
    this.registry.registerMetric(this.totalDisconnections);
    this.registry.registerMetric(this.totalActions);
    this.registry.registerMetric(this.totalSessions);
    this.registry.registerMetric(this.totalScoreUpdates);
    this.registry.registerMetric(this.activeConnections);
    this.registry.registerMetric(this.activeSessions);
    this.registry.registerMetric(this.activePlayers);
    this.registry.registerMetric(this.actionLatency);
    this.registry.registerMetric(this.sessionDuration);
    this.registry.registerMetric(this.scoreUpdateLatency);

    // Set initial values
    this.activeConnections.set({ service: 'game-service' }, 0);
    this.activeSessions.set({ service: 'game-service' }, 0);
    this.activePlayers.set({ service: 'game-service' }, 0);
  }

  incrementConnection(): void {
    this.totalConnections.inc({ service: 'game-service' });
    this.activeConnections.inc({ service: 'game-service' });
  }

  decrementConnection(): void {
    this.totalDisconnections.inc({ service: 'game-service' });
    this.activeConnections.dec({ service: 'game-service' });
  }

  recordAction(actionType: string, latency: number): void {
    this.totalActions.inc({ action_type: actionType, service: 'game-service' });
    this.actionLatency.observe({ action_type: actionType, service: 'game-service' }, latency);
  }

  recordSessionCreated(gameType: string): void {
    this.totalSessions.inc({ game_type: gameType, service: 'game-service' });
    this.activeSessions.inc({ service: 'game-service' });
  }

  recordSessionEnded(gameType: string, duration: number): void {
    this.activeSessions.dec({ service: 'game-service' });
    this.sessionDuration.observe({ game_type: gameType, service: 'game-service' }, duration);
  }

  recordScoreUpdate(latency: number): void {
    this.totalScoreUpdates.inc({ service: 'game-service' });
    this.scoreUpdateLatency.observe({ service: 'game-service' }, latency);
  }

  updateActivePlayers(count: number): void {
    this.activePlayers.set({ service: 'game-service' }, count);
  }

  async getMetrics(): Promise<string> {
    return await this.registry.metrics();
  }

  getRegistry(): Registry {
    return this.registry;
  }
}
