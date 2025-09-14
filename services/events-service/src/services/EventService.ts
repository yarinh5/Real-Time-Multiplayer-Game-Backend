import { Producer, Consumer } from 'kafkajs';
import { IdempotencyService } from './IdempotencyService';

export interface GameEvent {
  eventId: string;
  userId: string;
  matchId: string;
  type: string;
  data: any;
  timestamp: number;
}

export interface LeaderboardEvent {
  eventId: string;
  matchId: string;
  userId: string;
  score: number;
  rank: number;
  timestamp: number;
}

export interface AuditEvent {
  eventId: string;
  userId: string;
  action: string;
  resource: string;
  data: any;
  timestamp: number;
}

export class EventService {
  private producer: Producer;
  private consumer: Consumer;
  private idempotencyService: IdempotencyService;

  constructor(producer: Producer, consumer: Consumer, idempotencyService: IdempotencyService) {
    this.producer = producer;
    this.consumer = consumer;
    this.idempotencyService = idempotencyService;
  }

  async publishGameEvent(event: GameEvent): Promise<void> {
    try {
      // Check idempotency
      const isProcessed = await this.idempotencyService.isEventProcessed(event.eventId);
      if (isProcessed) {
        console.log(`Event ${event.eventId} already processed, skipping`);
        return;
      }

      // Publish to Kafka
      await this.producer.send({
        topic: 'game.events',
        messages: [{
          key: event.matchId, // Partition by matchId for ordering
          value: JSON.stringify(event),
          headers: {
            eventType: event.type,
            userId: event.userId,
            timestamp: event.timestamp.toString()
          }
        }]
      });

      // Mark as processed
      await this.idempotencyService.markEventProcessed(event.eventId, 'game.events');

      console.log(`Game event ${event.eventId} published successfully`);
    } catch (error) {
      console.error('Error publishing game event:', error);
      throw error;
    }
  }

  async publishLeaderboardUpdate(event: LeaderboardEvent): Promise<void> {
    try {
      // Check idempotency
      const isProcessed = await this.idempotencyService.isEventProcessed(event.eventId);
      if (isProcessed) {
        console.log(`Event ${event.eventId} already processed, skipping`);
        return;
      }

      // Publish to Kafka
      await this.producer.send({
        topic: 'leaderboard.updates',
        messages: [{
          key: event.matchId, // Partition by matchId for ordering
          value: JSON.stringify(event),
          headers: {
            eventType: 'leaderboard_update',
            matchId: event.matchId,
            timestamp: event.timestamp.toString()
          }
        }]
      });

      // Mark as processed
      await this.idempotencyService.markEventProcessed(event.eventId, 'leaderboard.updates');

      console.log(`Leaderboard update ${event.eventId} published successfully`);
    } catch (error) {
      console.error('Error publishing leaderboard update:', error);
      throw error;
    }
  }

  async publishAuditEvent(event: AuditEvent): Promise<void> {
    try {
      // Check idempotency
      const isProcessed = await this.idempotencyService.isEventProcessed(event.eventId);
      if (isProcessed) {
        console.log(`Event ${event.eventId} already processed, skipping`);
        return;
      }

      // Publish to Kafka
      await this.producer.send({
        topic: 'audit.logs',
        messages: [{
          key: event.userId, // Partition by userId
          value: JSON.stringify(event),
          headers: {
            eventType: 'audit',
            userId: event.userId,
            timestamp: event.timestamp.toString()
          }
        }]
      });

      // Mark as processed
      await this.idempotencyService.markEventProcessed(event.eventId, 'audit.logs');

      console.log(`Audit event ${event.eventId} published successfully`);
    } catch (error) {
      console.error('Error publishing audit event:', error);
      throw error;
    }
  }

  async processEvent(topic: string, event: any): Promise<void> {
    try {
      // Check idempotency
      const isProcessed = await this.idempotencyService.isEventProcessed(event.eventId);
      if (isProcessed) {
        console.log(`Event ${event.eventId} already processed, skipping`);
        return;
      }

      switch (topic) {
        case 'game.events':
          await this.processGameEvent(event);
          break;
        case 'leaderboard.updates':
          await this.processLeaderboardEvent(event);
          break;
        case 'audit.logs':
          await this.processAuditEvent(event);
          break;
        default:
          console.warn(`Unknown topic: ${topic}`);
      }

      // Mark as processed
      await this.idempotencyService.markEventProcessed(event.eventId, topic);
    } catch (error) {
      console.error(`Error processing event from topic ${topic}:`, error);
      
      // Send to dead letter queue
      await this.sendToDeadLetterQueue(topic, event, error);
    }
  }

  private async processGameEvent(event: GameEvent): Promise<void> {
    console.log(`Processing game event: ${event.eventId} - ${event.type}`);
    
    // Here you would implement the actual game event processing logic
    // For example: update game state, notify players, etc.
    
    // Simulate processing time
    await new Promise(resolve => setTimeout(resolve, 10));
    
    console.log(`Game event ${event.eventId} processed successfully`);
  }

  private async processLeaderboardEvent(event: LeaderboardEvent): Promise<void> {
    console.log(`Processing leaderboard event: ${event.eventId} - User ${event.userId} score ${event.score}`);
    
    // Here you would implement the actual leaderboard processing logic
    // For example: update Redis leaderboard, notify players, etc.
    
    // Simulate processing time
    await new Promise(resolve => setTimeout(resolve, 5));
    
    console.log(`Leaderboard event ${event.eventId} processed successfully`);
  }

  private async processAuditEvent(event: AuditEvent): Promise<void> {
    console.log(`Processing audit event: ${event.eventId} - ${event.action} on ${event.resource}`);
    
    // Here you would implement the actual audit processing logic
    // For example: log to database, send to monitoring system, etc.
    
    // Simulate processing time
    await new Promise(resolve => setTimeout(resolve, 2));
    
    console.log(`Audit event ${event.eventId} processed successfully`);
  }

  private async sendToDeadLetterQueue(originalTopic: string, event: any, error: any): Promise<void> {
    try {
      const dlqEvent = {
        ...event,
        originalTopic,
        error: error.message || 'Unknown error',
        dlqTimestamp: Date.now()
      };

      await this.producer.send({
        topic: 'dead.letter.queue',
        messages: [{
          key: event.eventId,
          value: JSON.stringify(dlqEvent),
          headers: {
            originalTopic,
            errorType: error.constructor.name,
            timestamp: Date.now().toString()
          }
        }]
      });

      console.log(`Event ${event.eventId} sent to dead letter queue`);
    } catch (dlqError) {
      console.error('Error sending to dead letter queue:', dlqError);
    }
  }

  async getEventStatus(eventId: string): Promise<{
    eventId: string;
    processed: boolean;
    topic?: string;
    processedAt?: number;
  }> {
    try {
      const status = await this.idempotencyService.getEventStatus(eventId);
      return {
        eventId,
        processed: status.processed,
        topic: status.topic,
        processedAt: status.processedAt
      };
    } catch (error) {
      console.error('Error getting event status:', error);
      return {
        eventId,
        processed: false
      };
    }
  }

  // Health check methods
  async isHealthy(): Promise<boolean> {
    try {
      // Check if producer is connected
      const producerConnected = this.producer.logger().isConnected();
      
      // Check if consumer is connected
      const consumerConnected = this.consumer.logger().isConnected();
      
      return producerConnected && consumerConnected;
    } catch (error) {
      console.error('Health check error:', error);
      return false;
    }
  }

  async getMetrics(): Promise<{
    producerConnected: boolean;
    consumerConnected: boolean;
    processedEvents: number;
    failedEvents: number;
  }> {
    try {
      const producerConnected = this.producer.logger().isConnected();
      const consumerConnected = this.consumer.logger().isConnected();
      
      // In a real implementation, you would track these metrics
      const processedEvents = 0;
      const failedEvents = 0;
      
      return {
        producerConnected,
        consumerConnected,
        processedEvents,
        failedEvents
      };
    } catch (error) {
      console.error('Error getting metrics:', error);
      return {
        producerConnected: false,
        consumerConnected: false,
        processedEvents: 0,
        failedEvents: 0
      };
    }
  }
}
