import { register, Counter, Histogram, Gauge } from 'prom-client';

export class LeaderboardMetrics {
  // Counters
  private totalScoreUpdates: Counter<string> = new Counter({
    name: 'leaderboard_score_updates_total',
    help: 'Total number of score updates processed',
    labelNames: ['status']
  });

  private totalCacheHits: Counter<string> = new Counter({
    name: 'leaderboard_cache_hits_total',
    help: 'Total number of cache hits',
    labelNames: ['operation']
  });

  private totalCacheMisses: Counter<string> = new Counter({
    name: 'leaderboard_cache_misses_total',
    help: 'Total number of cache misses',
    labelNames: ['operation']
  });

  private totalLeaderboardRequests: Counter<string> = new Counter({
    name: 'leaderboard_requests_total',
    help: 'Total number of leaderboard requests',
    labelNames: ['endpoint', 'status']
  });

  private totalGameResultsFinalized: Counter<string> = new Counter({
    name: 'leaderboard_game_results_finalized_total',
    help: 'Total number of game results finalized',
    labelNames: ['game_type']
  });

  // Gauges
  private activeLeaderboardEntries: Gauge<string> = new Gauge({
    name: 'leaderboard_active_entries',
    help: 'Number of active leaderboard entries'
  });

  private cacheHitRate: Gauge<string> = new Gauge({
    name: 'leaderboard_cache_hit_rate',
    help: 'Cache hit rate percentage'
  });

  private averageScore: Gauge<string> = new Gauge({
    name: 'leaderboard_average_score',
    help: 'Average score across all players'
  });

  // Histograms
  private scoreUpdateLatency: Histogram<string> = new Histogram({
    name: 'leaderboard_score_update_duration_seconds',
    help: 'Duration of score update operations',
    buckets: [0.1, 0.5, 1, 2, 5]
  });

  private leaderboardQueryLatency: Histogram<string> = new Histogram({
    name: 'leaderboard_query_duration_seconds',
    help: 'Duration of leaderboard query operations',
    buckets: [0.1, 0.5, 1, 2, 5]
  });

  private cacheOperationLatency: Histogram<string> = new Histogram({
    name: 'leaderboard_cache_operation_duration_seconds',
    help: 'Duration of cache operations',
    buckets: [0.01, 0.05, 0.1, 0.5, 1]
  });

  constructor() {
    // Register all metrics
    register.registerMetric(this.totalScoreUpdates);
    register.registerMetric(this.totalCacheHits);
    register.registerMetric(this.totalCacheMisses);
    register.registerMetric(this.totalLeaderboardRequests);
    register.registerMetric(this.totalGameResultsFinalized);
    register.registerMetric(this.activeLeaderboardEntries);
    register.registerMetric(this.cacheHitRate);
    register.registerMetric(this.averageScore);
    register.registerMetric(this.scoreUpdateLatency);
    register.registerMetric(this.leaderboardQueryLatency);
    register.registerMetric(this.cacheOperationLatency);
  }

  // Score update metrics
  recordScoreUpdate(status: 'success' | 'error', duration: number) {
    this.totalScoreUpdates.inc({ status });
    this.scoreUpdateLatency.observe(duration);
  }

  // Cache metrics
  recordCacheHit(operation: string) {
    this.totalCacheHits.inc({ operation });
    this.updateCacheHitRate();
  }

  recordCacheMiss(operation: string) {
    this.totalCacheMisses.inc({ operation });
    this.updateCacheHitRate();
  }

  recordCacheOperation(operation: string, duration: number) {
    this.cacheOperationLatency.observe(duration);
  }

  // Leaderboard request metrics
  recordLeaderboardRequest(endpoint: string, status: 'success' | 'error') {
    this.totalLeaderboardRequests.inc({ endpoint, status });
  }

  // Game result metrics
  recordGameResultFinalized(gameType: string) {
    this.totalGameResultsFinalized.inc({ game_type: gameType });
  }

  // Gauge updates
  updateActiveLeaderboardEntries(count: number) {
    this.activeLeaderboardEntries.set(count);
  }

  updateAverageScore(score: number) {
    this.averageScore.set(score);
  }

  private updateCacheHitRate() {
    // Get current values directly from counters - using type assertion
    const hits = (this.totalCacheHits.get() as any).values?.[0]?.value || 0;
    const misses = (this.totalCacheMisses.get() as any).values?.[0]?.value || 0;
    const total = hits + misses;
    
    if (total > 0) {
      const hitRate = (hits / total) * 100;
      this.cacheHitRate.set(hitRate);
    }
  }

  // Get metrics for Prometheus
  getMetrics() {
    return register.metrics();
  }
}
