/**
 * Southleft WordPress MCP - Cloudflare Workers Entry Point
 *
 * This is the main entry point for the MCP server running on Cloudflare Workers.
 * It implements a stateless MCP transport pattern using Hono for routing.
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';

import type { Env } from './types.js';
import { loadWorkersConfig } from './config.js';
import { KVSessionStore } from './kv-session-store.js';
import type { Session } from '../session/types.js';
import { createEmptySession, isSessionAuthenticated } from '../session/types.js';
import { createHealthResponse } from '../tools/health.js';

// Create Hono app with typed env
const app = new Hono<{ Bindings: Env }>();

// CORS middleware
app.use('*', cors({
  origin: (origin) => {
    // Allow requests from Claude AI domains
    const allowedOrigins = ['https://claude.ai', 'https://app.claude.ai'];
    if (origin && allowedOrigins.includes(origin)) {
      return origin;
    }
    // Allow local development
    if (origin && origin.includes('localhost')) {
      return origin;
    }
    return null;
  },
  allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'mcp-session-id'],
  exposeHeaders: ['mcp-session-id'],
}));

// ============================================
// Health & Info Endpoints
// ============================================

app.get('/', (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  return c.json({
    name: config.mcp.name,
    version: config.mcp.version,
    description: 'Southleft WordPress MCP - AI-assisted content authoring for WordPress',
    documentation: `${config.server.baseUrl}/docs`,
    endpoints: {
      mcp: `${config.server.baseUrl}/mcp`,
      connect: `${config.server.baseUrl}/connect`,
      health: `${config.server.baseUrl}/health`,
    },
  });
});

app.get('/health', (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  return c.json({
    status: 'healthy',
    version: config.mcp.version,
    environment: config.server.environment,
    timestamp: new Date().toISOString(),
  });
});

// ============================================
// OAuth Discovery Endpoints (RFC 9728)
// ============================================

app.get('/.well-known/oauth-protected-resource', (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  return c.json({
    resource: `${config.server.baseUrl}/mcp`,
    authorization_servers: [config.server.baseUrl],
    bearer_methods_supported: ['header'],
  });
});

app.get('/.well-known/oauth-authorization-server', (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  return c.json({
    issuer: config.server.baseUrl,
    authorization_endpoint: `${config.server.baseUrl}/authorize`,
    token_endpoint: `${config.server.baseUrl}/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['wordpress:read', 'wordpress:write', 'wordpress:media'],
  });
});

// ============================================
// Connect Flow (WordPress App Password)
// ============================================

app.get('/connect', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);

  // Serve a simple connect UI (placeholder for now)
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Connect WordPress - Southleft MCP</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      max-width: 600px;
      margin: 50px auto;
      padding: 20px;
      background: #f5f5f5;
    }
    .container {
      background: white;
      padding: 30px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    h1 { color: #333; margin-bottom: 10px; }
    p { color: #666; line-height: 1.6; }
    .form-group { margin-bottom: 20px; }
    label { display: block; margin-bottom: 5px; font-weight: 500; }
    input { width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; box-sizing: border-box; }
    button {
      background: #0073aa;
      color: white;
      padding: 12px 24px;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 16px;
    }
    button:hover { background: #005a87; }
    .instructions {
      background: #f0f0f0;
      padding: 15px;
      border-radius: 4px;
      margin-bottom: 20px;
    }
    .instructions ol { margin: 10px 0; padding-left: 20px; }
    .error { color: #d63638; margin-top: 10px; }
    .success { color: #00a32a; margin-top: 10px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Connect WordPress Site</h1>
    <p>Connect your WordPress site to enable AI-assisted content authoring.</p>

    <div class="instructions">
      <strong>How to get an App Password:</strong>
      <ol>
        <li>Log in to your WordPress admin</li>
        <li>Go to Users → Profile</li>
        <li>Scroll to "Application Passwords"</li>
        <li>Enter a name (e.g., "Southleft MCP") and click "Add New"</li>
        <li>Copy the generated password</li>
      </ol>
    </div>

    <form id="connect-form" action="/connect" method="POST">
      <div class="form-group">
        <label for="site_url">WordPress Site URL</label>
        <input type="url" id="site_url" name="site_url" placeholder="https://yoursite.com" required>
      </div>
      <div class="form-group">
        <label for="username">WordPress Username</label>
        <input type="text" id="username" name="username" required>
      </div>
      <div class="form-group">
        <label for="app_password">App Password</label>
        <input type="password" id="app_password" name="app_password" placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" required>
      </div>
      <button type="submit">Connect WordPress</button>
      <div id="message"></div>
    </form>
  </div>

  <script>
    document.getElementById('connect-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const messageEl = document.getElementById('message');

      try {
        const response = await fetch('/connect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            site_url: form.site_url.value,
            username: form.username.value,
            app_password: form.app_password.value,
          }),
        });

        const data = await response.json();

        if (response.ok) {
          messageEl.className = 'success';
          messageEl.textContent = 'Connected successfully! Session ID: ' + data.session_id;
        } else {
          messageEl.className = 'error';
          messageEl.textContent = data.error || 'Connection failed';
        }
      } catch (err) {
        messageEl.className = 'error';
        messageEl.textContent = 'Network error: ' + err.message;
      }
    });
  </script>
</body>
</html>`;

  return c.html(html);
});

app.post('/connect', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);

  try {
    const body = await c.req.json();
    const { site_url, username, app_password } = body;

    if (!site_url || !username || !app_password) {
      return c.json({ error: 'Missing required fields' }, 400);
    }

    // Validate the WordPress credentials by calling /wp/v2/users/me
    const cleanSiteUrl = site_url.replace(/\/$/, '');
    const auth = btoa(`${username}:${app_password.replace(/\s/g, '')}`);

    const wpResponse = await fetch(`${cleanSiteUrl}/wp-json/wp/v2/users/me`, {
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
    });

    if (!wpResponse.ok) {
      const errorText = await wpResponse.text();
      return c.json({
        error: 'WordPress authentication failed',
        details: errorText,
      }, 401);
    }

    const wpUser = await wpResponse.json() as { id: number; email: string; name: string };

    // Create a new session with the WordPress credentials
    const session = await sessionStore.create();
    session.wpSiteUrl = cleanSiteUrl;
    session.wpUsername = username;
    session.wpAppPassword = app_password.replace(/\s/g, ''); // Store without spaces
    session.wpUserId = wpUser.id;
    session.wpUserEmail = wpUser.email;

    await sessionStore.set(session.id, session);

    return c.json({
      success: true,
      session_id: session.id,
      user: {
        id: wpUser.id,
        email: wpUser.email,
        name: wpUser.name,
      },
      message: 'Connected successfully. Use the session_id as your Bearer token for MCP requests.',
    });
  } catch (error) {
    console.error('Connect error:', error);
    return c.json({
      error: 'Connection failed',
      details: error instanceof Error ? error.message : 'Unknown error',
    }, 500);
  }
});

// ============================================
// OAuth Token Endpoints (for Claude Desktop)
// ============================================

app.get('/authorize', async (c) => {
  // For now, redirect to /connect
  // In the future, this would implement proper OAuth flow
  const config = loadWorkersConfig(c.env, c.req.raw);
  return c.redirect(`${config.server.baseUrl}/connect`);
});

app.post('/token', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);

  try {
    const body = await c.req.parseBody();
    const grant_type = body.grant_type as string;
    const code = body.code as string;

    if (grant_type === 'authorization_code') {
      // The code IS the session ID (like harvest-mcp pattern)
      const session = await sessionStore.get(code);

      if (!session || !session.wpSiteUrl) {
        return c.json({ error: 'invalid_grant' }, 400);
      }

      // Return the session ID as the access token
      return c.json({
        access_token: session.id,
        token_type: 'Bearer',
        expires_in: config.security.sessionTtlHours * 3600,
      });
    }

    return c.json({ error: 'unsupported_grant_type' }, 400);
  } catch (error) {
    return c.json({ error: 'server_error' }, 500);
  }
});

// ============================================
// MCP JSON-RPC Endpoint (Stateless)
// ============================================

/**
 * MCP Tool definitions
 */
const MCP_TOOLS = [
  {
    name: 'health',
    description: 'Get the health status of the Southleft MCP server, including version, environment, and WordPress connection status.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'schema_get_post_types',
    description: 'Get all registered WordPress post types with their taxonomies and capabilities.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'schema_get_blocks',
    description: 'Get all registered Gutenberg blocks with their attributes and supports.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'schema_get_acf_schema',
    description: 'Get ACF field groups and fields for a specific post type.',
    inputSchema: {
      type: 'object',
      properties: {
        post_type: { type: 'string', description: 'The post type to get ACF schema for' },
      },
      required: ['post_type'],
    },
  },
  {
    name: 'schema_get_templates',
    description: 'Get available content authoring templates with their block sequences and required sections.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'content_get_post',
    description: 'Get a WordPress post by ID or slug.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Post ID' },
        slug: { type: 'string', description: 'Post slug' },
        post_type: { type: 'string', description: 'Post type (default: "post")' },
      },
      required: [],
    },
  },
  {
    name: 'content_search_posts',
    description: 'Search WordPress posts with filters.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Search query' },
        post_type: { type: 'string', description: 'Post type to search' },
        status: { type: 'string', description: 'Post status filter' },
        per_page: { type: 'number', description: 'Results per page' },
      },
      required: [],
    },
  },
];

/**
 * Handle MCP tool execution
 */
async function executeTool(
  toolName: string,
  args: Record<string, unknown>,
  session: Session | null,
  config: ReturnType<typeof loadWorkersConfig>
): Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }> {
  const connectUrl = `${config.server.baseUrl}/connect?session=${session?.id || 'new'}`;

  // Check authentication for tools that require it
  const authRequiredTools = [
    'schema_get_post_types',
    'schema_get_blocks',
    'schema_get_acf_schema',
    'schema_get_templates',
    'content_get_post',
    'content_search_posts',
  ];

  if (authRequiredTools.includes(toolName)) {
    if (!session || !isSessionAuthenticated(session)) {
      return {
        content: [{
          type: 'text',
          text: `Authentication required. Please connect your WordPress site first.\n\nConnect URL: ${connectUrl}`,
        }],
        isError: true,
      };
    }
  }

  switch (toolName) {
    case 'health':
      const health = createHealthResponse(config, session);
      return { content: [{ type: 'text', text: JSON.stringify(health, null, 2) }] };

    case 'schema_get_post_types':
    case 'schema_get_blocks':
    case 'schema_get_templates':
      return { content: [{ type: 'text', text: 'Not implemented yet. Coming in Milestone 2.' }] };

    case 'schema_get_acf_schema':
      return { content: [{ type: 'text', text: `ACF schema for post type "${args.post_type}" - Not implemented yet. Coming in Milestone 2.` }] };

    case 'content_get_post':
      return { content: [{ type: 'text', text: `Get post ${args.id || args.slug} - Not implemented yet. Coming in Milestone 2.` }] };

    case 'content_search_posts':
      return { content: [{ type: 'text', text: 'Search posts - Not implemented yet. Coming in Milestone 2.' }] };

    default:
      return {
        content: [{ type: 'text', text: `Unknown tool: ${toolName}` }],
        isError: true,
      };
  }
}

/**
 * Handle MCP JSON-RPC requests
 */
app.post('/mcp', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);

  // Extract session from Authorization header or mcp-session-id header
  const authHeader = c.req.header('Authorization');
  let sessionId: string | undefined;

  if (authHeader?.startsWith('Bearer ')) {
    sessionId = authHeader.slice(7);
  }
  if (!sessionId) {
    sessionId = c.req.header('mcp-session-id') || undefined;
  }

  // Load or create session
  let session: Session | null = null;
  if (sessionId) {
    session = await sessionStore.get(sessionId);
  }
  if (!session) {
    session = createEmptySession(crypto.randomUUID(), config.security.sessionTtlHours);
    await sessionStore.set(session.id, session);
  }

  // Parse JSON-RPC request
  let body: {
    jsonrpc: string;
    id: string | number | null;
    method: string;
    params?: Record<string, unknown>;
  };

  try {
    body = await c.req.json();
  } catch {
    return c.json({
      jsonrpc: '2.0',
      error: { code: -32700, message: 'Parse error' },
      id: null,
    }, 400);
  }

  const { jsonrpc, id, method, params } = body;

  if (jsonrpc !== '2.0') {
    return c.json({
      jsonrpc: '2.0',
      error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0"' },
      id,
    }, 400);
  }

  // Handle MCP methods
  let result: unknown;

  try {
    switch (method) {
      case 'initialize':
        result = {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: config.mcp.name,
            version: config.mcp.version,
          },
        };
        // Mark session as MCP initialized
        if (!await sessionStore.isMcpInitialized(session.id)) {
          await sessionStore.setMcpInitialized(session.id);
        }
        break;

      case 'notifications/initialized':
        // Client acknowledgment - no response needed for notifications
        return c.json({
          jsonrpc: '2.0',
          result: {},
          id,
        }, 200, { 'mcp-session-id': session.id });

      case 'tools/list':
        result = { tools: MCP_TOOLS };
        break;

      case 'tools/call':
        const toolParams = params as { name: string; arguments?: Record<string, unknown> };
        if (!toolParams?.name) {
          return c.json({
            jsonrpc: '2.0',
            error: { code: -32602, message: 'Invalid params: tool name required' },
            id,
          }, 400);
        }
        result = await executeTool(toolParams.name, toolParams.arguments || {}, session, config);
        break;

      case 'ping':
        result = {};
        break;

      default:
        return c.json({
          jsonrpc: '2.0',
          error: { code: -32601, message: `Method not found: ${method}` },
          id,
        }, 400, { 'mcp-session-id': session.id });
    }

    return c.json({
      jsonrpc: '2.0',
      result,
      id,
    }, 200, { 'mcp-session-id': session.id });

  } catch (error) {
    console.error('MCP error:', error);
    return c.json({
      jsonrpc: '2.0',
      error: {
        code: -32603,
        message: error instanceof Error ? error.message : 'Internal error',
      },
      id,
    }, 500, { 'mcp-session-id': session.id });
  }
});

// Handle GET and DELETE for session management
app.get('/mcp', (c) => {
  return c.json({
    jsonrpc: '2.0',
    error: { code: -32600, message: 'Use POST for MCP requests' },
    id: null,
  }, 405);
});

app.delete('/mcp', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);

  const sessionId = c.req.header('mcp-session-id');
  if (sessionId) {
    await sessionStore.delete(sessionId);
  }

  return c.json({ success: true });
});

// Export the Hono app as the default export for Cloudflare Workers
export default app;
