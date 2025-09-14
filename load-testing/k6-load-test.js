import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

// Custom metrics
const errorRate = new Rate('errors');
const successRate = new Rate('success');

// Test configuration
export const options = {
  stages: [
    // Ramp up to 1000 users over 2 minutes
    { duration: '2m', target: 1000 },
    // Stay at 1000 users for 3 minutes
    { duration: '3m', target: 1000 },
    // Ramp up to 5000 users over 3 minutes
    { duration: '3m', target: 5000 },
    // Stay at 5000 users for 5 minutes
    { duration: '5m', target: 5000 },
    // Ramp up to 10000 users over 3 minutes
    { duration: '3m', target: 10000 },
    // Stay at 10000 users for 5 minutes
    { duration: '5m', target: 10000 },
    // Ramp down to 0 users over 2 minutes
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'], // 95% of requests must complete below 500ms
    http_req_failed: ['rate<0.1'],    // Error rate must be below 10%
    errors: ['rate<0.1'],              // Custom error rate must be below 10%
    success: ['rate>0.9'],             // Success rate must be above 90%
  },
};

// Test data
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const AUTH_URL = __ENV.AUTH_URL || 'http://localhost:3001';
const GAME_URL = __ENV.GAME_URL || 'http://localhost:3002';

// Simulate user behavior
export default function() {
  const userId = `user_${__VU}_${Date.now()}`;
  const username = `Player_${__VU}`;
  
  // 1. Health Check
  const healthCheck = http.get(`${BASE_URL}/health`);
  check(healthCheck, {
    'health check status is 200': (r) => r.status === 200,
    'health check response time < 200ms': (r) => r.timings.duration < 200,
  });
  
  if (healthCheck.status !== 200) {
    errorRate.add(1);
    return;
  }
  
  // 2. Register/Login User
  const authResponse = http.post(`${AUTH_URL}/auth/register`, JSON.stringify({
    username,
    email: `${username}@test.com`,
    password: 'testpassword123'
  }), {
    headers: { 'Content-Type': 'application/json' },
  });
  
  check(authResponse, {
    'auth registration status is 200 or 409': (r) => r.status === 200 || r.status === 409,
    'auth response time < 500ms': (r) => r.timings.duration < 500,
  });
  
  if (authResponse.status >= 400) {
    errorRate.add(1);
    return;
  }
  
  // 3. Get Auth Token
  let token = '';
  if (authResponse.status === 200) {
    const authData = JSON.parse(authResponse.body);
    token = authData.data?.token || '';
  } else {
    // Try to login
    const loginResponse = http.post(`${AUTH_URL}/auth/login`, JSON.stringify({
      username,
      password: 'testpassword123'
    }), {
      headers: { 'Content-Type': 'application/json' },
    });
    
    if (loginResponse.status === 200) {
      const loginData = JSON.parse(loginResponse.body);
      token = loginData.data?.token || '';
    }
  }
  
  if (!token) {
    errorRate.add(1);
    return;
  }
  
  // 4. Create Game Session
  const sessionResponse = http.post(`${GAME_URL}/game/sessions/create`, JSON.stringify({
    name: `Test Session ${__VU}`,
    maxPlayers: 10,
    gameType: 'BATTLE_ROYALE',
    timeLimit: 300,
    scoreMultiplier: 1.0,
    allowSpectators: true
  }), {
    headers: { 
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
  });
  
  check(sessionResponse, {
    'session creation status is 201': (r) => r.status === 201,
    'session creation response time < 1000ms': (r) => r.timings.duration < 1000,
  });
  
  if (sessionResponse.status !== 201) {
    errorRate.add(1);
    return;
  }
  
  const sessionData = JSON.parse(sessionResponse.body);
  const sessionId = sessionData.data?.id;
  
  if (!sessionId) {
    errorRate.add(1);
    return;
  }
  
  // 5. Join Game Session
  const joinResponse = http.post(`${GAME_URL}/game/sessions/join`, JSON.stringify({
    sessionId,
    userId,
    username
  }), {
    headers: { 
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
  });
  
  check(joinResponse, {
    'session join status is 200': (r) => r.status === 200,
    'session join response time < 500ms': (r) => r.timings.duration < 500,
  });
  
  if (joinResponse.status !== 200) {
    errorRate.add(1);
    return;
  }
  
  // 6. Simulate Game Actions
  for (let i = 0; i < 5; i++) {
    const actionResponse = http.post(`${GAME_URL}/game/sessions/${sessionId}/actions`, JSON.stringify({
      action: 'MOVE',
      payload: {
        x: Math.random() * 1000,
        y: Math.random() * 1000,
        timestamp: Date.now()
      }
    }), {
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
    });
    
    check(actionResponse, {
      'game action status is 200': (r) => r.status === 200,
      'game action response time < 300ms': (r) => r.timings.duration < 300,
    });
    
    if (actionResponse.status !== 200) {
      errorRate.add(1);
    }
    
    sleep(0.1); // 100ms between actions
  }
  
  // 7. Get Leaderboard
  const leaderboardResponse = http.get(`${BASE_URL}/leaderboard/top?limit=10`);
  check(leaderboardResponse, {
    'leaderboard status is 200': (r) => r.status === 200,
    'leaderboard response time < 300ms': (r) => r.timings.duration < 300,
  });
  
  if (leaderboardResponse.status !== 200) {
    errorRate.add(1);
  }
  
  // 8. Leave Session
  const leaveResponse = http.post(`${GAME_URL}/game/sessions/leave`, JSON.stringify({
    sessionId,
    userId
  }), {
    headers: { 
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
  });
  
  check(leaveResponse, {
    'session leave status is 200': (r) => r.status === 200,
    'session leave response time < 500ms': (r) => r.timings.duration < 500,
  });
  
  if (leaveResponse.status !== 200) {
    errorRate.add(1);
  }
  
  // Mark success if we got here
  successRate.add(1);
  
  // Random sleep between 1-3 seconds
  sleep(Math.random() * 2 + 1);
}

// Setup function (runs once at the beginning)
export function setup() {
  console.log('🚀 Starting load test with k6');
  console.log(`📡 Base URL: ${BASE_URL}`);
  console.log(`🔐 Auth URL: ${AUTH_URL}`);
  console.log(`🎮 Game URL: ${GAME_URL}`);
  console.log('⏱️  Test will run for ~23 minutes');
  console.log('📊 Target: Up to 10,000 concurrent users');
}

// Teardown function (runs once at the end)
export function teardown(data) {
  console.log('✅ Load test completed');
  console.log('📈 Check Prometheus and Grafana for detailed metrics');
}

// Handle errors
export function handleSummary(data) {
  return {
    'load-test-results.json': JSON.stringify(data, null, 2),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}
