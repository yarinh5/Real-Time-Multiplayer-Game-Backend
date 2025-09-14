import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

export interface AppConfig {
  // Server Configuration
  NODE_ENV: string;
  PORT: number;
  HOST: string;
  
  // JWT Configuration
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  JWT_REFRESH_EXPIRES_IN: string;
  
  // Database Configuration
  POSTGRES_URI: string;
  POSTGRES_SSL: boolean;
  
  // Redis Configuration
  REDIS_URI: string;
  REDIS_PASSWORD?: string;
  REDIS_DB: number;
  
  // Kafka Configuration
  KAFKA_BROKERS: string;
  KAFKA_CLIENT_ID: string;
  
  // Security
  BCRYPT_ROUNDS: number;
  RATE_LIMIT_WINDOW_MS: number;
  RATE_LIMIT_MAX_REQUESTS: number;
  SESSION_SECRET: string;
  
  // CORS
  ALLOWED_ORIGINS: string[];
  
  // Logging
  LOG_LEVEL: string;
  LOG_FILE: string;
  
  // Metrics
  ENABLE_METRICS: boolean;
  METRICS_PORT: number;
  
  // Build Info
  BUILD_VERSION: string;
  GIT_SHA: string;
  BUILD_TIME: string;
}

const getEnvVar = (key: string, defaultValue?: string): string => {
  const value = process.env[key];
  if (!value && defaultValue === undefined) {
    throw new Error(`Environment variable ${key} is required`);
  }
  return value || defaultValue || '';
};

const getEnvArray = (key: string, defaultValue: string[] = []): string[] => {
  const value = process.env[key];
  if (!value) return defaultValue;
  return value.split(',').map(item => item.trim());
};

const getEnvNumber = (key: string, defaultValue: number): number => {
  const value = process.env[key];
  if (!value) return defaultValue;
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    throw new Error(`Environment variable ${key} must be a number`);
  }
  return parsed;
};

const getEnvBoolean = (key: string, defaultValue: boolean): boolean => {
  const value = process.env[key];
  if (!value) return defaultValue;
  return value.toLowerCase() === 'true';
};

// Get build information
const getBuildInfo = () => {
  const buildVersion = getEnvVar('BUILD_VERSION', '1.0.0');
  const gitSha = getEnvVar('GIT_SHA', 'unknown');
  const buildTime = getEnvVar('BUILD_TIME', new Date().toISOString());
  
  return { buildVersion, gitSha, buildTime };
};

const buildInfo = getBuildInfo();

export const appConfig: AppConfig = {
  // Server Configuration
  NODE_ENV: getEnvVar('NODE_ENV', 'development'),
  PORT: getEnvNumber('PORT', 3000),
  HOST: getEnvVar('HOST', '0.0.0.0'),
  
  // JWT Configuration
  JWT_SECRET: getEnvVar('JWT_SECRET', 'your-super-secret-jwt-key-change-in-production'),
  JWT_EXPIRES_IN: getEnvVar('JWT_EXPIRES_IN', '24h'),
  JWT_REFRESH_EXPIRES_IN: getEnvVar('JWT_REFRESH_EXPIRES_IN', '7d'),
  
  // Database Configuration
  POSTGRES_URI: getEnvVar('POSTGRES_URI', 'postgresql://game_user:game_password@localhost:5432/multiplayer_game'),
  POSTGRES_SSL: getEnvBoolean('POSTGRES_SSL', false),
  
  // Redis Configuration
  REDIS_URI: getEnvVar('REDIS_URI', 'redis://localhost:6379'),
  REDIS_PASSWORD: getEnvVar('REDIS_PASSWORD'),
  REDIS_DB: getEnvNumber('REDIS_DB', 0),
  
  // Kafka Configuration
  KAFKA_BROKERS: getEnvVar('KAFKA_BROKERS', 'localhost:9092'),
  KAFKA_CLIENT_ID: getEnvVar('KAFKA_CLIENT_ID', 'game-service'),
  
  // Security
  BCRYPT_ROUNDS: getEnvNumber('BCRYPT_ROUNDS', 12),
  RATE_LIMIT_WINDOW_MS: getEnvNumber('RATE_LIMIT_WINDOW_MS', 900000), // 15 minutes
  RATE_LIMIT_MAX_REQUESTS: getEnvNumber('RATE_LIMIT_MAX_REQUESTS', 100),
  SESSION_SECRET: getEnvVar('SESSION_SECRET', 'your-session-secret'),
  
  // CORS
  ALLOWED_ORIGINS: getEnvArray('ALLOWED_ORIGINS', 
    process.env.NODE_ENV === 'production' 
      ? ['https://yourdomain.com'] 
      : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002', 'http://localhost:3003', 'http://localhost:3004']
  ),
  
  // Logging
  LOG_LEVEL: getEnvVar('LOG_LEVEL', 'info'),
  LOG_FILE: getEnvVar('LOG_FILE', 'logs/app.log'),
  
  // Metrics
  ENABLE_METRICS: getEnvBoolean('ENABLE_METRICS', true),
  METRICS_PORT: getEnvNumber('METRICS_PORT', 9091),
  
  // Build Info
  BUILD_VERSION: buildInfo.buildVersion,
  GIT_SHA: buildInfo.gitSha,
  BUILD_TIME: buildInfo.buildTime,
};

// Validate required environment variables
export const validateConfig = (): void => {
  const requiredVars = ['JWT_SECRET', 'POSTGRES_URI', 'REDIS_URI'];
  
  for (const varName of requiredVars) {
    if (!process.env[varName]) {
      throw new Error(`Required environment variable ${varName} is not set`);
    }
  }
  
  // Validate JWT secret strength in production
  if (appConfig.NODE_ENV === 'production' && appConfig.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
};

// Export individual config sections for easier imports
export const serverConfig = {
  NODE_ENV: appConfig.NODE_ENV,
  PORT: appConfig.PORT,
  HOST: appConfig.HOST,
};

export const authConfig = {
  JWT_SECRET: appConfig.JWT_SECRET,
  JWT_EXPIRES_IN: appConfig.JWT_EXPIRES_IN,
  JWT_REFRESH_EXPIRES_IN: appConfig.JWT_REFRESH_EXPIRES_IN,
  BCRYPT_ROUNDS: appConfig.BCRYPT_ROUNDS,
};

export const databaseConfig = {
  POSTGRES_URI: appConfig.POSTGRES_URI,
  POSTGRES_SSL: appConfig.POSTGRES_SSL,
};

export const redisConfig = {
  REDIS_URI: appConfig.REDIS_URI,
  REDIS_PASSWORD: appConfig.REDIS_PASSWORD,
  REDIS_DB: appConfig.REDIS_DB,
};

export const kafkaConfig = {
  KAFKA_BROKERS: appConfig.KAFKA_BROKERS,
  KAFKA_CLIENT_ID: appConfig.KAFKA_CLIENT_ID,
};

export const securityConfig = {
  RATE_LIMIT_WINDOW_MS: appConfig.RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX_REQUESTS: appConfig.RATE_LIMIT_MAX_REQUESTS,
  SESSION_SECRET: appConfig.SESSION_SECRET,
  ALLOWED_ORIGINS: appConfig.ALLOWED_ORIGINS,
};

export const buildConfig = {
  BUILD_VERSION: appConfig.BUILD_VERSION,
  GIT_SHA: appConfig.GIT_SHA,
  BUILD_TIME: appConfig.BUILD_TIME,
};

export default appConfig;
