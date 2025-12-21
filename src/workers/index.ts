/**
 * Southleft WordPress MCP - Cloudflare Workers Entry Point
 *
 * This is the main entry point for the MCP server running on Cloudflare Workers.
 * It implements a stateless MCP transport pattern using Hono for routing.
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import * as z from 'zod';

import type { Env } from './types.js';
import { loadWorkersConfig } from './config.js';
import { KVSessionStore } from './kv-session-store.js';
import type { Session } from '../session/types.js';
import { createEmptySession, isSessionAuthenticated } from '../session/types.js';
import { createHealthResponse } from '../tools/health.js';
import { WordPressClient } from '../wordpress/client.js';

// ============================================
// MCP Helper Functions
// ============================================

/**
 * Parse JSON-RPC method from request body
 */
async function parseMethod(request: Request): Promise<{ method: string; body: string } | null> {
  try {
    const body = await request.text();
    const parsed = JSON.parse(body);
    return { method: parsed.method || '', body };
  } catch {
    return null;
  }
}

/**
 * Helper to create initialize request for pre-warming
 */
function createInitializeRequest(sessionId: string): Request {
  return new Request('http://localhost/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'mcp-session-id': sessionId,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'southleft-mcp-prewarm', version: '1.0' },
      },
      id: 'prewarm-init',
    }),
  });
}

// Create Hono app with typed env
const app = new Hono<{ Bindings: Env }>();

// CORS middleware - permissive for MCP OAuth flow
app.use('*', cors({
  origin: (origin) => {
    // Allow Claude AI domains
    const allowedOrigins = ['https://claude.ai', 'https://app.claude.ai'];
    if (origin && allowedOrigins.includes(origin)) {
      return origin;
    }
    // Allow local development
    if (origin && origin.includes('localhost')) {
      return origin;
    }
    // Allow requests without origin (OAuth callbacks, direct requests)
    if (!origin) {
      return '*';
    }
    return origin; // Echo back origin for other requests
  },
  allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'mcp-session-id', 'Last-Event-ID', 'mcp-protocol-version'],
  exposeHeaders: ['mcp-session-id', 'mcp-protocol-version', 'WWW-Authenticate'],
  credentials: true,
  maxAge: 86400,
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
    registration_endpoint: `${config.server.baseUrl}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['wordpress:read', 'wordpress:write', 'wordpress:media'],
  });
});

// ============================================
// Dynamic Client Registration (RFC 7591)
// ============================================

/**
 * Dynamic Client Registration endpoint
 * Allows OAuth clients (like Claude Desktop) to register themselves
 */
app.post('/register', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);

  try {
    const body = await c.req.json() as {
      client_name?: string;
      redirect_uris?: string[];
      grant_types?: string[];
      response_types?: string[];
      scope?: string;
      token_endpoint_auth_method?: string;
    };

    // Validate required fields per RFC 7591
    const clientName = body.client_name || 'MCP Client';
    const redirectUris = body.redirect_uris || [];
    const grantTypes = body.grant_types || ['authorization_code'];
    const responseTypes = body.response_types || ['code'];
    const scope = body.scope || 'wordpress:read wordpress:write';
    const tokenEndpointAuthMethod = body.token_endpoint_auth_method || 'none';

    // Generate a client ID (we use a simple UUID for this)
    const clientId = crypto.randomUUID();

    // For public clients (like Claude Desktop), we don't issue a client_secret
    // This follows OAuth 2.1 recommendations for public clients using PKCE

    // Return the registration response per RFC 7591
    return c.json({
      client_id: clientId,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: grantTypes,
      response_types: responseTypes,
      scope: scope,
      token_endpoint_auth_method: tokenEndpointAuthMethod,
      // Additional metadata
      client_id_issued_at: Math.floor(Date.now() / 1000),
    }, 201);
  } catch (error) {
    console.error('Registration error:', error);
    return c.json({
      error: 'invalid_client_metadata',
      error_description: error instanceof Error ? error.message : 'Registration failed',
    }, 400);
  }
});

// ============================================
// Environment Presets
// ============================================

type WPEnvironment = 'local' | 'dev' | 'test' | 'live';

interface EnvironmentInfo {
  name: WPEnvironment;
  label: string;
  url: string | undefined;
  available: boolean;
}

function getEnvironmentUrl(env: Env, environment: WPEnvironment): string | undefined {
  switch (environment) {
    case 'local':
      return env.WP_LOCAL_URL;
    case 'dev':
      return env.WP_DEV_URL;
    case 'test':
      return env.WP_TEST_URL;
    case 'live':
      return env.WP_LIVE_URL;
    default:
      return undefined;
  }
}

function getAvailableEnvironments(env: Env): EnvironmentInfo[] {
  const environments: EnvironmentInfo[] = [
    { name: 'local', label: 'Local (Lando)', url: env.WP_LOCAL_URL, available: !!env.WP_LOCAL_URL },
    { name: 'dev', label: 'Pantheon Dev', url: env.WP_DEV_URL, available: !!env.WP_DEV_URL },
    { name: 'test', label: 'Pantheon Test', url: env.WP_TEST_URL, available: !!env.WP_TEST_URL },
    { name: 'live', label: 'Pantheon Live', url: env.WP_LIVE_URL, available: !!env.WP_LIVE_URL },
  ];
  return environments;
}

/**
 * List available WordPress environments
 */
app.get('/environments', (c) => {
  const environments = getAvailableEnvironments(c.env);
  const available = environments.filter(e => e.available);

  return c.json({
    environments: environments.map(e => ({
      name: e.name,
      label: e.label,
      available: e.available,
      // Only show URL for available environments
      url: e.available ? e.url : undefined,
    })),
    available_count: available.length,
    connect_url_template: '/connect/environment/{environment}',
    instructions: 'Use POST /connect/environment/{environment} with username and app_password to connect.',
  });
});

/**
 * Connect using a preset environment
 */
app.post('/connect/environment/:environment', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);
  const environment = c.req.param('environment') as WPEnvironment;

  const siteUrl = getEnvironmentUrl(c.env, environment);

  if (!siteUrl) {
    const available = getAvailableEnvironments(c.env).filter(e => e.available);
    return c.json({
      error: `Environment "${environment}" is not configured`,
      available_environments: available.map(e => e.name),
      hint: 'Set WP_' + environment.toUpperCase() + '_URL secret using: wrangler secret put WP_' + environment.toUpperCase() + '_URL',
    }, 404);
  }

  try {
    const body = await c.req.json();
    const { username, app_password } = body;

    if (!username || !app_password) {
      return c.json({ error: 'Missing required fields: username, app_password' }, 400);
    }

    // Validate the WordPress credentials
    const auth = btoa(`${username}:${app_password.replace(/\s/g, '')}`);

    const wpResponse = await fetch(`${siteUrl}/wp-json/wp/v2/users/me`, {
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
    });

    if (!wpResponse.ok) {
      const errorText = await wpResponse.text();
      return c.json({
        error: 'WordPress authentication failed',
        environment,
        site_url: siteUrl,
        details: errorText,
      }, 401);
    }

    const wpUser = await wpResponse.json() as { id: number; email: string; name: string };

    // Create a new session with the WordPress credentials
    const session = await sessionStore.create();
    session.wpSiteUrl = siteUrl;
    session.wpUsername = username;
    session.wpAppPassword = app_password.replace(/\s/g, '');
    session.wpUserId = wpUser.id;
    session.wpUserEmail = wpUser.email;

    await sessionStore.set(session.id, session);

    return c.json({
      success: true,
      session_id: session.id,
      environment,
      site_url: siteUrl,
      user: {
        id: wpUser.id,
        email: wpUser.email,
        name: wpUser.name,
      },
      message: `Connected to ${environment} environment. Use the session_id as your Bearer token for MCP requests.`,
    });
  } catch (error) {
    console.error('Connect error:', error);
    return c.json({
      error: 'Connection failed',
      environment,
      details: error instanceof Error ? error.message : 'Unknown error',
    }, 500);
  }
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
  const config = loadWorkersConfig(c.env, c.req.raw);

  // Get OAuth parameters from query string
  const redirectUri = c.req.query('redirect_uri') || '';
  const state = c.req.query('state') || '';
  const codeChallenge = c.req.query('code_challenge') || '';
  const codeChallengeMethod = c.req.query('code_challenge_method') || 'S256';

  // Check for error from POST redirect
  const error = c.req.query('error') || '';

  // Get available environments for the dropdown
  const environments = getAvailableEnvironments(c.env);
  const availableEnvs = environments.filter(e => e.available);

  // Build environment options HTML with data-url attributes
  const envOptionsHtml = availableEnvs.map(e =>
    `<option value="${e.url}" data-env="${e.name}">${e.label}</option>`
  ).join('\n');

  const hasEnvPresets = availableEnvs.length > 0;

  // Serve OAuth authorization page - uses standard form submission for proper HTTP redirects
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Authorize - Southleft MCP</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      max-width: 500px;
      margin: 50px auto;
      padding: 20px;
      background: #f5f5f5;
    }
    .container {
      background: white;
      padding: 30px;
      border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }
    h1 { color: #333; margin-bottom: 8px; font-size: 24px; }
    .subtitle { color: #666; margin-bottom: 24px; font-size: 14px; }
    .form-group { margin-bottom: 16px; }
    label { display: block; margin-bottom: 6px; font-weight: 500; font-size: 14px; }
    input, select {
      width: 100%;
      padding: 12px;
      border: 1px solid #ddd;
      border-radius: 8px;
      box-sizing: border-box;
      font-size: 14px;
    }
    input:focus, select:focus {
      outline: none;
      border-color: #0073aa;
      box-shadow: 0 0 0 3px rgba(0,115,170,0.1);
    }
    button {
      width: 100%;
      background: #0073aa;
      color: white;
      padding: 14px 24px;
      border: none;
      border-radius: 8px;
      cursor: pointer;
      font-size: 16px;
      font-weight: 500;
      margin-top: 8px;
    }
    button:hover { background: #005a87; }
    .env-section { margin-bottom: 20px; }
    .custom-section { display: none; }
    .custom-section.show { display: block; }
    .error {
      color: #d63638;
      background: #fef0f0;
      padding: 12px;
      border-radius: 8px;
      margin-bottom: 16px;
      font-size: 14px;
    }
    .help-text {
      font-size: 12px;
      color: #666;
      margin-top: 4px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>Connect to WordPress</h1>
    <p class="subtitle">Authorize Southleft MCP to access your WordPress site</p>

    ${error ? `<div class="error">${error}</div>` : ''}

    <form id="auth-form" method="POST" action="/authorize">
      <!-- Hidden OAuth fields -->
      <input type="hidden" name="redirect_uri" value="${redirectUri}">
      <input type="hidden" name="state" value="${state}">
      <input type="hidden" name="code_challenge" value="${codeChallenge}">
      <input type="hidden" name="code_challenge_method" value="${codeChallengeMethod}">
      <input type="hidden" id="site_url_hidden" name="site_url" value="${hasEnvPresets && availableEnvs[0] ? availableEnvs[0].url : ''}">

      ${hasEnvPresets ? `
      <div class="env-section">
        <div class="form-group">
          <label for="environment">WordPress Environment</label>
          <select id="environment" name="environment">
            ${envOptionsHtml}
            <option value="custom">Custom URL...</option>
          </select>
        </div>
      </div>
      ` : ''}

      <div class="custom-section ${hasEnvPresets ? '' : 'show'}" id="custom-url-section">
        <div class="form-group">
          <label for="site_url_input">WordPress Site URL</label>
          <input type="url" id="site_url_input" placeholder="https://yoursite.com">
        </div>
      </div>

      <div class="form-group">
        <label for="username">Username</label>
        <input type="text" id="username" name="username" required autocomplete="username">
      </div>

      <div class="form-group">
        <label for="app_password">Application Password</label>
        <input type="password" id="app_password" name="app_password" required autocomplete="current-password" placeholder="xxxx xxxx xxxx xxxx xxxx xxxx">
        <p class="help-text">Create one in WordPress: Users → Profile → Application Passwords</p>
      </div>

      <button type="submit">Authorize & Connect</button>
    </form>
  </div>

  <script>
    const form = document.getElementById('auth-form');
    const envSelect = document.getElementById('environment');
    const customSection = document.getElementById('custom-url-section');
    const siteUrlInput = document.getElementById('site_url_input');
    const siteUrlHidden = document.getElementById('site_url_hidden');

    // Update hidden site_url when environment changes
    if (envSelect) {
      envSelect.addEventListener('change', () => {
        const isCustom = envSelect.value === 'custom';
        customSection.classList.toggle('show', isCustom);
        if (!isCustom) {
          siteUrlHidden.value = envSelect.value;
          siteUrlInput.value = '';
        }
      });
    }

    // Update hidden field from custom input before submit
    if (siteUrlInput) {
      siteUrlInput.addEventListener('input', () => {
        siteUrlHidden.value = siteUrlInput.value;
      });
    }

    // Set initial value for custom URL section
    if (!envSelect || envSelect.value === 'custom') {
      customSection.classList.add('show');
    }
  </script>
</body>
</html>`;

  return c.html(html);
});

/**
 * Handle OAuth authorization POST (after user submits credentials)
 * Uses standard form submission and HTTP 302 redirects for proper OAuth flow
 */
app.post('/authorize', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);

  try {
    // Parse form data (standard HTML form submission)
    const body = await c.req.parseBody();
    const site_url = body.site_url as string;
    const username = body.username as string;
    const app_password = body.app_password as string;
    const redirect_uri = body.redirect_uri as string;
    const state = body.state as string;
    const code_challenge = body.code_challenge as string;
    const code_challenge_method = body.code_challenge_method as string;

    // Build error redirect helper
    const redirectWithError = (error: string) => {
      const params = new URLSearchParams({
        redirect_uri,
        state,
        code_challenge,
        code_challenge_method,
        error,
      });
      return c.redirect(`/authorize?${params.toString()}`, 302);
    };

    if (!site_url || !username || !app_password) {
      return redirectWithError('Missing required fields');
    }

    // Validate WordPress credentials
    const cleanSiteUrl = site_url.replace(/\/$/, '');
    const auth = btoa(`${username}:${app_password.replace(/\s/g, '')}`);

    const wpResponse = await fetch(`${cleanSiteUrl}/wp-json/wp/v2/users/me`, {
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
    });

    if (!wpResponse.ok) {
      return redirectWithError('WordPress authentication failed. Check your credentials.');
    }

    const wpUser = await wpResponse.json() as { id: number; email: string; name: string };

    // Create session with WordPress credentials and OAuth state
    const session = await sessionStore.create();
    session.wpSiteUrl = cleanSiteUrl;
    session.wpUsername = username;
    session.wpAppPassword = app_password.replace(/\s/g, '');
    session.wpUserId = wpUser.id;
    session.wpUserEmail = wpUser.email;

    // Store PKCE code_challenge for token exchange validation
    if (code_challenge) {
      session.pendingConnectState = JSON.stringify({
        code_challenge,
        code_challenge_method: code_challenge_method || 'S256',
        redirect_uri,
      });
    }

    console.log('[AUTHORIZE] Saving session:', {
      sessionId: session.id.substring(0, 8) + '...',
      wpSiteUrl: session.wpSiteUrl,
      wpUsername: session.wpUsername,
      hasAppPassword: !!session.wpAppPassword,
      appPasswordLength: session.wpAppPassword?.length || 0,
      wpUserId: session.wpUserId,
      isAuthenticated: isSessionAuthenticated(session),
    });

    await sessionStore.set(session.id, session);
    console.log('[AUTHORIZE] Session saved successfully');

    // Redirect back to Claude with the authorization code using HTTP 302
    // This is critical - Claude Desktop expects HTTP redirects, not JavaScript navigation
    if (redirect_uri) {
      const redirectUrl = new URL(redirect_uri);
      redirectUrl.searchParams.set('code', session.id);
      if (state) {
        redirectUrl.searchParams.set('state', state);
      }
      return c.redirect(redirectUrl.toString(), 302);
    }

    // Fallback for non-OAuth flow (direct access without redirect_uri)
    return c.html(`
      <!DOCTYPE html>
      <html>
      <head><title>Connected</title></head>
      <body style="font-family: system-ui; text-align: center; padding: 50px;">
        <h1>Connected Successfully!</h1>
        <p>Session ID: <code>${session.id}</code></p>
        <p>You can close this window.</p>
      </body>
      </html>
    `);
  } catch (error) {
    console.error('Authorize error:', error);
    const params = new URLSearchParams({ error: 'Authorization failed' });
    return c.redirect(`/authorize?${params.toString()}`, 302);
  }
});

app.post('/token', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);

  try {
    const body = await c.req.parseBody();
    const grant_type = body.grant_type as string;
    const code = body.code as string;

    if (grant_type === 'authorization_code') {
      console.log('[TOKEN] Exchange request:', { code: code?.substring(0, 8) + '...' });

      // The code IS the session ID (like harvest-mcp pattern)
      const session = await sessionStore.get(code);

      console.log('[TOKEN] Session lookup:', {
        found: !!session,
        wpSiteUrl: session?.wpSiteUrl || '(empty)',
        wpUsername: session?.wpUsername || '(empty)',
        hasAppPassword: !!session?.wpAppPassword,
        isAuthenticated: session ? isSessionAuthenticated(session) : false,
      });

      if (!session || !session.wpSiteUrl) {
        console.log('[TOKEN] Returning invalid_grant - session not found or no wpSiteUrl');
        return c.json({ error: 'invalid_grant' }, 400);
      }

      console.log('[TOKEN] Returning access_token:', { sessionId: session.id.substring(0, 8) + '...' });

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
// MCP Tool Registration (using MCP SDK)
// ============================================

/**
 * Register all WordPress tools with the MCP server
 * This function uses the MCP SDK's server.tool() method for proper protocol handling
 */
function registerWordPressTools(
  server: McpServer,
  session: Session,
  sessionStore: KVSessionStore,
  config: ReturnType<typeof loadWorkersConfig>
): void {
  // Helper to create WordPress client
  const createWPClient = () => {
    if (!session?.wpSiteUrl || !session?.wpUsername || !session?.wpAppPassword) {
      throw new Error('WordPress credentials not configured');
    }
    return new WordPressClient({
      siteUrl: session.wpSiteUrl,
      username: session.wpUsername,
      appPassword: session.wpAppPassword,
    });
  };

  // ============================================
  // HEALTH & ENVIRONMENT TOOLS
  // ============================================

  server.tool(
    'health',
    'Get the health status of the Southleft MCP server, including version, environment, and WordPress connection status.',
    {},
    async () => {
      const health = createHealthResponse(config, session);
      return { content: [{ type: 'text', text: JSON.stringify(health, null, 2) }] };
    }
  );

  server.tool(
    'environments',
    'List available WordPress environments (local, dev, test, live) and their connection status.',
    {},
    async () => {
      const environments = getAvailableEnvironments(config.env);
      const currentEnv = session?.wpSiteUrl
        ? environments.find(e => e.url === session.wpSiteUrl)?.name || 'custom'
        : null;

      const result = {
        current_environment: currentEnv,
        current_site_url: session?.wpSiteUrl || null,
        connected: !!session?.wpSiteUrl,
        environments: environments.map(e => ({
          name: e.name,
          label: e.label,
          available: e.available,
          url: e.available ? e.url : undefined,
          is_current: e.url === session?.wpSiteUrl,
        })),
        instructions: 'Use switch_environment tool to connect to a different environment.',
      };
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'switch_environment',
    'Switch the current session to a different WordPress environment.',
    {
      environment: z.enum(['local', 'dev', 'test', 'live']).describe('Target environment'),
      username: z.string().describe('WordPress username for the target environment'),
      app_password: z.string().describe('App password for the target environment'),
    },
    async ({ environment, username, app_password }) => {
      const siteUrl = getEnvironmentUrl(config.env, environment);
      if (!siteUrl) {
        const available = getAvailableEnvironments(config.env).filter(e => e.available);
        return {
          content: [{
            type: 'text',
            text: `Error: Environment "${environment}" is not configured.\nAvailable: ${available.map(e => e.name).join(', ') || 'none'}`,
          }],
          isError: true,
        };
      }

      // Validate credentials
      const auth = btoa(`${username}:${app_password.replace(/\s/g, '')}`);
      const wpResponse = await fetch(`${siteUrl}/wp-json/wp/v2/users/me`, {
        headers: {
          'Authorization': `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
      });

      if (!wpResponse.ok) {
        return {
          content: [{
            type: 'text',
            text: `Error: Authentication failed for ${environment} environment (${siteUrl})`,
          }],
          isError: true,
        };
      }

      const wpUser = await wpResponse.json() as { id: number; email: string; name: string };

      // Update session with new environment
      session.wpSiteUrl = siteUrl;
      session.wpUsername = username;
      session.wpAppPassword = app_password.replace(/\s/g, '');
      session.wpUserId = wpUser.id;
      session.wpUserEmail = wpUser.email;
      await sessionStore.set(session.id, session);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            environment,
            site_url: siteUrl,
            user: { id: wpUser.id, email: wpUser.email, name: wpUser.name },
            message: `Switched to ${environment} environment successfully.`,
          }, null, 2),
        }],
      };
    }
  );

  // ============================================
  // SCHEMA TOOLS (require WordPress auth)
  // ============================================

  server.tool(
    'schema_get_post_types',
    'Get all registered WordPress post types with their taxonomies and capabilities.',
    {},
    async () => {
      try {
        const wpClient = createWPClient();
        const postTypes = await wpClient.getPostTypes();
        return { content: [{ type: 'text', text: JSON.stringify(postTypes, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'schema_get_blocks',
    'Get all registered Gutenberg blocks with their attributes and supports.',
    {},
    async () => {
      try {
        const wpClient = createWPClient();
        const blocks = await wpClient.getBlocks();
        return { content: [{ type: 'text', text: JSON.stringify(blocks, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'schema_get_acf_schema',
    'Get ACF field groups and fields for a specific post type.',
    {
      post_type: z.string().describe('The post type to get ACF schema for'),
    },
    async ({ post_type }) => {
      try {
        const wpClient = createWPClient();
        const acfSchema = await wpClient.getACFSchema(post_type);
        return { content: [{ type: 'text', text: JSON.stringify(acfSchema, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'schema_get_templates',
    'Get available content authoring templates with their block sequences and required sections.',
    {},
    async () => {
      try {
        const wpClient = createWPClient();
        const templates = await wpClient.getTemplates();
        return { content: [{ type: 'text', text: JSON.stringify(templates, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // CONTENT TOOLS (require WordPress auth)
  // ============================================

  server.tool(
    'content_get_post',
    'Get a WordPress post by ID or slug.',
    {
      id: z.number().optional().describe('Post ID'),
      slug: z.string().optional().describe('Post slug'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
    },
    async ({ id, slug, post_type }) => {
      if (!id && !slug) {
        return {
          content: [{ type: 'text', text: 'Error: Either id or slug parameter is required' }],
          isError: true,
        };
      }

      try {
        const wpClient = createWPClient();
        const postTypeName = post_type || 'post';

        let post;
        if (id) {
          post = await wpClient.getPost(postTypeName, id);
        } else if (slug) {
          post = await wpClient.getPostBySlug(postTypeName, slug);
        }

        if (!post) {
          return {
            content: [{ type: 'text', text: `Post not found with ${id ? `id: ${id}` : `slug: ${slug}`}` }],
            isError: true,
          };
        }

        return { content: [{ type: 'text', text: JSON.stringify(post, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'content_search_posts',
    'Search WordPress posts with filters.',
    {
      search: z.string().optional().describe('Search query'),
      post_type: z.string().optional().describe('Post type to search'),
      status: z.string().optional().describe('Post status filter'),
      per_page: z.number().optional().describe('Results per page'),
    },
    async ({ search, post_type, status, per_page }) => {
      try {
        const wpClient = createWPClient();
        const searchResults = await wpClient.searchPosts({
          search,
          post_type,
          status,
          per_page,
        });
        return { content: [{ type: 'text', text: JSON.stringify(searchResults, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );
}

/**
 * MCP Endpoint - handles all MCP protocol requests
 * Uses MCP SDK's WebStandardStreamableHTTPServerTransport for proper protocol handling
 * Supports OAuth Bearer token authentication for Claude Desktop Connectors
 */
app.all('/mcp', async (c) => {
  const config = loadWorkersConfig(c.env, c.req.raw);
  const sessionStore = new KVSessionStore(c.env.SESSIONS, config.security.sessionTtlHours);
  const request = c.req.raw;
  const baseUrl = config.server.baseUrl;

  // Extract session from Authorization header or mcp-session-id header
  const authHeader = c.req.header('Authorization');
  let sessionId: string | undefined;

  if (authHeader?.startsWith('Bearer ')) {
    sessionId = authHeader.slice(7);
  }
  if (!sessionId) {
    sessionId = c.req.header('mcp-session-id') || undefined;
  }

  // Debug logging
  console.log('[MCP] Request received:', {
    method: request.method,
    hasAuthHeader: !!authHeader,
    sessionId: sessionId?.substring(0, 8) + '...',
  });

  // Load session (don't create one - require authentication)
  let session: Session | null = null;
  if (sessionId) {
    session = await sessionStore.get(sessionId);
    console.log('[MCP] Session lookup:', {
      found: !!session,
      isAuthenticated: session ? isSessionAuthenticated(session) : false,
    });
  }

  // If no valid authenticated session, return 401 with WWW-Authenticate header
  // This tells Claude Desktop to initiate the OAuth flow per MCP Authorization spec (RFC 9728)
  if (!session || !isSessionAuthenticated(session)) {
    const resourceMetadataUrl = `${baseUrl}/.well-known/oauth-protected-resource`;
    console.log('[MCP] Returning 401 - session not authenticated');

    const origin = c.req.header('Origin');
    const corsOrigin = origin || '*';

    return new Response(JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Authorization required. Please authenticate with WordPress.',
      },
      id: null,
    }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl}"`,
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Expose-Headers': 'mcp-session-id,mcp-protocol-version,WWW-Authenticate',
      },
    });
  }

  console.log('[MCP] Session authenticated, processing with MCP SDK transport');

  // Handle DELETE requests for session cleanup
  if (request.method === 'DELETE') {
    await sessionStore.delete(session.id);
    return c.json({ success: true });
  }

  // Parse the incoming request to determine the method
  const parsed = await parseMethod(request.clone());
  const isInitRequest = parsed?.method === 'initialize';

  // Create stateless transport using MCP SDK
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => session.id,
    enableJsonResponse: true,
  });

  // Create MCP server for this request
  const server = new McpServer({
    name: config.mcp.name,
    version: config.mcp.version,
    description: 'Southleft WordPress MCP - AI-assisted content authoring for WordPress',
    icons: [{ src: `${baseUrl}/icon.png`, mimeType: 'image/png', sizes: ['180x180'] }],
  });

  // Register all WordPress tools with the server
  registerWordPressTools(server, session, sessionStore, config);

  // Connect server to transport
  await server.connect(transport);

  // If this is NOT an initialize request but the session was previously initialized,
  // pre-warm the server with a synthetic initialize request
  const wasInitialized = await sessionStore.isMcpInitialized(session.id);

  if (!isInitRequest && wasInitialized) {
    const initRequest = createInitializeRequest(session.id);
    await transport.handleRequest(initRequest);
  }

  // Handle the actual request - ensure mcp-session-id header is set
  const actualHeaders = new Headers(request.headers);
  actualHeaders.set('mcp-session-id', session.id);

  const actualRequest = new Request(request.url, {
    method: request.method,
    headers: actualHeaders,
    body: parsed?.body,
  });

  const response = await transport.handleRequest(actualRequest);

  // If this was an initialize request, mark session as initialized
  if (isInitRequest && response.status === 200) {
    await sessionStore.setMcpInitialized(session.id, true);
  }

  // Add session ID to response headers for client to track
  const newResponse = new Response(response.body, response);
  newResponse.headers.set('mcp-session-id', session.id);

  return newResponse;
});

// Export the Hono app as the default export for Cloudflare Workers
export default app;
