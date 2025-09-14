import { Registry, Counter, Histogram, Gauge } from 'prom-client';

export class ChatMetrics {
  private registry: Registry;
  
  // Counters
  private totalConnections!: Counter;
  private totalDisconnections!: Counter;
  private totalMessagesSent!: Counter;
  private totalRoomsCreated!: Counter;
  
  // Gauges
  private activeConnections!: Gauge;
  private activeRooms!: Gauge;
  private totalMessages!: Gauge;
  
  // Histograms
  private messageLatency!: Histogram;
  private roomJoinLatency!: Histogram;
  private roomLeaveLatency!: Histogram;

  constructor() {
    this.registry = new Registry();
    
    // Initialize metrics
    this.initializeMetrics();
  }

  private initializeMetrics(): void {
    // Counters
    this.totalConnections = new Counter({
      name: 'chat_total_connections',
      help: 'Total number of WebSocket connections',
      labelNames: ['service']
    });

    this.totalDisconnections = new Counter({
      name: 'chat_total_disconnections',
      help: 'Total number of WebSocket disconnections',
      labelNames: ['service']
    });

    this.totalMessagesSent = new Counter({
      name: 'chat_total_messages_sent',
      help: 'Total number of messages sent',
      labelNames: ['message_type', 'service']
    });

    this.totalRoomsCreated = new Counter({
      name: 'chat_total_rooms_created',
      help: 'Total number of chat rooms created',
      labelNames: ['room_type', 'service']
    });

    // Gauges
    this.activeConnections = new Gauge({
      name: 'chat_active_connections',
      help: 'Number of active WebSocket connections',
      labelNames: ['service']
    });

    this.activeRooms = new Gauge({
      name: 'chat_active_rooms',
      help: 'Number of active chat rooms',
      labelNames: ['service']
    });

    this.totalMessages = new Gauge({
      name: 'chat_total_messages',
      help: 'Total number of messages in the system',
      labelNames: ['service']
    });

    // Histograms
    this.messageLatency = new Histogram({
      name: 'chat_message_latency_seconds',
      help: 'Latency of message processing in seconds',
      labelNames: ['service'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5]
    });

    this.roomJoinLatency = new Histogram({
      name: 'chat_room_join_latency_seconds',
      help: 'Latency of room join operations in seconds',
      labelNames: ['service'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5]
    });

    this.roomLeaveLatency = new Histogram({
      name: 'chat_room_leave_latency_seconds',
      help: 'Latency of room leave operations in seconds',
      labelNames: ['service'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5]
    });

    // Register all metrics
    this.registry.registerMetric(this.totalConnections);
    this.registry.registerMetric(this.totalDisconnections);
    this.registry.registerMetric(this.totalMessagesSent);
    this.registry.registerMetric(this.totalRoomsCreated);
    this.registry.registerMetric(this.activeConnections);
    this.registry.registerMetric(this.activeRooms);
    this.registry.registerMetric(this.totalMessages);
    this.registry.registerMetric(this.messageLatency);
    this.registry.registerMetric(this.roomJoinLatency);
    this.registry.registerMetric(this.roomLeaveLatency);

    // Set initial values
    this.activeConnections.set({ service: 'chat-service' }, 0);
    this.activeRooms.set({ service: 'chat-service' }, 0);
    this.totalMessages.set({ service: 'chat-service' }, 0);
  }

  incrementConnection(): void {
    this.totalConnections.inc({ service: 'chat-service' });
    this.activeConnections.inc({ service: 'chat-service' });
  }

  decrementConnection(): void {
    this.totalDisconnections.inc({ service: 'chat-service' });
    this.activeConnections.dec({ service: 'chat-service' });
  }

  recordMessageSent(messageType: string): void {
    this.totalMessagesSent.inc({ message_type: messageType, service: 'chat-service' });
    this.totalMessages.inc({ service: 'chat-service' });
  }

  recordRoomCreated(roomType: string): void {
    this.totalRoomsCreated.inc({ room_type: roomType, service: 'chat-service' });
    this.activeRooms.inc({ service: 'chat-service' });
  }

  recordMessageLatency(latency: number): void {
    this.messageLatency.observe({ service: 'chat-service' }, latency);
  }

  recordRoomJoinLatency(latency: number): void {
    this.roomJoinLatency.observe({ service: 'chat-service' }, latency);
  }

  recordRoomLeaveLatency(latency: number): void {
    this.roomLeaveLatency.observe({ service: 'chat-service' }, latency);
  }

  updateActiveRooms(count: number): void {
    this.activeRooms.set({ service: 'chat-service' }, count);
  }

  updateTotalMessages(count: number): void {
    this.totalMessages.set({ service: 'chat-service' }, count);
  }

  async getMetrics(): Promise<string> {
    return await this.registry.metrics();
  }

  getRegistry(): Registry {
    return this.registry;
  }
}
