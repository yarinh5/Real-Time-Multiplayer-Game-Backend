import { Router, Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { UserModel } from '../models/User';
import { JwtService } from '../services/JwtService';
import { Pool } from 'pg';

export class AuthRoutes {
  private router: Router;
  private userModel: UserModel;
  private jwtService: JwtService;

  constructor(pool: Pool) {
    this.router = Router();
    this.userModel = new UserModel(pool);
    this.jwtService = new JwtService();
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Register
    this.router.post('/register', this.validateRegister(), this.register);
    
    // Login
    this.router.post('/login', this.validateLogin(), this.login);
    
    // Refresh token
    this.router.post('/refresh', this.refreshToken);
    
    // Logout
    this.router.post('/logout', this.logout);
    
    // Get current user
    this.router.get('/me', this.authenticateToken, this.getCurrentUser);
    
    // Update profile
    this.router.put('/profile', this.authenticateToken, this.updateProfile);
    
    // Change password
    this.router.put('/password', this.authenticateToken, this.changePassword);
    
    // Forgot password
    this.router.post('/forgot-password', this.forgotPassword);
    
    // Reset password
    this.router.post('/reset-password', this.resetPassword);
  }

  private validateRegister() {
    return [
      body('username')
        .isLength({ min: 3, max: 30 })
        .withMessage('Username must be between 3 and 30 characters')
        .matches(/^[a-zA-Z0-9_]+$/)
        .withMessage('Username can only contain letters, numbers, and underscores'),
      body('email')
        .isEmail()
        .withMessage('Must be a valid email address')
        .normalizeEmail(),
      body('password')
        .isLength({ min: 8 })
        .withMessage('Password must be at least 8 characters long')
        .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
        .withMessage('Password must contain at least one lowercase letter, one uppercase letter, and one number')
    ];
  }

  private validateLogin() {
    return [
      body('email').isEmail().withMessage('Must be a valid email address').normalizeEmail(),
      body('password').notEmpty().withMessage('Password is required')
    ];
  }

  private register = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ 
          error: 'Validation failed', 
          details: errors.array() 
        });
        return;
      }

      const { username, email, password } = req.body;

      // Check if user already exists
      const existingUserByEmail = await this.userModel.findByEmail(email);
      if (existingUserByEmail) {
        res.status(409).json({ 
          error: 'User with this email already exists' 
        });
        return;
      }

      const existingUserByUsername = await this.userModel.findByUsername(username);
      if (existingUserByUsername) {
        res.status(409).json({ 
          error: 'Username is already taken' 
        });
        return;
      }

      // Create new user
      const user = await this.userModel.create({ username, email, password });

      // Generate tokens
      const accessToken = this.jwtService.generateToken(user);
      const refreshToken = this.jwtService.generateRefreshToken(user);

      // Remove password hash from response
      const { passwordHash, ...userResponse } = user;

      res.status(201).json({
        message: 'User registered successfully',
        user: userResponse,
        accessToken,
        refreshToken
      });

    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({ 
        error: 'Internal server error' 
      });
    }
  };

  private login = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ 
          error: 'Validation failed', 
          details: errors.array() 
        });
        return;
      }

      const { email, password } = req.body;

      // Find user by email
      const user = await this.userModel.findByEmail(email);
      if (!user) {
        res.status(401).json({ 
          error: 'Invalid credentials' 
        });
        return;
      }

      // Check if user is active
      if (!user.isActive) {
        res.status(401).json({ 
          error: 'Account is deactivated' 
        });
        return;
      }

      // Verify password
      const isValidPassword = await this.userModel.verifyPassword(user, password);
      if (!isValidPassword) {
        res.status(401).json({ 
          error: 'Invalid credentials' 
        });
        return;
      }

      // Generate tokens
      const accessToken = this.jwtService.generateToken(user);
      const refreshToken = this.jwtService.generateRefreshToken(user);

      // Remove password hash from response
      const { passwordHash, ...userResponse } = user;

      res.json({
        message: 'Login successful',
        user: userResponse,
        accessToken,
        refreshToken
      });

    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ 
        error: 'Internal server error' 
      });
    }
  };

  private refreshToken = async (req: Request, res: Response): Promise<void> => {
    try {
      const { refreshToken } = req.body;

      if (!refreshToken) {
        res.status(400).json({ 
          error: 'Refresh token is required' 
        });
        return;
      }

      // Verify refresh token
      const payload = this.jwtService.verifyToken(refreshToken);
      if (!payload) {
        res.status(401).json({ 
          error: 'Invalid refresh token' 
        });
        return;
      }

      // Get user
      const user = await this.userModel.findById(payload.userId);
      if (!user || !user.isActive) {
        res.status(401).json({ 
          error: 'User not found or inactive' 
        });
        return;
      }

      // Generate new tokens
      const newAccessToken = this.jwtService.generateToken(user);
      const newRefreshToken = this.jwtService.generateRefreshToken(user);

      res.json({
        accessToken: newAccessToken,
        refreshToken: newRefreshToken
      });

    } catch (error) {
      console.error('Token refresh error:', error);
      res.status(500).json({ 
        error: 'Internal server error' 
      });
    }
  };

  private logout = async (_req: Request, res: Response): Promise<void> => {
    // In a real app, you might want to blacklist the token
    res.json({ message: 'Logged out successfully' });
  };

  private getCurrentUser = async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ 
          error: 'Unauthorized' 
        });
        return;
      }

      const user = await this.userModel.findById(userId);
      if (!user) {
        res.status(404).json({ 
          error: 'User not found' 
        });
        return;
      }

      // Remove password hash from response
      const { passwordHash, ...userResponse } = user;

      res.json({ user: userResponse });

    } catch (error) {
      console.error('Get current user error:', error);
      res.status(500).json({ 
        error: 'Internal server error' 
      });
    }
  };

  private updateProfile = async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ 
          error: 'Unauthorized' 
        });
        return;
      }

      const { username, email, avatar } = req.body;
      const updates: any = {};

      if (username !== undefined) updates.username = username;
      if (email !== undefined) updates.email = email;
      if (avatar !== undefined) updates.avatar = avatar;

      const updatedUser = await this.userModel.update(userId, updates);
      if (!updatedUser) {
        res.status(404).json({ 
          error: 'User not found' 
        });
        return;
      }

      // Remove password hash from response
      const { passwordHash, ...userResponse } = updatedUser;

      res.json({
        message: 'Profile updated successfully',
        user: userResponse
      });

    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({ 
        error: 'Internal server error' 
      });
    }
  };

  private changePassword = async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ 
          error: 'Unauthorized' 
        });
        return;
      }

      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        res.status(400).json({ 
          error: 'Current password and new password are required' 
        });
        return;
      }

      // Get user
      const user = await this.userModel.findById(userId);
      if (!user) {
        res.status(404).json({ 
          error: 'User not found' 
        });
        return;
      }

      // Verify current password
      const isValidPassword = await this.userModel.verifyPassword(user, currentPassword);
      if (!isValidPassword) {
        res.status(401).json({ 
          error: 'Current password is incorrect' 
        });
        return;
      }

      // Update password
      const success = await this.userModel.updatePassword(userId, newPassword);
      if (!success) {
        res.status(500).json({ 
          error: 'Failed to update password' 
        });
        return;
      }

      res.json({ message: 'Password changed successfully' });

    } catch (error) {
      console.error('Change password error:', error);
      res.status(500).json({ 
        error: 'Internal server error' 
      });
    }
  };

  private forgotPassword = async (_req: Request, res: Response): Promise<void> => {
    // This would typically send an email with a reset link
    res.json({ message: 'If an account with that email exists, a password reset link has been sent' });
  };

  private resetPassword = async (_req: Request, res: Response): Promise<void> => {
    // This would typically verify a reset token and update the password
    res.json({ message: 'Password reset functionality not implemented yet' });
  };

  private authenticateToken = (req: Request, res: Response, next: Function): void => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      res.status(401).json({ 
        error: 'Access token required' 
      });
      return;
    }

    const payload = this.jwtService.verifyToken(token);
    if (!payload) {
      res.status(403).json({ 
        error: 'Invalid or expired token' 
      });
      return;
    }

    (req as any).user = payload;
    next();
  };

  public getRouter(): Router {
    return this.router;
  }
}
