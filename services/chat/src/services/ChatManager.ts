import { createClient } from 'redis';
import { Producer } from 'kafkajs';
import { Socket } from 'socket.io';
import { ChatMessage, ChatMessageType } from '@game/shared';

export interface ChatRoom {
  id: string;
  name: string;
  type: 'game' | 'global' | 'private';
  maxUsers: number;
  currentUsers: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatUser {
  id: string;
  username: string;
  avatar?: string;
  joinedAt: Date;
  lastSeen: Date;
  socketId?: string;
}

export interface JoinRoomResult {
  success: boolean;
  room?: ChatRoom;
  error?: string;
}

export interface SendMessageResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export class ChatManager {
  private redisClient: any; // Using any to avoid type conflicts
  private producer: Producer;
  private activeRooms: Map<string, ChatRoom> = new Map();
  private roomUsers: Map<string, Map<string, ChatUser>> = new Map();
  private socketToRoom: Map<string, string> = new Map();
  private socketToUser: Map<string, string> = new Map();
  private totalMessages: number = 0;

  constructor(redisClient: any, producer: Producer) {
    this.redisClient = redisClient;
    this.producer = producer;
    this.initializeRooms();
  }

  private async initializeRooms(): Promise<void> {
    try {
      // Create default global chat room
      const globalRoom: ChatRoom = {
        id: 'global',
        name: 'Global Chat',
        type: 'global',
        maxUsers: 1000,
        currentUsers: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };

      this.activeRooms.set('global', globalRoom);
      this.roomUsers.set('global', new Map());

      // Store in Redis
      await this.redisClient.hSet(`chat:room:global`, {
        id: globalRoom.id,
        name: globalRoom.name,
        type: globalRoom.type,
        maxUsers: globalRoom.maxUsers.toString(),
        currentUsers: globalRoom.currentUsers.toString(),
        createdAt: globalRoom.createdAt.toISOString(),
        updatedAt: globalRoom.updatedAt.toISOString()
      });

      console.log('✅ Default chat rooms initialized');
    } catch (error) {
      console.error('Failed to initialize chat rooms:', error);
    }
  }

  async createRoom(roomData: Omit<ChatRoom, 'id' | 'currentUsers' | 'createdAt' | 'updatedAt'>): Promise<ChatRoom> {
    const room: ChatRoom = {
      ...roomData,
      id: this.generateRoomId(),
      currentUsers: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    // Store in memory
    this.activeRooms.set(room.id, room);
    this.roomUsers.set(room.id, new Map());

    // Store in Redis
    await this.redisClient.hSet(`chat:room:${room.id}`, {
      id: room.id,
      name: room.name,
      type: room.type,
      maxUsers: room.maxUsers.toString(),
      currentUsers: room.currentUsers.toString(),
      createdAt: room.createdAt.toISOString(),
      updatedAt: room.updatedAt.toISOString()
    });

    // Publish to Kafka
    await this.producer.send({
      topic: 'chat-events',
      messages: [{
        key: room.id,
        value: JSON.stringify({
          type: 'ROOM_CREATED',
          roomId: room.id,
          roomData: room,
          timestamp: new Date()
        })
      }]
    });

    return room;
  }

  async joinRoom(roomId: string, userId: string, username: string, socket: Socket): Promise<JoinRoomResult> {
    const room = this.activeRooms.get(roomId);
    if (!room) {
      return { success: false, error: 'Room not found' };
    }

    if (room.currentUsers >= room.maxUsers) {
      return { success: false, error: 'Room is full' };
    }

    const users = this.roomUsers.get(roomId) || new Map();
    if (users.has(userId)) {
      return { success: false, error: 'User already in room' };
    }

    const user: ChatUser = {
      id: userId,
      username,
      joinedAt: new Date(),
      lastSeen: new Date(),
      socketId: socket.id
    };

    // Add user to room
    users.set(userId, user);
    room.currentUsers++;
    
    // Update Redis
    await this.redisClient.hSet(`chat:room:${roomId}`, {
      currentUsers: room.currentUsers.toString()
    });

    // Track socket mappings
    this.socketToRoom.set(socket.id, roomId);
    this.socketToUser.set(socket.id, userId);

    // Publish to Kafka
    await this.producer.send({
      topic: 'chat-events',
      messages: [{
        key: roomId,
        value: JSON.stringify({
          type: 'USER_JOINED_CHAT',
          roomId,
          userId,
          username,
          timestamp: new Date()
        })
      }]
    });

    return {
      success: true,
      room
    };
  }

  async leaveRoom(roomId: string, userId: string): Promise<{ success: boolean }> {
    const room = this.activeRooms.get(roomId);
    if (!room) {
      return { success: false };
    }

    const users = this.roomUsers.get(roomId);
    if (!users || !users.has(userId)) {
      return { success: false };
    }

    const user = users.get(userId)!;
    
    // Remove user from room
    users.delete(userId);
    room.currentUsers--;

    // Clean up socket mappings
    if (user.socketId) {
      this.socketToRoom.delete(user.socketId);
      this.socketToUser.delete(user.socketId);
    }

    // Update Redis
    await this.redisClient.hSet(`chat:room:${roomId}`, {
      currentUsers: room.currentUsers.toString()
    });

    // Publish to Kafka
    await this.producer.send({
      topic: 'chat-events',
      messages: [{
        key: roomId,
        value: JSON.stringify({
          type: 'USER_LEFT_CHAT',
          roomId,
          userId,
          timestamp: new Date()
        })
      }]
    });

    return { success: true };
  }

  async sendMessage(messageData: { roomId: string; userId: string; username: string; message: string; type: ChatMessageType }): Promise<SendMessageResult> {
    try {
      const { roomId, userId, username, message, type } = messageData;
      
      // Validate room exists
      const room = this.activeRooms.get(roomId);
      if (!room) {
        return { success: false, error: 'Room not found' };
      }

      // Validate user is in room
      const users = this.roomUsers.get(roomId);
      if (!users || !users.has(userId)) {
        return { success: false, error: 'User not in room' };
      }

      // Validate message
      if (!message.trim()) {
        return { success: false, error: 'Message cannot be empty' };
      }

      if (message.length > 1000) {
        return { success: false, error: 'Message too long (max 1000 characters)' };
      }

      // Create message object
      const chatMessage: ChatMessage = {
        id: this.generateMessageId(),
        sessionId: roomId, // Using roomId as sessionId
        userId,
        username,
        message: message.trim(),
        type,
        timestamp: new Date()
      };

      // Store message in Redis with TTL (7 days)
      await this.redisClient.setEx(
        `chat:message:${chatMessage.id}`,
        7 * 24 * 60 * 60, // 7 days
        JSON.stringify(chatMessage)
      );

      // Store message in room history (last 100 messages)
      await this.redisClient.lPush(`chat:room:${roomId}:messages`, chatMessage.id);
      await this.redisClient.lTrim(`chat:room:${roomId}:messages`, 0, 99);

      // Update total messages count
      this.totalMessages++;

      // Publish to Kafka
      await this.producer.send({
        topic: 'chat-events',
        messages: [{
          key: roomId,
          value: JSON.stringify({
            type: 'NEW_MESSAGE',
            roomId,
            userId,
            username,
            message: message.trim(),
            messageType: type,
            timestamp: new Date()
          })
        }]
      });

      return {
        success: true,
        messageId: chatMessage.id
      };
    } catch (error) {
      console.error('Error sending message:', error);
      return { success: false, error: 'Failed to send message' };
    }
  }

  async getRoomHistory(roomId: string, limit: number = 50): Promise<ChatMessage[]> {
    try {
      const room = this.activeRooms.get(roomId);
      if (!room) {
        return [];
      }

      // Get message IDs from room history
      const messageIds = await this.redisClient.lRange(`chat:room:${roomId}:messages`, 0, limit - 1);
      
      if (messageIds.length === 0) {
        return [];
      }

      // Get actual messages
      const messages: ChatMessage[] = [];
      for (const messageId of messageIds) {
        const messageData = await this.redisClient.get(`chat:message:${messageId}`);
        if (messageData) {
          const message = JSON.parse(messageData);
          messages.push(message);
        }
      }

      // Sort by timestamp (newest first)
      return messages.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    } catch (error) {
      console.error('Error getting room history:', error);
      return [];
    }
  }

  async getRoomUsers(roomId: string): Promise<ChatUser[]> {
    try {
      const users = this.roomUsers.get(roomId);
      if (!users) {
        return [];
      }

      return Array.from(users.values());
    } catch (error) {
      console.error('Error getting room users:', error);
      return [];
    }
  }

  async getActiveRooms(): Promise<ChatRoom[]> {
    return Array.from(this.activeRooms.values());
  }

  handleSocketDisconnect(socketId: string): void {
    const roomId = this.socketToRoom.get(socketId);
    const userId = this.socketToUser.get(socketId);
    
    if (roomId && userId) {
      this.leaveRoom(roomId, userId);
    }
  }

  getTotalMessages(): number {
    return this.totalMessages;
  }

  private generateRoomId(): string {
    return `room_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private generateMessageId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
