import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

// Custom metrics
const errorRate = new Rate('websocket_errors');
const successRate = new Rate('websocket_success');
const connectionDuration = new Trend('websocket_connection_duration');
const messageLatency = new Trend('websocket_message_latency');
const gameActionsTotal = new Counter('game_actions_total');
const scoreUpdatesTotal = new Counter('score_updates_total');

// Test configuration
export const options = {
  stages: [
    // Warm-up phase
    { duration: '1m', target: 100 },
    { duration: '2m', target: 100 },
    
    // Ramp up to 1000 users
    { duration: '3m', target: 1000 },
    { duration: '5m', target: 1000 },
    
    // Ramp up to 5000 users
    { duration: '5m', target: 5000 },
    { duration: '10m', target: 5000 },
    
    // Ramp up to 10000 users
    { duration: '5m', target: 10000 },
    { duration: '10m', target: 10000 },
    
    // Ramp down
    { duration: '3m', target: 5000 },
    { duration: '2m', target: 1000 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    websocket_errors: ['rate<0.01'], // Less than 1% error rate
    websocket_success: ['rate>0.99'], // More than 99% success rate
    websocket_connection_duration: ['p(95)<2000'], // 95% of connections < 2s
    websocket_message_latency: ['p(95)<120'], // 95% of messages < 120ms
    game_actions_total: ['count>100000'], // At least 100k game actions
    score_updates_total: ['count>50000'], // At least 50k score updates
  },
};

// Test data
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const WS_URL = __ENV.WS_URL || 'ws://localhost:3000';
const AUTH_URL = __ENV.AUTH_URL || 'http://localhost:3001';

// Global variables
let authToken = '';
let matchId = '';

// Setup function - runs once at the beginning
export function setup() {
  console.log('🚀 Starting WebSocket load test');
  console.log(`📡 Base URL: ${BASE_URL}`);
  console.log(`🔌 WebSocket URL: ${WS_URL}`);
  console.log(`🔐 Auth URL: ${AUTH_URL}`);
  console.log('⏱️  Test will run for ~47 minutes');
  console.log('📊 Target: Up to 10,000 concurrent WebSocket connections');
  
  // Create a test user and get auth token
  const authResponse = http.post(`${AUTH_URL}/auth/register`, JSON.stringify({
    username: `loadtest_user_${Date.now()}`,
    email: `loadtest_${Date.now()}@test.com`,
    password: 'loadtest123'
  }), {
    headers: { 'Content-Type': 'application/json' },
  });
  
  if (authResponse.status === 200) {
    const authData = JSON.parse(authResponse.body);
    authToken = authData.data?.token || '';
  }
  
  // Create a test match
  if (authToken) {
    const matchResponse = http.post(`${BASE_URL}/game/sessions/create`, JSON.stringify({
      name: `Load Test Match ${Date.now()}`,
      maxPlayers: 10000,
      gameType: 'BATTLE_ROYALE',
      timeLimit: 3600,
      scoreMultiplier: 1.0,
      allowSpectators: true
    }), {
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`
      },
    });
    
    if (matchResponse.status === 201) {
      const matchData = JSON.parse(matchResponse.body);
      matchId = matchData.data?.id || '';
    }
  }
  
  return { authToken, matchId };
}

// Main test function
export default function(data) {
  const userId = `user_${__VU}_${Date.now()}`;
  const username = `Player_${__VU}`;
  const startTime = Date.now();
  
  // Get auth token from setup or create new one
  let token = data.authToken;
  if (!token) {
    const authResponse = http.post(`${AUTH_URL}/auth/register`, JSON.stringify({
      username,
      email: `${username}@test.com`,
      password: 'testpassword123'
    }), {
      headers: { 'Content-Type': 'application/json' },
    });
    
    if (authResponse.status === 200) {
      const authData = JSON.parse(authResponse.body);
      token = authData.data?.token || '';
    }
  }
  
  if (!token) {
    errorRate.add(1);
    return;
  }
  
  // WebSocket connection
  const url = `${WS_URL}?token=${token}`;
  const params = {
    headers: {
      'Authorization': `Bearer ${token}`,
    },
  };
  
  const res = ws.connect(url, params, function (socket) {
    const connectionStart = Date.now();
    
    socket.on('open', () => {
      const connectionTime = Date.now() - connectionStart;
      connectionDuration.add(connectionTime);
      console.log(`WebSocket connected in ${connectionTime}ms`);
      
      // Join match
      socket.send(JSON.stringify({
        event: 'join_match',
        data: {
          userId,
          matchId: data.matchId || 'test-match',
          username
        }
      }));
    });
    
    socket.on('message', (message) => {
      try {
        const data = JSON.parse(message);
        const messageLatency = Date.now() - connectionStart;
        
        check(data, {
          'message received': (data) => data !== null,
          'message has event': (data) => data.event !== undefined,
        });
        
        // Handle different message types
        switch (data.event) {
          case 'joined_match':
            console.log(`Joined match: ${data.data.matchId}`);
            break;
          case 'game_event':
            gameActionsTotal.add(1);
            break;
          case 'score_update':
            scoreUpdatesTotal.add(1);
            break;
          case 'error':
            errorRate.add(1);
            break;
        }
        
        messageLatency.add(messageLatency);
      } catch (error) {
        console.error('Error parsing message:', error);
        errorRate.add(1);
      }
    });
    
    socket.on('close', () => {
      const connectionTime = Date.now() - connectionStart;
      connectionDuration.add(connectionTime);
      console.log(`WebSocket closed after ${connectionTime}ms`);
    });
    
    socket.on('error', (error) => {
      console.error('WebSocket error:', error);
      errorRate.add(1);
    });
    
    // Simulate game actions
    const gameActions = [
      'move', 'shoot', 'jump', 'interact'
    ];
    
    let actionCount = 0;
    const maxActions = 50; // Actions per connection
    
    const actionInterval = setInterval(() => {
      if (actionCount >= maxActions || socket.readyState !== 1) {
        clearInterval(actionInterval);
        socket.close();
        return;
      }
      
      const action = gameActions[Math.floor(Math.random() * gameActions.length)];
      const payload = {
        event: 'game_action',
        data: {
          userId,
          matchId: data.matchId || 'test-match',
          action,
          payload: {
            x: Math.random() * 1000,
            y: Math.random() * 1000,
            timestamp: Date.now(),
            ...(action === 'shoot' && { direction: Math.random() * 360 }),
            ...(action === 'interact' && { objectId: `obj_${Math.random()}` })
          }
        }
      };
      
      socket.send(JSON.stringify(payload));
      actionCount++;
      gameActionsTotal.add(1);
    }, 100 + Math.random() * 100); // Random interval between 100-200ms
    
    // Keep connection alive for a random duration
    const connectionDuration = 30000 + Math.random() * 60000; // 30-90 seconds
    setTimeout(() => {
      socket.close();
    }, connectionDuration);
  });
  
  check(res, {
    'WebSocket connection established': (r) => r && r.status === 101,
    'WebSocket connection time < 5s': (r) => r && r.timings.duration < 5000,
  });
  
  if (!res || res.status !== 101) {
    errorRate.add(1);
    return;
  }
  
  successRate.add(1);
  
  // Random sleep between connections
  sleep(Math.random() * 2 + 1);
}

// Teardown function - runs once at the end
export function teardown(data) {
  console.log('✅ WebSocket load test completed');
  console.log('📈 Check Prometheus and Grafana for detailed metrics');
  console.log(`🔑 Test used match ID: ${data.matchId}`);
}

// Custom summary handler
export function handleSummary(data) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  
  return {
    [`reports/websocket-load-test-${timestamp}.json`]: JSON.stringify(data, null, 2),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}

// Helper function for text summary (if not available in k6)
function textSummary(data, options = {}) {
  const indent = options.indent || ' ';
  const enableColors = options.enableColors || false;
  
  let summary = 'WebSocket Load Test Summary\n';
  summary += '==========================\n\n';
  
  summary += `Test Duration: ${data.metrics.iteration_duration?.values?.avg || 0}ms\n`;
  summary += `Total Iterations: ${data.metrics.iterations?.values?.count || 0}\n`;
  summary += `WebSocket Connections: ${data.metrics.websocket_success?.values?.count || 0}\n`;
  summary += `Error Rate: ${((data.metrics.websocket_errors?.values?.rate || 0) * 100).toFixed(2)}%\n`;
  summary += `Success Rate: ${((data.metrics.websocket_success?.values?.rate || 0) * 100).toFixed(2)}%\n`;
  summary += `Connection Duration (p95): ${data.metrics.websocket_connection_duration?.values?.['p(95)'] || 0}ms\n`;
  summary += `Message Latency (p95): ${data.metrics.websocket_message_latency?.values?.['p(95)'] || 0}ms\n`;
  summary += `Game Actions: ${data.metrics.game_actions_total?.values?.count || 0}\n`;
  summary += `Score Updates: ${data.metrics.score_updates_total?.values?.count || 0}\n`;
  
  return summary;
}
