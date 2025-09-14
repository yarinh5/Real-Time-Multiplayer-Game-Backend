import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { User, UserCreate, UserUpdate } from '@game/shared';

export class UserModel {
  private pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async create(userData: UserCreate): Promise<User> {
    try {
      const { username, email, password } = userData;
      
      // Hash password
      const saltRounds = 12;
      const passwordHash = await bcrypt.hash(password, saltRounds);
      
      // For demo mode, create user in memory
      if (!this.pool.query) {
        const user: User = {
          id: uuidv4(),
          username,
          email,
          passwordHash,
          isVerified: false,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        return user;
      }
      
      const query = `
        INSERT INTO users (id, username, email, password_hash, is_verified, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
      `;
      
      const values = [
        uuidv4(),
        username,
        email,
        passwordHash,
        false,
        new Date(),
        new Date()
      ];

      const result = await this.pool.query(query, values);
      return this.mapDbUserToUser(result.rows[0]);
    } catch (error) {
      console.error('Database error in create:', error);
      throw new Error('Failed to create user - database connection issue');
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    const query = 'SELECT * FROM users WHERE email = $1';
    const result = await this.pool.query(query, [email]);
    
    if (result.rows.length === 0) return null;
    return this.mapDbUserToUser(result.rows[0]);
  }

  async findByUsername(username: string): Promise<User | null> {
    const query = 'SELECT * FROM users WHERE username = $1';
    const result = await this.pool.query(query, [username]);
    
    if (result.rows.length === 0) return null;
    return this.mapDbUserToUser(result.rows[0]);
  }

  async findById(id: string): Promise<User | null> {
    const query = 'SELECT * FROM users WHERE id = $1';
    const result = await this.pool.query(query, [id]);
    
    if (result.rows.length === 0) return null;
    return this.mapDbUserToUser(result.rows[0]);
  }

  async update(id: string, updates: UserUpdate): Promise<User | null> {
    const fields = Object.keys(updates).filter(key => updates[key as keyof UserUpdate] !== undefined);
    
    if (fields.length === 0) return this.findById(id);
    
    const setClause = fields.map((field, index) => `${field} = $${index + 2}`).join(', ');
    const query = `
      UPDATE users 
      SET ${setClause}, updated_at = $1
      WHERE id = $${fields.length + 2}
      RETURNING *
    `;
    
    const values = [new Date(), ...fields.map(field => updates[field as keyof UserUpdate]), id];
    const result = await this.pool.query(query, values);
    
    if (result.rows.length === 0) return null;
    return this.mapDbUserToUser(result.rows[0]);
  }

  async verifyPassword(user: User, password: string): Promise<boolean> {
    return bcrypt.compare(password, user.passwordHash);
  }

  async updatePassword(id: string, newPassword: string): Promise<boolean> {
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(newPassword, saltRounds);
    
    const query = 'UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3';
    const result = await this.pool.query(query, [passwordHash, new Date(), id]);
    
    return (result?.rowCount ?? 0) > 0;
  }

  private mapDbUserToUser(dbUser: any): User {
    const user: User = {
      id: dbUser.id,
      username: dbUser.username,
      email: dbUser.email,
      passwordHash: dbUser.password_hash,
      isVerified: dbUser.is_verified,
      isActive: dbUser.is_active,
      createdAt: dbUser.created_at,
      updatedAt: dbUser.updated_at
    };
    
    // Only add avatar if it exists
    if (dbUser.avatar) {
      user.avatar = dbUser.avatar;
    }
    
    return user;
  }
}
