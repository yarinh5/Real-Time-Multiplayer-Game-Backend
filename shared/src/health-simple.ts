export interface HealthCheck {
  status: 'healthy' | 'unhealthy';
  service: string;
  uptime: number;
  timestamp: string;
  buildVersion: string;
  gitSha: string;
}

export interface ReadinessCheck {
  status: 'ready' | 'not_ready';
  service: string;
  timestamp: string;
  dependencies: {
    database?: { status: 'ready' | 'not_ready'; error?: string };
    redis?: { status: 'ready' | 'not_ready'; error?: string };
    kafka?: { status: 'ready' | 'not_ready'; error?: string };
  };
}

export class HealthChecker {
  private startTime: number;

  constructor() {
    this.startTime = Date.now();
  }

  getHealthCheck(serviceName: string): HealthCheck {
    return {
      status: 'healthy',
      service: serviceName,
      uptime: (Date.now() - this.startTime) / 1000,
      timestamp: new Date().toISOString(),
      buildVersion: process.env['BUILD_VERSION'] || 'dev',
      gitSha: process.env['GIT_SHA'] || 'local'
    };
  }

  async getReadinessCheck(serviceName: string): Promise<ReadinessCheck> {
    const dependencies: ReadinessCheck['dependencies'] = {};

    // Simple readiness check - just return ready for now
    return {
      status: 'ready',
      service: serviceName,
      timestamp: new Date().toISOString(),
      dependencies
    };
  }
}

export const healthChecker = new HealthChecker();

