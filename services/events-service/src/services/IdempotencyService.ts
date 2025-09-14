import { createClient, RedisClientType } from 'redis';

export interface EventStatus {
  processed: boolean;
  topic?: string;
  processedAt?: number;
  ttl?: number;
}

export class IdempotencyService {
  private client: RedisClientType;
  private defaultTtl: number = 3600; // 1 hour

  constructor(client: RedisClientType) {
    this.client = client;
  }

  async isEventProcessed(eventId: string): Promise<boolean> {
    try {
      const key = `processed:${eventId}`;
      const exists = await this.client.exists(key);
      return exists === 1;
    } catch (error) {
      console.error('Error checking event idempotency:', error);
      return false;
    }
  }

  async markEventProcessed(eventId: string, topic: string, ttl: number = this.defaultTtl): Promise<void> {
    try {
      const key = `processed:${eventId}`;
      const value = JSON.stringify({
        topic,
        processedAt: Date.now(),
        ttl
      });

      await this.client.setEx(key, ttl, value);
      console.log(`Event ${eventId} marked as processed in topic ${topic}`);
    } catch (error) {
      console.error('Error marking event as processed:', error);
      throw error;
    }
  }

  async getEventStatus(eventId: string): Promise<EventStatus> {
    try {
      const key = `processed:${eventId}`;
      const value = await this.client.get(key);
      
      if (!value) {
        return { processed: false };
      }

      const data = JSON.parse(value);
      return {
        processed: true,
        topic: data.topic,
        processedAt: data.processedAt,
        ttl: data.ttl
      };
    } catch (error) {
      console.error('Error getting event status:', error);
      return { processed: false };
    }
  }

  async extendEventTtl(eventId: string, additionalTtl: number): Promise<void> {
    try {
      const key = `processed:${eventId}`;
      const currentTtl = await this.client.ttl(key);
      
      if (currentTtl > 0) {
        const newTtl = currentTtl + additionalTtl;
        await this.client.expire(key, newTtl);
        console.log(`Extended TTL for event ${eventId} to ${newTtl} seconds`);
      }
    } catch (error) {
      console.error('Error extending event TTL:', error);
    }
  }

  async deleteEvent(eventId: string): Promise<void> {
    try {
      const key = `processed:${eventId}`;
      await this.client.del(key);
      console.log(`Deleted event ${eventId} from idempotency store`);
    } catch (error) {
      console.error('Error deleting event:', error);
    }
  }

  async getProcessedEventsCount(): Promise<number> {
    try {
      const pattern = 'processed:*';
      const keys = await this.client.keys(pattern);
      return keys.length;
    } catch (error) {
      console.error('Error getting processed events count:', error);
      return 0;
    }
  }

  async cleanupExpiredEvents(): Promise<number> {
    try {
      const pattern = 'processed:*';
      const keys = await this.client.keys(pattern);
      let cleanedCount = 0;

      for (const key of keys) {
        const ttl = await this.client.ttl(key);
        if (ttl === -2) { // Key doesn't exist (expired)
          cleanedCount++;
        } else if (ttl === -1) { // Key exists but has no expiration
          // Set a default expiration to prevent memory leaks
          await this.client.expire(key, this.defaultTtl);
        }
      }

      console.log(`Cleaned up ${cleanedCount} expired events`);
      return cleanedCount;
    } catch (error) {
      console.error('Error cleaning up expired events:', error);
      return 0;
    }
  }

  async getEventMetrics(): Promise<{
    totalProcessed: number;
    eventsByTopic: Record<string, number>;
    averageTtl: number;
  }> {
    try {
      const pattern = 'processed:*';
      const keys = await this.client.keys(pattern);
      const eventsByTopic: Record<string, number> = {};
      let totalTtl = 0;
      let validEvents = 0;

      for (const key of keys) {
        const value = await this.client.get(key);
        if (value) {
          try {
            const data = JSON.parse(value);
            const topic = data.topic || 'unknown';
            eventsByTopic[topic] = (eventsByTopic[topic] || 0) + 1;
            
            const ttl = await this.client.ttl(key);
            if (ttl > 0) {
              totalTtl += ttl;
              validEvents++;
            }
          } catch (parseError) {
            console.warn('Error parsing event data:', parseError);
          }
        }
      }

      return {
        totalProcessed: keys.length,
        eventsByTopic,
        averageTtl: validEvents > 0 ? totalTtl / validEvents : 0
      };
    } catch (error) {
      console.error('Error getting event metrics:', error);
      return {
        totalProcessed: 0,
        eventsByTopic: {},
        averageTtl: 0
      };
    }
  }

  // Batch operations for better performance
  async markEventsProcessed(events: Array<{ eventId: string; topic: string; ttl?: number }>): Promise<void> {
    try {
      const pipeline = this.client.multi();
      
      for (const event of events) {
        const key = `processed:${event.eventId}`;
        const value = JSON.stringify({
          topic: event.topic,
          processedAt: Date.now(),
          ttl: event.ttl || this.defaultTtl
        });
        
        pipeline.setEx(key, event.ttl || this.defaultTtl, value);
      }
      
      await pipeline.exec();
      console.log(`Marked ${events.length} events as processed`);
    } catch (error) {
      console.error('Error marking events as processed:', error);
      throw error;
    }
  }

  async checkEventsProcessed(eventIds: string[]): Promise<Record<string, boolean>> {
    try {
      const pipeline = this.client.multi();
      
      for (const eventId of eventIds) {
        pipeline.exists(`processed:${eventId}`);
      }
      
      const results = await pipeline.exec();
      const status: Record<string, boolean> = {};
      
      if (results) {
        for (let i = 0; i < eventIds.length; i++) {
          const result = results[i];
          if (result && !(result instanceof Error)) {
            status[eventIds[i]] = result[1] === 1;
          } else {
            status[eventIds[i]] = false;
          }
        }
      }
      
      return status;
    } catch (error) {
      console.error('Error checking events processed:', error);
      return eventIds.reduce((acc, eventId) => ({ ...acc, [eventId]: false }), {});
    }
  }
}
