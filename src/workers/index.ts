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
    'Get registered WordPress post types. Use summary=true for a compact list (recommended for initial discovery). Use public_only=true to filter to public post types only.',
    {
      public_only: z.boolean().optional().describe('Only return public post types (default: false)'),
      summary: z.boolean().optional().describe('Return compact summary with just name, label, and rest_base (default: false, recommended for initial discovery)'),
    },
    async ({ public_only, summary }) => {
      try {
        const wpClient = createWPClient();
        const response = await wpClient.getPostTypes();
        let postTypes = response.post_types;

        // Filter to public only if requested
        if (public_only) {
          postTypes = postTypes.filter(pt => pt.public);
        }

        // Return summary if requested (much smaller context)
        if (summary) {
          const summaryData = postTypes.map(pt => ({
            name: pt.name,
            label: pt.label,
            rest_base: pt.rest_base,
            hierarchical: pt.hierarchical,
            has_archive: pt.has_archive,
          }));
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({ post_types: summaryData, count: summaryData.length, note: 'Summary mode. Use summary=false for full details.' }, null, 2)
            }]
          };
        }

        return { content: [{ type: 'text', text: JSON.stringify({ post_types: postTypes, count: postTypes.length }, null, 2) }] };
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
    `Get registered Gutenberg blocks. This can return 100+ blocks, so use filters to reduce context:
- summary=true: Returns just name, title, category (recommended for discovery)
- namespace: Filter by namespace (e.g., 'core', 'acf', 'southleft')
- category: Filter by block category
- search: Text search in block name/title`,
    {
      namespace: z.string().optional().describe('Filter blocks by namespace (e.g., "core", "acf", "southleft")'),
      category: z.string().optional().describe('Filter blocks by category (e.g., "text", "media", "design")'),
      search: z.string().optional().describe('Search blocks by name or title'),
      summary: z.boolean().optional().describe('Return compact summary with just name, title, category (default: false, recommended for discovery)'),
      per_page: z.number().optional().describe('Number of blocks per page (default: all)'),
      page: z.number().optional().describe('Page number for pagination (default: 1)'),
    },
    async ({ namespace, category, search, summary, per_page, page = 1 }) => {
      try {
        const wpClient = createWPClient();
        const response = await wpClient.getBlocks();
        let blocks = response.blocks;

        // Filter by namespace
        if (namespace) {
          blocks = blocks.filter(b => b.name.startsWith(`${namespace}/`));
        }

        // Filter by category
        if (category) {
          blocks = blocks.filter(b => b.category === category);
        }

        // Filter by search term
        if (search) {
          const searchLower = search.toLowerCase();
          blocks = blocks.filter(b =>
            b.name.toLowerCase().includes(searchLower) ||
            b.title.toLowerCase().includes(searchLower) ||
            (b.description && b.description.toLowerCase().includes(searchLower))
          );
        }

        const totalBlocks = blocks.length;

        // Paginate if requested
        if (per_page) {
          const start = (page - 1) * per_page;
          blocks = blocks.slice(start, start + per_page);
        }

        // Return summary if requested (much smaller context)
        if (summary) {
          const summaryData = blocks.map(b => ({
            name: b.name,
            title: b.title,
            category: b.category,
          }));
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                blocks: summaryData,
                count: summaryData.length,
                total: totalBlocks,
                namespaces: response.namespaces,
                note: 'Summary mode. Use summary=false for full block details including attributes and supports.'
              }, null, 2)
            }]
          };
        }

        // Group by namespace for easier reading
        const grouped = response.grouped;

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              blocks,
              grouped: namespace ? undefined : grouped,
              count: blocks.length,
              total: totalBlocks,
              namespaces: response.namespaces,
              page: per_page ? page : undefined,
              per_page: per_page || undefined,
            }, null, 2)
          }]
        };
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

  // ============================================
  // CONTENT WRITE TOOLS (require WordPress auth)
  // All write operations support dry_run (default: true)
  // ============================================

  server.tool(
    'content_create_post',
    'Create a new WordPress post. By default, runs in dry_run mode which validates input and returns what would be created without actually creating it.',
    {
      post_type: z.string().optional().describe('Post type (default: "post")'),
      title: z.string().describe('Post title'),
      content: z.string().optional().describe('Post content (HTML or Gutenberg blocks)'),
      excerpt: z.string().optional().describe('Post excerpt'),
      status: z.enum(['draft', 'publish', 'pending', 'private', 'future']).optional().describe('Post status (default: "draft")'),
      slug: z.string().optional().describe('URL slug'),
      author: z.number().optional().describe('Author user ID'),
      featured_media: z.number().optional().describe('Featured image media ID'),
      categories: z.array(z.number()).optional().describe('Category IDs'),
      tags: z.array(z.number()).optional().describe('Tag IDs'),
      meta: z.record(z.unknown()).optional().describe('Post meta fields'),
      acf: z.record(z.unknown()).optional().describe('ACF field values'),
      template: z.string().optional().describe('Page template'),
      date: z.string().optional().describe('Publish date (ISO 8601)'),
      dry_run: z.boolean().optional().describe('If true (default), validates and returns preview without creating'),
    },
    async (params) => {
      const { post_type, dry_run = true, ...postData } = params;
      const postTypeName = post_type || 'post';

      try {
        const wpClient = createWPClient();

        if (dry_run) {
          // Validate the request would succeed
          const validation = {
            dry_run: true,
            action: 'create',
            post_type: postTypeName,
            data: postData,
            status: postData.status || 'draft',
            message: 'Dry run complete. Set dry_run=false to actually create the post.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        // Actually create the post
        const post = await wpClient.createPost(postTypeName, {
          title: postData.title,
          content: postData.content,
          excerpt: postData.excerpt,
          status: postData.status || 'draft',
          slug: postData.slug,
          author: postData.author,
          featured_media: postData.featured_media,
          categories: postData.categories,
          tags: postData.tags,
          meta: postData.meta as Record<string, unknown>,
          acf: postData.acf as Record<string, unknown>,
          template: postData.template,
          date: postData.date,
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'content_update_post',
    'Update an existing WordPress post. By default, runs in dry_run mode which validates input and returns what would be changed without actually updating.',
    {
      id: z.number().describe('Post ID to update'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
      title: z.string().optional().describe('New post title'),
      content: z.string().optional().describe('New post content'),
      excerpt: z.string().optional().describe('New post excerpt'),
      status: z.enum(['draft', 'publish', 'pending', 'private', 'future', 'trash']).optional().describe('New post status'),
      slug: z.string().optional().describe('New URL slug'),
      author: z.number().optional().describe('New author user ID'),
      featured_media: z.number().optional().describe('New featured image media ID'),
      categories: z.array(z.number()).optional().describe('New category IDs'),
      tags: z.array(z.number()).optional().describe('New tag IDs'),
      meta: z.record(z.unknown()).optional().describe('New post meta fields'),
      acf: z.record(z.unknown()).optional().describe('New ACF field values'),
      template: z.string().optional().describe('New page template'),
      date: z.string().optional().describe('New publish date (ISO 8601)'),
      dry_run: z.boolean().optional().describe('If true (default), validates and returns preview without updating'),
    },
    async (params) => {
      const { id, post_type, dry_run = true, ...updateData } = params;
      const postTypeName = post_type || 'post';

      try {
        const wpClient = createWPClient();

        // First fetch the current post for comparison
        const currentPost = await wpClient.getPost(postTypeName, id);

        if (dry_run) {
          const changes: Record<string, { from: unknown; to: unknown }> = {};
          for (const [key, value] of Object.entries(updateData)) {
            if (value !== undefined) {
              const currentValue = (currentPost as Record<string, unknown>)[key];
              changes[key] = { from: currentValue, to: value };
            }
          }

          const validation = {
            dry_run: true,
            action: 'update',
            post_id: id,
            post_type: postTypeName,
            current_title: typeof currentPost.title === 'object' ? currentPost.title.rendered : currentPost.title,
            changes,
            message: 'Dry run complete. Set dry_run=false to actually update the post.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        // Actually update the post
        const post = await wpClient.updatePost(postTypeName, {
          id,
          title: updateData.title,
          content: updateData.content,
          excerpt: updateData.excerpt,
          status: updateData.status as 'draft' | 'publish' | 'pending' | 'private' | 'future',
          slug: updateData.slug,
          author: updateData.author,
          featured_media: updateData.featured_media,
          categories: updateData.categories,
          tags: updateData.tags,
          meta: updateData.meta as Record<string, unknown>,
          acf: updateData.acf as Record<string, unknown>,
          template: updateData.template,
          date: updateData.date,
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'content_delete_post',
    'Delete a WordPress post (moves to trash by default). By default, runs in dry_run mode which shows what would be deleted without actually deleting.',
    {
      id: z.number().describe('Post ID to delete'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
      force: z.boolean().optional().describe('If true, permanently delete (skip trash)'),
      dry_run: z.boolean().optional().describe('If true (default), shows what would be deleted without deleting'),
    },
    async ({ id, post_type, force = false, dry_run = true }) => {
      const postTypeName = post_type || 'post';

      try {
        const wpClient = createWPClient();

        // Fetch post to show what would be deleted
        const currentPost = await wpClient.getPost(postTypeName, id);

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: force ? 'permanently_delete' : 'trash',
            post_id: id,
            post_type: postTypeName,
            title: typeof currentPost.title === 'object' ? currentPost.title.rendered : currentPost.title,
            status: currentPost.status,
            message: `Dry run complete. Set dry_run=false to ${force ? 'permanently delete' : 'move to trash'}.`,
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        // Actually delete the post
        const result = await wpClient.deletePost(postTypeName, id, force);

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, ...result }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'content_set_status',
    'Change the status of a WordPress post. By default, runs in dry_run mode.',
    {
      id: z.number().describe('Post ID'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
      status: z.enum(['draft', 'publish', 'pending', 'private', 'trash']).describe('New status'),
      dry_run: z.boolean().optional().describe('If true (default), shows what would change without changing'),
    },
    async ({ id, post_type, status, dry_run = true }) => {
      const postTypeName = post_type || 'post';

      try {
        const wpClient = createWPClient();

        // Fetch post to show current status
        const currentPost = await wpClient.getPost(postTypeName, id);

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'set_status',
            post_id: id,
            post_type: postTypeName,
            title: typeof currentPost.title === 'object' ? currentPost.title.rendered : currentPost.title,
            current_status: currentPost.status,
            new_status: status,
            message: 'Dry run complete. Set dry_run=false to actually change the status.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        // Actually change the status
        const post = await wpClient.setPostStatus(postTypeName, id, status);

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // TAXONOMY TOOLS
  // ============================================

  server.tool(
    'taxonomy_list',
    'List all taxonomies or taxonomies for a specific post type.',
    {
      post_type: z.string().optional().describe('Filter by post type'),
    },
    async ({ post_type }) => {
      try {
        const wpClient = createWPClient();
        const taxonomies = await wpClient.getTaxonomies(post_type);
        return { content: [{ type: 'text', text: JSON.stringify({ taxonomies, count: taxonomies.length }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'taxonomy_get_terms',
    'Get terms for a taxonomy (e.g., categories, tags).',
    {
      taxonomy: z.string().describe('Taxonomy slug (e.g., "categories", "tags", "post_tag")'),
      search: z.string().optional().describe('Search query'),
      per_page: z.number().optional().describe('Results per page'),
      page: z.number().optional().describe('Page number'),
      parent: z.number().optional().describe('Filter by parent term ID'),
      hide_empty: z.boolean().optional().describe('Hide terms with no posts'),
    },
    async ({ taxonomy, search, per_page, page, parent, hide_empty }) => {
      try {
        const wpClient = createWPClient();
        const result = await wpClient.getTerms(taxonomy, { search, per_page, page, parent, hide_empty });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'taxonomy_create_term',
    'Create a new term in a taxonomy. By default, runs in dry_run mode.',
    {
      taxonomy: z.string().describe('Taxonomy slug (e.g., "categories", "tags")'),
      name: z.string().describe('Term name'),
      slug: z.string().optional().describe('Term slug'),
      description: z.string().optional().describe('Term description'),
      parent: z.number().optional().describe('Parent term ID (for hierarchical taxonomies)'),
      dry_run: z.boolean().optional().describe('If true (default), validates without creating'),
    },
    async ({ taxonomy, name, slug, description, parent, dry_run = true }) => {
      try {
        const wpClient = createWPClient();

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'create_term',
            taxonomy,
            data: { name, slug, description, parent },
            message: 'Dry run complete. Set dry_run=false to actually create the term.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        const term = await wpClient.createTerm(taxonomy, { name, slug, description, parent });
        return { content: [{ type: 'text', text: JSON.stringify({ success: true, term }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'taxonomy_set_terms',
    'Set terms on a post (replaces existing terms for that taxonomy). By default, runs in dry_run mode.',
    {
      post_id: z.number().describe('Post ID'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
      taxonomy: z.string().describe('Taxonomy slug (e.g., "categories", "tags")'),
      term_ids: z.array(z.number()).describe('Term IDs to set'),
      dry_run: z.boolean().optional().describe('If true (default), shows what would change without changing'),
    },
    async ({ post_id, post_type, taxonomy, term_ids, dry_run = true }) => {
      const postTypeName = post_type || 'post';

      try {
        const wpClient = createWPClient();

        // Fetch current post to show current terms
        const currentPost = await wpClient.getPost(postTypeName, post_id);
        const currentTerms = (currentPost as Record<string, unknown>)[taxonomy] as number[] | undefined;

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'set_terms',
            post_id,
            post_type: postTypeName,
            taxonomy,
            current_term_ids: currentTerms || [],
            new_term_ids: term_ids,
            message: 'Dry run complete. Set dry_run=false to actually set the terms.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        const post = await wpClient.setPostTerms(postTypeName, post_id, taxonomy, term_ids);
        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // MEDIA TOOLS
  // ============================================

  server.tool(
    'media_get',
    'Get a media item by ID.',
    {
      id: z.number().describe('Media ID'),
    },
    async ({ id }) => {
      try {
        const wpClient = createWPClient();
        const media = await wpClient.getMedia(id);
        return { content: [{ type: 'text', text: JSON.stringify(media, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'media_search',
    'Search media library.',
    {
      search: z.string().optional().describe('Search query'),
      per_page: z.number().optional().describe('Results per page'),
      page: z.number().optional().describe('Page number'),
      media_type: z.string().optional().describe('Filter by media type (image, video, audio, application)'),
      mime_type: z.string().optional().describe('Filter by MIME type (e.g., "image/jpeg")'),
    },
    async ({ search, per_page, page, media_type, mime_type }) => {
      try {
        const wpClient = createWPClient();
        const result = await wpClient.searchMedia({ search, per_page, page, media_type, mime_type });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'media_upload',
    'Upload a media file to WordPress. By default, runs in dry_run mode which validates the upload parameters without actually uploading.',
    {
      file_base64: z.string().describe('Base64-encoded file content'),
      filename: z.string().describe('Filename including extension (e.g., "photo.jpg")'),
      mime_type: z.string().describe('MIME type (e.g., "image/jpeg", "image/png", "application/pdf")'),
      title: z.string().optional().describe('Media title'),
      alt_text: z.string().optional().describe('Alt text for images'),
      caption: z.string().optional().describe('Media caption'),
      description: z.string().optional().describe('Media description'),
      dry_run: z.boolean().optional().describe('If true (default), validates without uploading'),
    },
    async ({ file_base64, filename, mime_type, title, alt_text, caption, description, dry_run = true }) => {
      try {
        if (dry_run) {
          // Validate the base64 and estimate file size
          const estimatedSize = Math.ceil(file_base64.length * 0.75);
          const validation = {
            dry_run: true,
            action: 'upload_media',
            filename,
            mime_type,
            estimated_size_bytes: estimatedSize,
            metadata: { title, alt_text, caption, description },
            message: 'Dry run complete. Set dry_run=false to actually upload the file.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        // Decode base64 and upload
        const binaryString = atob(file_base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const wpClient = createWPClient();
        const media = await wpClient.uploadMedia({
          file: bytes.buffer,
          filename,
          mime_type,
          title,
          alt_text,
          caption,
          description,
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, media }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'media_update',
    'Update media metadata. By default, runs in dry_run mode.',
    {
      id: z.number().describe('Media ID'),
      title: z.string().optional().describe('New title'),
      alt_text: z.string().optional().describe('New alt text'),
      caption: z.string().optional().describe('New caption'),
      description: z.string().optional().describe('New description'),
      dry_run: z.boolean().optional().describe('If true (default), shows what would change without changing'),
    },
    async ({ id, title, alt_text, caption, description, dry_run = true }) => {
      try {
        const wpClient = createWPClient();

        // Fetch current media for comparison
        const currentMedia = await wpClient.getMedia(id);

        if (dry_run) {
          const changes: Record<string, { from: unknown; to: unknown }> = {};
          if (title !== undefined) changes['title'] = { from: currentMedia.title.rendered, to: title };
          if (alt_text !== undefined) changes['alt_text'] = { from: currentMedia.alt_text, to: alt_text };
          if (caption !== undefined) changes['caption'] = { from: currentMedia.caption.rendered, to: caption };
          if (description !== undefined) changes['description'] = { from: currentMedia.description.rendered, to: description };

          const validation = {
            dry_run: true,
            action: 'update_media',
            media_id: id,
            current_title: currentMedia.title.rendered,
            changes,
            message: 'Dry run complete. Set dry_run=false to actually update the media.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        const media = await wpClient.updateMedia({ id, title, alt_text, caption, description });
        return { content: [{ type: 'text', text: JSON.stringify({ success: true, media }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'media_attach',
    'Attach a media item to a post. By default, runs in dry_run mode.',
    {
      media_id: z.number().describe('Media ID'),
      post_id: z.number().describe('Post ID to attach to'),
      dry_run: z.boolean().optional().describe('If true (default), shows what would change without changing'),
    },
    async ({ media_id, post_id, dry_run = true }) => {
      try {
        const wpClient = createWPClient();

        // Fetch current media for comparison
        const currentMedia = await wpClient.getMedia(media_id);

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'attach_media',
            media_id,
            current_post: currentMedia.post,
            new_post: post_id,
            message: 'Dry run complete. Set dry_run=false to actually attach the media.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        const media = await wpClient.attachMedia(media_id, post_id);
        return { content: [{ type: 'text', text: JSON.stringify({ success: true, media }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'media_set_featured',
    'Set a media item as the featured image for a post. By default, runs in dry_run mode.',
    {
      post_id: z.number().describe('Post ID'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
      media_id: z.number().describe('Media ID to set as featured image'),
      dry_run: z.boolean().optional().describe('If true (default), shows what would change without changing'),
    },
    async ({ post_id, post_type, media_id, dry_run = true }) => {
      const postTypeName = post_type || 'post';

      try {
        const wpClient = createWPClient();

        // Fetch current post for comparison
        const currentPost = await wpClient.getPost(postTypeName, post_id);

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'set_featured_image',
            post_id,
            post_type: postTypeName,
            current_featured_media: currentPost.featured_media,
            new_featured_media: media_id,
            message: 'Dry run complete. Set dry_run=false to actually set the featured image.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        const post = await wpClient.setFeaturedImage(postTypeName, post_id, media_id);
        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // CONTENT PLANNER TOOL
  // ============================================

  server.tool(
    'plan_compose_content',
    `Analyze raw input (transcript, notes, bullet points) and produce a structured content plan.

The plan includes:
- Suggested title and excerpt
- Gutenberg block structure
- ACF field suggestions (if applicable)
- Taxonomy recommendations (categories, tags)
- Content analysis metadata

Use this to plan content before creating posts. Review the plan, then use content_create_post to execute.`,
    {
      input: z.string().describe('Raw content to analyze (transcript, notes, outline, bullet points)'),
      post_type: z.string().optional().describe('Target post type (default: "post")'),
      search_similar: z.boolean().optional().describe('Search for similar existing posts for reference'),
      target_word_count: z.number().optional().describe('Target word count for the final content'),
    },
    async ({ input, post_type, search_similar, target_word_count }) => {
      const postTypeName = post_type || 'post';

      try {
        // Analyze the input content
        const analysis = analyzeContent(input);

        // Generate block structure based on content analysis
        const blocks = generateBlockPlan(input, analysis);

        // Generate Gutenberg HTML from blocks
        const gutenbergHtml = blocksToGutenbergHtml(blocks);

        // Extract suggested taxonomy terms
        const taxonomySuggestions = extractTaxonomySuggestions(analysis);

        // Search for similar posts if requested
        let similarPosts: Array<{ id: number; title: string; slug: string; similarity_reason: string }> | undefined;
        if (search_similar) {
          try {
            const wpClient = createWPClient();
            const searchTerms = analysis.key_phrases.slice(0, 3).join(' ');
            const searchResults = await wpClient.searchPosts({
              search: searchTerms,
              post_type: postTypeName,
              per_page: 5,
            });
            similarPosts = searchResults.posts.map(p => ({
              id: p.id,
              title: typeof p.title === 'object' ? p.title.rendered : String(p.title),
              slug: p.slug,
              similarity_reason: `Matches search: "${searchTerms}"`,
            }));
          } catch {
            // Silently ignore search errors
          }
        }

        // Build the content plan
        const plan = {
          title: analysis.suggested_title,
          slug: slugify(analysis.suggested_title),
          excerpt: analysis.suggested_excerpt,
          recommended_status: 'draft' as const,
          post_type: postTypeName,
          blocks,
          taxonomies: taxonomySuggestions,
          analysis: {
            input_type: analysis.content_type,
            detected_topics: analysis.detected_topics,
            key_phrases: analysis.key_phrases,
            word_count: analysis.word_count,
            estimated_read_time_minutes: Math.ceil(analysis.word_count / 200),
            structure_hints: analysis.structure_hints,
            ...(similarPosts && similarPosts.length > 0 ? { similar_posts: similarPosts } : {}),
          },
          gutenberg_html: gutenbergHtml,
          execution_hint: 'Review this plan, then use content_create_post with the gutenberg_html as content to create the post.',
        };

        return { content: [{ type: 'text', text: JSON.stringify(plan, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );
}

// ============================================
// CONTENT ANALYSIS HELPERS
// ============================================

interface ContentAnalysisResult {
  content_type: 'transcript' | 'notes' | 'outline' | 'article' | 'mixed';
  suggested_title: string;
  suggested_excerpt: string;
  detected_topics: string[];
  key_phrases: string[];
  word_count: number;
  structure_hints: string[];
  sections: ContentSection[];
}

interface ContentSection {
  type: 'heading' | 'paragraph' | 'list' | 'quote' | 'code';
  level?: number;
  content: string;
  items?: string[];
}

function analyzeContent(input: string): ContentAnalysisResult {
  const lines = input.split('\n').filter(line => line.trim());
  const words = input.split(/\s+/).filter(w => w.length > 0);
  const wordCount = words.length;

  // Detect content type
  const hasTimestamps = /\d{1,2}:\d{2}/.test(input);
  const hasSpeakerLabels = /^[A-Z][a-z]+:\s/m.test(input);
  const hasBullets = /^[\-\*•]\s/m.test(input);
  const hasNumberedList = /^\d+[\.\)]\s/m.test(input);
  const hasHeadings = /^#{1,6}\s/m.test(input) || /^[A-Z][A-Z\s]+$/m.test(input);

  let contentType: 'transcript' | 'notes' | 'outline' | 'article' | 'mixed' = 'article';
  if (hasTimestamps || hasSpeakerLabels) {
    contentType = 'transcript';
  } else if (hasBullets || hasNumberedList) {
    contentType = hasHeadings ? 'outline' : 'notes';
  } else if (hasHeadings && lines.length > 10) {
    contentType = 'article';
  }

  // Extract sections
  const sections = extractSections(lines);

  // Extract key phrases (simple approach: 2-3 word combinations that appear frequently)
  const keyPhrases = extractKeyPhrases(input);

  // Detect topics (capitalized words that appear multiple times)
  const detectedTopics = extractTopics(input);

  // Generate title from first heading or first meaningful line
  const suggestedTitle = generateTitle(sections, input);

  // Generate excerpt from first paragraph
  const suggestedExcerpt = generateExcerpt(sections, input);

  // Structure hints
  const structureHints: string[] = [];
  if (hasHeadings) structureHints.push('Contains headings - will preserve structure');
  if (hasBullets || hasNumberedList) structureHints.push('Contains lists - will convert to list blocks');
  if (hasTimestamps) structureHints.push('Contains timestamps - likely a transcript');
  if (hasSpeakerLabels) structureHints.push('Contains speaker labels - likely an interview or conversation');

  return {
    content_type: contentType,
    suggested_title: suggestedTitle,
    suggested_excerpt: suggestedExcerpt,
    detected_topics: detectedTopics.slice(0, 10),
    key_phrases: keyPhrases.slice(0, 10),
    word_count: wordCount,
    structure_hints: structureHints,
    sections,
  };
}

function extractSections(lines: string[]): ContentSection[] {
  const sections: ContentSection[] = [];
  let currentParagraph: string[] = [];
  let currentList: string[] = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();

    // Check for markdown heading
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      // Flush current content
      if (currentParagraph.length > 0) {
        sections.push({ type: 'paragraph', content: currentParagraph.join(' ') });
        currentParagraph = [];
      }
      if (currentList.length > 0) {
        sections.push({ type: 'list', content: '', items: currentList });
        currentList = [];
        inList = false;
      }
      sections.push({
        type: 'heading',
        level: headingMatch[1].length,
        content: headingMatch[2],
      });
      continue;
    }

    // Check for ALL CAPS heading
    if (/^[A-Z][A-Z\s]{3,}$/.test(trimmed) && trimmed.length < 100) {
      if (currentParagraph.length > 0) {
        sections.push({ type: 'paragraph', content: currentParagraph.join(' ') });
        currentParagraph = [];
      }
      sections.push({ type: 'heading', level: 2, content: trimmed });
      continue;
    }

    // Check for list item
    const listMatch = trimmed.match(/^[\-\*•]\s+(.+)$/) || trimmed.match(/^\d+[\.\)]\s+(.+)$/);
    if (listMatch) {
      if (currentParagraph.length > 0) {
        sections.push({ type: 'paragraph', content: currentParagraph.join(' ') });
        currentParagraph = [];
      }
      inList = true;
      currentList.push(listMatch[1]);
      continue;
    }

    // Check for quote
    if (trimmed.startsWith('>')) {
      if (currentParagraph.length > 0) {
        sections.push({ type: 'paragraph', content: currentParagraph.join(' ') });
        currentParagraph = [];
      }
      sections.push({ type: 'quote', content: trimmed.replace(/^>\s*/, '') });
      continue;
    }

    // Regular text
    if (inList && currentList.length > 0) {
      sections.push({ type: 'list', content: '', items: currentList });
      currentList = [];
      inList = false;
    }
    if (trimmed.length > 0) {
      currentParagraph.push(trimmed);
    } else if (currentParagraph.length > 0) {
      sections.push({ type: 'paragraph', content: currentParagraph.join(' ') });
      currentParagraph = [];
    }
  }

  // Flush remaining content
  if (currentParagraph.length > 0) {
    sections.push({ type: 'paragraph', content: currentParagraph.join(' ') });
  }
  if (currentList.length > 0) {
    sections.push({ type: 'list', content: '', items: currentList });
  }

  return sections;
}

function extractKeyPhrases(input: string): string[] {
  // Simple key phrase extraction based on word frequency
  const words = input.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
  const stopWords = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been', 'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'what', 'which', 'who', 'when', 'where', 'why', 'how', 'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just', 'also', 'now', 'here', 'there', 'then', 'once', 'if', 'because', 'about', 'into', 'through', 'during', 'before', 'after', 'above', 'below', 'between', 'under', 'again', 'further', 'while', 'being', 'having', 'doing', 'your', 'our', 'their', 'its', 'his', 'her', 'my']);

  const wordFreq = new Map<string, number>();
  for (const word of words) {
    if (word.length > 3 && !stopWords.has(word)) {
      wordFreq.set(word, (wordFreq.get(word) || 0) + 1);
    }
  }

  // Get top frequent words as key phrases
  const sorted = Array.from(wordFreq.entries())
    .filter(([_, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([word]) => word);

  return sorted;
}

function extractTopics(input: string): string[] {
  // Find capitalized words/phrases that might be topics
  const topicMatches = input.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/g) || [];
  const topicFreq = new Map<string, number>();

  for (const topic of topicMatches) {
    if (topic.length > 2) {
      topicFreq.set(topic, (topicFreq.get(topic) || 0) + 1);
    }
  }

  return Array.from(topicFreq.entries())
    .filter(([_, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([topic]) => topic);
}

function generateTitle(sections: ContentSection[], input: string): string {
  // Use first heading if available
  const firstHeading = sections.find(s => s.type === 'heading');
  if (firstHeading) {
    return firstHeading.content;
  }

  // Otherwise use first sentence
  const firstSentence = input.match(/^[^.!?]+[.!?]/);
  if (firstSentence && firstSentence[0].length < 100) {
    return firstSentence[0].replace(/[.!?]$/, '');
  }

  // Fallback to first N words
  const words = input.split(/\s+/).slice(0, 8);
  return words.join(' ') + '...';
}

function generateExcerpt(sections: ContentSection[], input: string): string {
  // Use first paragraph
  const firstParagraph = sections.find(s => s.type === 'paragraph');
  if (firstParagraph) {
    const excerpt = firstParagraph.content.slice(0, 200);
    return excerpt.length < firstParagraph.content.length ? excerpt + '...' : excerpt;
  }

  // Fallback to first 200 chars
  return input.slice(0, 200).replace(/\s+/g, ' ').trim() + '...';
}

interface BlockPlanType {
  block_name: string;
  content?: string;
  attributes?: Record<string, unknown>;
  inner_blocks?: BlockPlanType[];
}

function generateBlockPlan(input: string, analysis: ContentAnalysisResult): BlockPlanType[] {
  const blocks: BlockPlanType[] = [];

  for (const section of analysis.sections) {
    switch (section.type) {
      case 'heading':
        blocks.push({
          block_name: 'core/heading',
          content: section.content,
          attributes: { level: section.level || 2 },
        });
        break;

      case 'paragraph':
        blocks.push({
          block_name: 'core/paragraph',
          content: section.content,
        });
        break;

      case 'list':
        if (section.items && section.items.length > 0) {
          blocks.push({
            block_name: 'core/list',
            attributes: { ordered: false },
            inner_blocks: section.items.map(item => ({
              block_name: 'core/list-item',
              content: item,
            })),
          });
        }
        break;

      case 'quote':
        blocks.push({
          block_name: 'core/quote',
          content: section.content,
        });
        break;

      case 'code':
        blocks.push({
          block_name: 'core/code',
          content: section.content,
        });
        break;
    }
  }

  return blocks;
}

function blocksToGutenbergHtml(blocks: BlockPlanType[]): string {
  const htmlParts: string[] = [];

  for (const block of blocks) {
    switch (block.block_name) {
      case 'core/heading': {
        const level = (block.attributes?.level as number) || 2;
        htmlParts.push(`<!-- wp:heading {"level":${level}} -->`);
        htmlParts.push(`<h${level}>${escapeHtml(block.content || '')}</h${level}>`);
        htmlParts.push(`<!-- /wp:heading -->`);
        break;
      }

      case 'core/paragraph':
        htmlParts.push(`<!-- wp:paragraph -->`);
        htmlParts.push(`<p>${escapeHtml(block.content || '')}</p>`);
        htmlParts.push(`<!-- /wp:paragraph -->`);
        break;

      case 'core/list': {
        const ordered = block.attributes?.ordered as boolean;
        const tag = ordered ? 'ol' : 'ul';
        htmlParts.push(`<!-- wp:list ${ordered ? '{"ordered":true}' : ''} -->`);
        htmlParts.push(`<${tag}>`);
        if (block.inner_blocks) {
          for (const item of block.inner_blocks) {
            htmlParts.push(`<!-- wp:list-item -->`);
            htmlParts.push(`<li>${escapeHtml(item.content || '')}</li>`);
            htmlParts.push(`<!-- /wp:list-item -->`);
          }
        }
        htmlParts.push(`</${tag}>`);
        htmlParts.push(`<!-- /wp:list -->`);
        break;
      }

      case 'core/quote':
        htmlParts.push(`<!-- wp:quote -->`);
        htmlParts.push(`<blockquote class="wp-block-quote"><p>${escapeHtml(block.content || '')}</p></blockquote>`);
        htmlParts.push(`<!-- /wp:quote -->`);
        break;

      case 'core/code':
        htmlParts.push(`<!-- wp:code -->`);
        htmlParts.push(`<pre class="wp-block-code"><code>${escapeHtml(block.content || '')}</code></pre>`);
        htmlParts.push(`<!-- /wp:code -->`);
        break;
    }
  }

  return htmlParts.join('\n\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim()
    .slice(0, 50);
}

function extractTaxonomySuggestions(analysis: ContentAnalysisResult): {
  categories?: Array<{ term_name: string; is_new: boolean; confidence: 'high' | 'medium' | 'low'; reasoning: string }>;
  tags?: Array<{ term_name: string; is_new: boolean; confidence: 'high' | 'medium' | 'low'; reasoning: string }>;
} {
  const taxonomies: {
    categories?: Array<{ term_name: string; is_new: boolean; confidence: 'high' | 'medium' | 'low'; reasoning: string }>;
    tags?: Array<{ term_name: string; is_new: boolean; confidence: 'high' | 'medium' | 'low'; reasoning: string }>;
  } = {};

  // Suggest categories from detected topics
  if (analysis.detected_topics.length > 0) {
    taxonomies.categories = analysis.detected_topics.slice(0, 3).map(topic => ({
      term_name: topic,
      is_new: true, // Assume new since we don't have WP context
      confidence: 'medium' as const,
      reasoning: 'Detected as a prominent topic in the content',
    }));
  }

  // Suggest tags from key phrases
  if (analysis.key_phrases.length > 0) {
    taxonomies.tags = analysis.key_phrases.slice(0, 8).map(phrase => ({
      term_name: phrase,
      is_new: true,
      confidence: 'medium' as const,
      reasoning: 'Frequently occurring term in the content',
    }));
  }

  return taxonomies;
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
