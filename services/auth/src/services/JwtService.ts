import jwt from 'jsonwebtoken';
import { User } from '@game/shared';

export interface TokenPayload {
  userId: string;
  username: string;
  email: string;
  iat?: number;
  exp?: number;
}

export class JwtService {
  private secret: jwt.Secret;
  private expiresIn: string;

  constructor() {
    this.secret = process.env['JWT_SECRET'] || 'your-super-secret-jwt-key';
    this.expiresIn = process.env['JWT_EXPIRES_IN'] || '24h';
  }

  generateToken(user: User): string {
    const payload: TokenPayload = {
      userId: user.id,
      username: user.username,
      email: user.email
    };

    return jwt.sign(payload, this.secret as any, { expiresIn: this.expiresIn as any });
  }

  generateRefreshToken(user: User): string {
    const payload: TokenPayload = {
      userId: user.id,
      username: user.username,
      email: user.email
    };

    return jwt.sign(payload, this.secret as any, { expiresIn: '7d' as any });
  }

  verifyToken(token: string): TokenPayload | null {
    try {
      const decoded = jwt.verify(token, this.secret as any) as TokenPayload;
      return decoded;
    } catch (error) {
      return null;
    }
  }

  decodeToken(token: string): TokenPayload | null {
    try {
      const decoded = jwt.decode(token) as TokenPayload;
      return decoded;
    } catch (error) {
      return null;
    }
  }

  isTokenExpired(token: string): boolean {
    const decoded = this.decodeToken(token);
    if (!decoded || !decoded.exp) return true;
    
    const currentTime = Math.floor(Date.now() / 1000);
    return decoded.exp < currentTime;
  }

  getTokenExpiration(token: string): Date | null {
    const decoded = this.decodeToken(token);
    if (!decoded || !decoded.exp) return null;
    
    return new Date(decoded.exp * 1000);
  }
}
