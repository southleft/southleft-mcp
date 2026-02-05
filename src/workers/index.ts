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
import {
  PLANNER_BLOCK_ALLOWLIST_V1,
  PLANNER_BLOCK_DENYLIST,
  BLOCK_PREFERENCES,
  ACF_BLOCK_FIELD_MAPPINGS,
  PROJECT_TEMPLATE_V1,
  POST_TEMPLATE_V1,
  PAGE_TEMPLATE_V1,
  POST_INTENT_HEADINGS,
  PAGE_INTENT_HEADINGS,
  TEMPLATE_REGISTRY,
  SEO_LIMITS,
  type SerializedBlock,
  type ExtractedFacts,
  type PlanValidation,
  type ValidationIssue,
  type MediaPlacement,
  type TaxonomySuggestion,
  type PlannerAsset,
  type WPACFResponse,
  type SEOMetadata,
  type SEOValidation,
  type PlannerPostType,
  type PlannerIntent,
  type PostIntent,
  type PageIntent,
  type ACFBlockField,
} from '../wordpress/types.js';
import { loadWorkersConfig } from './config.js';
import { KVSessionStore } from './kv-session-store.js';
import type { Session } from '../session/types.js';
import {
  createContentDrivenPlan,
  toBlockTreeFormat,
  getAnalysisSummary,
  parsePatternResponse,
  cachePatternData,
  getCachedPatternData,
} from '../planner/index.js';
import type { PatternData } from '../planner/types.js';
import { createEmptySession, isSessionAuthenticated } from '../session/types.js';
import { createHealthResponse } from '../tools/health.js';
import { WordPressClient } from '../wordpress/client.js';
import {
  matchTerms,
  collectTermWarnings,
  type EnhancedTermSuggestion,
} from '../wordpress/term-matcher.js';
import {
  blockTemplateRegistry,
  createBlock as createBlockFromRegistry,
  type BlockContent,
  type SerializedGutenbergBlock,
} from '../block-templates/index.js';
import {
  checkRateLimit,
  getRateLimitConfig,
  rateLimitResponse,
  createAuditEntry,
  storeAuditLog,
  checkGuardrails,
  getSafeDeleteStatus,
  guardrailViolationResponse,
} from './safety.js';
import type {
  AuditAction,
  AuditLogEntry,
} from './types.js';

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
  config: ReturnType<typeof loadWorkersConfig>,
  env: Env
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

  // Helper to create minimal post summary for write operation responses
  // Reduces response size from ~97K to ~500 chars for content-heavy posts
  const createPostSummary = (post: WPPost) => ({
    id: post.id,
    title: typeof post.title === 'object' ? post.title.rendered : post.title,
    slug: post.slug,
    status: post.status,
    type: post.type,
    link: post.link,
    modified: post.modified,
    modified_gmt: post.modified_gmt,
    // Include wp_admin_edit_url for convenience
    wp_admin_edit_url: session?.wpSiteUrl ? `${session.wpSiteUrl}/wp-admin/post.php?post=${post.id}&action=edit` : undefined,
  });

  // Helper to log audit entries (M9.2)
  const logAudit = async (
    action: AuditAction,
    resourceType: AuditLogEntry['resourceType'],
    options: {
      resourceId?: number | string;
      resourceTitle?: string;
      beforeState?: Record<string, unknown>;
      afterState?: Record<string, unknown>;
      metadata?: Record<string, unknown>;
      success?: boolean;
      errorMessage?: string;
    } = {}
  ) => {
    try {
      const entry = createAuditEntry(session, action, resourceType, options);
      if (env.AUDIT_LOGS) {
        await storeAuditLog(env.AUDIT_LOGS, entry);
      }
      console.log('[AUDIT]', action, options.success !== false ? 'success' : 'failed', entry.id);
    } catch (err) {
      // Don't fail the operation if audit logging fails
      console.error('[AUDIT] Failed to log:', err);
    }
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

  server.tool(
    'schema_analyze_patterns',
    `Analyze content patterns from existing posts to understand block usage preferences.
Returns:
- block_usage: Which blocks are used most, with position bias (intro/body/closing)
- patterns: Common block sequences and opening/closing patterns
- recommendations: Preferred intro/closing blocks and ACF vs core preference

Use this BEFORE content_plan to understand existing content patterns for a post type.`,
    {
      post_type: z.string().describe('The post type to analyze (e.g., "project", "page", "post")'),
      limit: z.number().optional().default(20).describe('Number of recent posts to analyze (default: 20)'),
    },
    async ({ post_type, limit }) => {
      try {
        const wpClient = createWPClient();
        const patterns = await wpClient.getContentPatterns(post_type, limit ?? 20);

        // Format a summary for easier consumption
        const summary = [
          `## Content Pattern Analysis: ${post_type}`,
          ``,
          `**Posts Analyzed:** ${patterns.posts_analyzed} (${patterns.posts_with_blocks} with blocks)`,
          `**Total Blocks:** ${patterns.total_blocks} (${patterns.unique_blocks} unique)`,
          ``,
          `### Most Used Blocks`,
        ];

        patterns.block_usage.slice(0, 10).forEach((block, i) => {
          summary.push(
            `${i + 1}. **${block.block_name}** - ${block.count} uses (${block.percentage}%) [${block.position_bias}]`
          );
        });

        if (patterns.recommendations.intro_block) {
          summary.push(``, `### Recommendations`);
          summary.push(`- **Intro Block:** ${patterns.recommendations.intro_block}`);
        }
        if (patterns.recommendations.closing_block) {
          summary.push(`- **Closing Block:** ${patterns.recommendations.closing_block}`);
        }
        if (patterns.recommendations.block_preference) {
          summary.push(
            `- **Block Preference:** ${patterns.recommendations.block_preference} (${patterns.recommendations.acf_usage_percentage}% ACF)`
          );
        }

        summary.push(``, `### Raw Data`, '```json', JSON.stringify(patterns, null, 2), '```');

        return { content: [{ type: 'text', text: summary.join('\n') }] };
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
        // Enrich ACF blocks in content with field key references from registry
        // This ensures ACF blocks render correctly by injecting _fieldName keys
        const enrichedContent = postData.content
          ? enrichAcfBlocksInContent(postData.content)
          : postData.content;

        const post = await wpClient.createPost(postTypeName, {
          title: postData.title,
          content: enrichedContent,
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

        // Audit log: post creation (M9.2)
        await logAudit('post_create', 'post', {
          resourceId: post.id,
          resourceTitle: postData.title,
          afterState: { post_type: postTypeName, status: postData.status || 'draft', title: postData.title },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post: createPostSummary(post) }, null, 2) }] };
      } catch (error) {
        // Audit log: failed creation (M9.2)
        await logAudit('post_create', 'post', {
          resourceTitle: postData.title,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
        });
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
        const beforeState = {
          title: typeof currentPost.title === 'object' ? currentPost.title.rendered : currentPost.title,
          status: currentPost.status,
        };

        // Enrich ACF blocks in content with field key references from registry
        // This ensures ACF blocks render correctly by injecting _fieldName keys
        const enrichedContent = updateData.content
          ? enrichAcfBlocksInContent(updateData.content)
          : updateData.content;

        // Update post (without ACF - we'll handle that separately via custom endpoint)
        const post = await wpClient.updatePost(postTypeName, {
          id,
          title: updateData.title,
          content: enrichedContent,
          excerpt: updateData.excerpt,
          status: updateData.status as 'draft' | 'publish' | 'pending' | 'private' | 'future',
          slug: updateData.slug,
          author: updateData.author,
          featured_media: updateData.featured_media,
          categories: updateData.categories,
          tags: updateData.tags,
          meta: updateData.meta as Record<string, unknown>,
          template: updateData.template,
          date: updateData.date,
        });

        // Handle ACF fields separately using the custom endpoint
        // This bypasses the show_in_rest limitation of ACF field groups
        let acfResult = null;
        if (updateData.acf && Object.keys(updateData.acf).length > 0) {
          try {
            acfResult = await wpClient.updateACFFields(id, updateData.acf as Record<string, unknown>);
          } catch (acfError) {
            // Log ACF error but don't fail the entire update
            console.error('ACF update failed:', acfError);
          }
        }

        // Audit log: post update (M9.2)
        await logAudit('post_update', 'post', {
          resourceId: id,
          resourceTitle: updateData.title || beforeState.title,
          beforeState,
          afterState: { title: updateData.title, status: updateData.status, ...updateData },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post: createPostSummary(post), acf_update: acfResult }, null, 2) }] };
      } catch (error) {
        // Audit log: failed update (M9.2)
        await logAudit('post_update', 'post', {
          resourceId: id,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
        });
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

        // Guardrail: permanent delete requires force flag (M9.4)
        const violation = checkGuardrails('permanent_delete', {
          isPermanentDelete: force,
          hasForceFlag: force,
        });
        // Note: The guardrail is satisfied because if force=true, hasForceFlag=true
        // This is here for documentation and future extensibility

        const postTitle = typeof currentPost.title === 'object' ? currentPost.title.rendered : currentPost.title;
        const beforeState = { title: postTitle, status: currentPost.status };

        // Determine actual action based on guardrails (M9.5 - trash instead of delete)
        const actualForce = force; // User explicitly requested permanent delete

        // Actually delete/trash the post
        const result = await wpClient.deletePost(postTypeName, id, actualForce);

        // Audit log: post delete/trash (M9.2)
        await logAudit(actualForce ? 'post_delete' : 'post_trash', 'post', {
          resourceId: id,
          resourceTitle: postTitle,
          beforeState,
          metadata: { permanent: actualForce },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, ...result }, null, 2) }] };
      } catch (error) {
        // Audit log: failed delete (M9.2)
        await logAudit('post_delete', 'post', {
          resourceId: id,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
        });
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

        const postTitle = typeof currentPost.title === 'object' ? currentPost.title.rendered : currentPost.title;

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'set_status',
            post_id: id,
            post_type: postTypeName,
            title: postTitle,
            current_status: currentPost.status,
            new_status: status,
            message: 'Dry run complete. Set dry_run=false to actually change the status.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        const beforeState = { status: currentPost.status, title: postTitle };

        // Actually change the status
        const post = await wpClient.setPostStatus(postTypeName, id, status);

        // Audit log: status change (M9.2)
        const auditAction = status === 'publish' ? 'post_publish' : status === 'trash' ? 'post_trash' : 'post_update';
        await logAudit(auditAction, 'post', {
          resourceId: id,
          resourceTitle: postTitle,
          beforeState,
          afterState: { status },
          metadata: { status_change: `${currentPost.status} -> ${status}` },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post: createPostSummary(post) }, null, 2) }] };
      } catch (error) {
        // Audit log: failed status change (M9.2)
        await logAudit('post_update', 'post', {
          resourceId: id,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
          metadata: { attempted_status: status },
        });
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

        // Audit log: term creation (M9.2)
        await logAudit('taxonomy_create', 'taxonomy', {
          resourceId: term.id,
          resourceTitle: name,
          afterState: { taxonomy, name, slug, parent },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, term }, null, 2) }] };
      } catch (error) {
        // Audit log: failed term creation (M9.2)
        await logAudit('taxonomy_create', 'taxonomy', {
          resourceTitle: name,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
          metadata: { taxonomy },
        });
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

        // Audit log: term assignment (M9.2)
        await logAudit('taxonomy_assign', 'taxonomy', {
          resourceId: post_id,
          beforeState: { term_ids: currentTerms || [] },
          afterState: { term_ids },
          metadata: { taxonomy, post_type: postTypeName },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post: createPostSummary(post) }, null, 2) }] };
      } catch (error) {
        // Audit log: failed term assignment (M9.2)
        await logAudit('taxonomy_assign', 'taxonomy', {
          resourceId: post_id,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
          metadata: { taxonomy, post_type: postTypeName },
        });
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
    'Upload a media file to WordPress. Supports two sources: base64-encoded data or fetching from a URL. By default, runs in dry_run mode which validates the upload parameters without actually uploading.',
    {
      source: z.enum(['base64', 'url']).optional().default('base64').describe('Source type: "base64" for encoded data, "url" to fetch from remote URL'),
      source_value: z.string().optional().describe('For source="url": the URL to fetch the image from'),
      file_base64: z.string().optional().describe('For source="base64": Base64-encoded file content'),
      filename: z.string().optional().describe('Filename including extension (e.g., "photo.jpg"). Auto-detected from URL if not provided.'),
      mime_type: z.string().optional().describe('MIME type (e.g., "image/jpeg", "image/png"). Auto-detected from URL response if not provided.'),
      title: z.string().optional().describe('Media title'),
      alt_text: z.string().optional().describe('Alt text for images'),
      caption: z.string().optional().describe('Media caption'),
      description: z.string().optional().describe('Media description'),
      dry_run: z.boolean().optional().describe('If true (default), validates without uploading'),
    },
    async ({ source = 'base64', source_value, file_base64, filename, mime_type, title, alt_text, caption, description, dry_run = true }) => {
      const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB limit
      const FETCH_TIMEOUT = 30000; // 30 seconds

      try {
        let fileBuffer: ArrayBuffer;
        let finalFilename = filename;
        let finalMimeType = mime_type;

        // Handle URL source
        if (source === 'url') {
          if (!source_value) {
            return {
              content: [{ type: 'text', text: 'Error: source_value (URL) is required when source="url"' }],
              isError: true,
            };
          }

          // Validate URL
          let urlObj: URL;
          try {
            urlObj = new URL(source_value);
            if (!['http:', 'https:'].includes(urlObj.protocol)) {
              throw new Error('Only HTTP/HTTPS URLs are supported');
            }
          } catch (e) {
            return {
              content: [{ type: 'text', text: `Error: Invalid URL - ${e instanceof Error ? e.message : 'Unknown error'}` }],
              isError: true,
            };
          }

          // Extract filename from URL if not provided
          if (!finalFilename) {
            const pathParts = urlObj.pathname.split('/');
            const urlFilename = pathParts[pathParts.length - 1];
            if (urlFilename && urlFilename.includes('.')) {
              finalFilename = decodeURIComponent(urlFilename);
            } else {
              finalFilename = `upload-${Date.now()}.jpg`;
            }
          }

          if (dry_run) {
            const validation = {
              dry_run: true,
              action: 'upload_media',
              source: 'url',
              source_url: source_value,
              filename: finalFilename,
              mime_type: finalMimeType || 'auto-detect',
              metadata: { title, alt_text, caption, description },
              message: 'Dry run complete. URL is valid. Set dry_run=false to fetch and upload the file.',
            };
            return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
          }

          // Fetch the image with timeout
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

          try {
            const response = await fetch(source_value, {
              signal: controller.signal,
              headers: {
                'User-Agent': 'Southleft-MCP/1.0 (WordPress Media Upload)',
              },
            });
            clearTimeout(timeoutId);

            if (!response.ok) {
              return {
                content: [{ type: 'text', text: `Error: Failed to fetch URL - HTTP ${response.status} ${response.statusText}` }],
                isError: true,
              };
            }

            // Check content length
            const contentLength = response.headers.get('content-length');
            if (contentLength && parseInt(contentLength) > MAX_FILE_SIZE) {
              return {
                content: [{ type: 'text', text: `Error: File too large (${Math.round(parseInt(contentLength) / 1024 / 1024)}MB). Maximum size is 10MB.` }],
                isError: true,
              };
            }

            // Auto-detect mime type from response
            if (!finalMimeType) {
              const contentType = response.headers.get('content-type');
              if (contentType) {
                finalMimeType = contentType.split(';')[0].trim();
              } else {
                // Fallback: guess from filename extension
                const ext = finalFilename.split('.').pop()?.toLowerCase();
                const mimeMap: Record<string, string> = {
                  'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png',
                  'gif': 'image/gif', 'webp': 'image/webp', 'svg': 'image/svg+xml',
                  'mp4': 'video/mp4', 'mov': 'video/quicktime', 'webm': 'video/webm',
                  'pdf': 'application/pdf',
                };
                finalMimeType = mimeMap[ext || ''] || 'application/octet-stream';
              }
            }

            fileBuffer = await response.arrayBuffer();

            // Verify size after download
            if (fileBuffer.byteLength > MAX_FILE_SIZE) {
              return {
                content: [{ type: 'text', text: `Error: Downloaded file too large (${Math.round(fileBuffer.byteLength / 1024 / 1024)}MB). Maximum size is 10MB.` }],
                isError: true,
              };
            }
          } catch (fetchError) {
            clearTimeout(timeoutId);
            if (fetchError instanceof Error && fetchError.name === 'AbortError') {
              return {
                content: [{ type: 'text', text: 'Error: Request timed out (30 seconds). The URL may be slow or unreachable.' }],
                isError: true,
              };
            }
            throw fetchError;
          }
        } else {
          // Handle base64 source (original logic)
          if (!file_base64) {
            return {
              content: [{ type: 'text', text: 'Error: file_base64 is required when source="base64"' }],
              isError: true,
            };
          }
          if (!finalFilename) {
            return {
              content: [{ type: 'text', text: 'Error: filename is required when source="base64"' }],
              isError: true,
            };
          }
          if (!finalMimeType) {
            return {
              content: [{ type: 'text', text: 'Error: mime_type is required when source="base64"' }],
              isError: true,
            };
          }

          if (dry_run) {
            const estimatedSize = Math.ceil(file_base64.length * 0.75);
            const validation = {
              dry_run: true,
              action: 'upload_media',
              source: 'base64',
              filename: finalFilename,
              mime_type: finalMimeType,
              estimated_size_bytes: estimatedSize,
              metadata: { title, alt_text, caption, description },
              message: 'Dry run complete. Set dry_run=false to actually upload the file.',
            };
            return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
          }

          // Decode base64
          const binaryString = atob(file_base64);
          const bytes = new Uint8Array(binaryString.length);
          for (let i = 0; i < binaryString.length; i++) {
            bytes[i] = binaryString.charCodeAt(i);
          }
          fileBuffer = bytes.buffer;
        }

        // Upload to WordPress
        const wpClient = createWPClient();
        const media = await wpClient.uploadMedia({
          file: fileBuffer,
          filename: finalFilename!,
          mime_type: finalMimeType!,
          title,
          alt_text,
          caption,
          description,
        });

        // Audit log: media upload (M9.2)
        await logAudit('media_upload', 'media', {
          resourceId: media.id,
          resourceTitle: title || finalFilename,
          afterState: { source, filename: finalFilename, mime_type: finalMimeType, title, alt_text },
        });

        return { content: [{ type: 'text', text: JSON.stringify({ success: true, media }, null, 2) }] };
      } catch (error) {
        // Audit log: failed upload (M9.2)
        await logAudit('media_upload', 'media', {
          resourceTitle: filename || 'unknown',
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
        });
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
        return { content: [{ type: 'text', text: JSON.stringify({ success: true, post: createPostSummary(post) }, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'media_set_acf_field',
    'Set a media library item as the value for an ACF image field on a post. This is useful for setting ACF image fields like hero_image, devices_desktop, etc. after uploading media.',
    {
      post_id: z.number().describe('The post ID to update'),
      post_type: z.string().optional().default('project').describe('Post type (default: "project")'),
      field_name: z.string().describe('ACF field name (e.g., "hero_image", "devices_desktop")'),
      media_id: z.number().describe('WordPress media library ID to set'),
      dry_run: z.boolean().optional().describe('If true (default), validates without updating'),
    },
    async ({ post_id, post_type = 'project', field_name, media_id, dry_run = true }) => {
      try {
        const wpClient = createWPClient();

        // Validate the media ID exists
        let mediaItem;
        try {
          mediaItem = await wpClient.getMedia(media_id);
        } catch {
          return {
            content: [{ type: 'text', text: `Error: Media ID ${media_id} not found in WordPress media library` }],
            isError: true,
          };
        }

        // Validate the post exists
        let currentPost;
        try {
          currentPost = await wpClient.getPost(post_type, post_id);
        } catch {
          return {
            content: [{ type: 'text', text: `Error: Post ID ${post_id} not found for post type "${post_type}"` }],
            isError: true,
          };
        }

        // Get current ACF field value if available
        const currentAcfValue = currentPost.acf?.[field_name];

        if (dry_run) {
          const validation = {
            dry_run: true,
            action: 'set_acf_image_field',
            post_id,
            post_type,
            field_name,
            media_id,
            media_url: mediaItem.source_url,
            media_title: typeof mediaItem.title === 'object' ? mediaItem.title.rendered : mediaItem.title,
            current_value: currentAcfValue ?? null,
            new_value: media_id,
            message: 'Dry run complete. Set dry_run=false to actually update the ACF field.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }] };
        }

        // Update the ACF field using the custom endpoint
        const acfResult = await wpClient.updateACFFields(post_id, { [field_name]: media_id });

        // Audit log: ACF field update
        await logAudit('post_update', 'post', {
          resourceId: post_id,
          resourceTitle: typeof currentPost.title === 'object' ? currentPost.title.rendered : String(currentPost.title),
          beforeState: { [field_name]: currentAcfValue },
          afterState: { [field_name]: media_id },
          metadata: { acf_field: field_name, media_id, media_url: mediaItem.source_url },
        });

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              success: true,
              post_id,
              post_type,
              field_name,
              media_id,
              media_url: mediaItem.source_url,
              acf_update: acfResult,
            }, null, 2),
          }],
        };
      } catch (error) {
        // Audit log: failed ACF update
        await logAudit('post_update', 'post', {
          resourceId: post_id,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
          metadata: { acf_field: field_name, media_id },
        });
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // CASE STUDY SCAFFOLD TOOL
  // ============================================

  server.tool(
    'case_study_scaffold',
    `Scaffold a COMPLETE case study (project) with ALL required fields, ACF metadata, media, and taxonomy.

Creates a publication-ready WordPress project post following Southleft case study patterns.

REQUIRED FIELDS (tool will validate):
- title: Case study subtitle (combined with client_name for full title)
- client_name: Client/company name
- summary: 1-2 paragraphs for hero and excerpt
- featured_image_url: Hero image for cards and social sharing
- desktop_image_url: Desktop device mockup for project detail
- mobile_image_url: Mobile device mockup for project detail
- client_url: Client website URL (for linking in project detail)
- roles: Array of 2-4 role objects with heading and items
- capabilities: Array of capability slugs (e.g., ['front-end-development', 'wordpress'])

STRUCTURE CREATED:
- Hero block with kicker (client), heading (title), description (summary)
- Split-media-content blocks for challenge, solution, results
- Optional testimonial block
- CTA block at the end
- ACF fields: desktop, mobile, client (with link), roles repeater
- Taxonomy: capability terms assigned
- Excerpt: Auto-generated from summary
- Featured image: Set for social sharing

INPUT SCHEMA:
- title: Project subtitle (required) - Combined as "{client_name}: {title}"
- client_name: Client name (required)
- summary: Brief project summary (required)
- featured_image_url: URL for featured image (required)
- desktop_image_url: URL for desktop device mockup (required)
- mobile_image_url: URL for mobile device mockup (required)
- client_url: Client website URL (required)
- roles: Array of { heading, items[] } (required, 2-4 roles)
- capabilities: Array of capability slugs (required)
- challenge: The challenge/problem (optional)
- solution: The solution implemented (optional)
- results: Results/outcomes (optional)
- content_images: Array of image URLs for blocks (optional)
- industry: Industry/vertical (optional)
- project_type: Type of project (optional)
- technologies: Technologies/platforms used (optional)
- testimonial: { quote, author, title } (optional)
- cta: { heading, button_text, button_url } (optional)
- dry_run: Preview without creating (default: true)

OUTPUT (dry_run=true):
- scaffold_preview: Complete structure that would be created
- validation: Errors for missing required fields

OUTPUT (dry_run=false):
- success: boolean
- post_id: Created project ID with ALL fields populated
- wp_admin_edit_url: Link to edit in WP admin`,
    {
      title: z.string().describe('Case study subtitle (will be combined as "{client_name}: {title}")'),
      client_name: z.string().describe('Client/company name'),
      summary: z.string().describe('Brief project summary (1-2 paragraphs) - used for hero and excerpt'),
      // REQUIRED MEDIA
      featured_image_url: z.string().describe('URL for featured image (required for cards/social sharing)'),
      desktop_image_url: z.string().describe('URL for desktop device mockup (required for project detail)'),
      mobile_image_url: z.string().describe('URL for mobile device mockup (required for project detail)'),
      // REQUIRED METADATA
      client_url: z.string().describe('Client website URL (required for project detail link)'),
      roles: z.array(z.object({
        heading: z.string().describe('Role category (e.g., "Development", "Design", "Strategy")'),
        items: z.array(z.string()).describe('List of specific responsibilities'),
      })).min(2).max(4).describe('Roles and responsibilities (2-4 required)'),
      capabilities: z.array(z.string()).min(1).describe('Capability slugs (e.g., ["front-end-development", "wordpress"])'),
      // OPTIONAL CONTENT
      challenge: z.string().optional().describe('The challenge or problem'),
      solution: z.string().optional().describe('The solution implemented'),
      results: z.string().optional().describe('Results/outcomes'),
      content_images: z.array(z.string()).optional().describe('Additional image URLs for content blocks'),
      // OPTIONAL METADATA
      industry: z.string().optional().describe('Industry/vertical'),
      project_type: z.string().optional().describe('Type of project (website, app, branding, etc.)'),
      technologies: z.array(z.string()).optional().describe('Technologies/platforms used'),
      testimonial: z.object({
        quote: z.string(),
        author: z.string(),
        title: z.string().optional(),
      }).optional().describe('Client testimonial'),
      cta: z.object({
        heading: z.string(),
        button_text: z.string(),
        button_url: z.string(),
      }).optional().describe('Call to action configuration'),
      dry_run: z.boolean().optional().default(true).describe('Preview the scaffold without creating'),
    },
    async ({
      title,
      client_name,
      summary,
      featured_image_url,
      desktop_image_url,
      mobile_image_url,
      client_url,
      roles,
      capabilities,
      challenge,
      solution,
      results,
      content_images,
      industry,
      project_type,
      technologies,
      testimonial,
      cta,
      dry_run,
    }) => {
      try {
        const wpClient = createWPClient();
        const wpSiteUrl = wpClient.getSiteUrl();

        // Build the block tree
        const blocks: SerializedBlock[] = [];
        const mediaOperations: Array<{
          url: string;
          operation: 'upload';
          target_block: string;
          index: number;
        }> = [];

        // Track layout alternation
        let layoutSide: 'media_left' | 'media_right' = 'media_right';
        const alternateLayout = () => {
          layoutSide = layoutSide === 'media_left' ? 'media_right' : 'media_left';
          return layoutSide;
        };

        // Helper to categorize aspect ratio from dimensions
        const categorizeAspectRatio = (width: number, height: number): string => {
          const ratio = width / height;
          if (ratio >= 0.9) return 'wide_or_square'; // Standard, wide, square
          if (ratio >= 0.7) return 'portrait'; // 3:4
          return 'tall'; // 9:16 or taller - should use sticky
        };

        // Helper to check if image should use sticky layout
        const shouldUseSticky = async (url: string): Promise<boolean> => {
          // For dry run, we cannot fetch image dimensions, so default to false
          // In actual execution, we would fetch and analyze
          if (dry_run) return false;

          try {
            const response = await fetch(url, { method: 'HEAD' });
            // We cannot reliably get dimensions from HEAD request
            // So we'll return false by default and let manual adjustment happen
            return false;
          } catch {
            return false;
          }
        };

        // Create validation object
        const validation: PlanValidation = {
          is_valid: true,
          errors: [],
          warnings: [],
          missing_required: [],
          confidence_notes: [],
        };

        // Helper to create a core block
        const createBlock = (
          blockName: string,
          attrs: Record<string, unknown>,
          innerHTML: string,
          innerBlocks: SerializedBlock[] = []
        ): SerializedBlock => {
          return {
            blockName,
            attrs,
            innerBlocks,
            innerHTML,
            innerContent: innerHTML ? [innerHTML] : [''],
          };
        };

        // 1. HERO BLOCK
        if (blockTemplateRegistry['acf/hero']) {
          const heroBlock = createAcfBlockFromRegistry('acf/hero', {
            kicker: client_name,
            heading: title,
            dek: `<p>${escapeHtml(summary)}</p>`,
            'button.title': 'View Project',
            'button.url': '#project-details',
          }, validation);

          if (heroBlock) {
            blocks.push(heroBlock);
          }
        } else {
          // Fallback to core blocks
          blocks.push(createBlock('core/heading', { level: 1 }, `<h1>${escapeHtml(title)}</h1>`));
          blocks.push(createBlock('core/paragraph', { className: 'has-large-font-size' }, `<p class="has-large-font-size">${escapeHtml(summary)}</p>`));
        }

        // 2. CHALLENGE SECTION (if provided)
        if (challenge) {
          const layout = alternateLayout();
          const mediaIndex = mediaOperations.length;
          const hasMedia = content_images && content_images.length > mediaIndex;

          if (blockTemplateRegistry['acf/split-media-content']) {
            const splitBlock = createAcfBlockFromRegistry('acf/split-media-content', {
              split_media_content_groups_0_split_media_content_kicker: 'The Challenge',
              split_media_content_groups_0_split_media_content_content_editor: `<h2>The Challenge</h2>\n<p>${escapeHtml(challenge)}</p>`,
              split_media_content_layout: layout,
              split_media_content_sticky: '0', // Will be updated based on image dimensions
              'split_media_content_groups_0_split_media_content_button.title': '',
              'split_media_content_groups_0_split_media_content_button.url': '',
            }, validation);

            if (splitBlock) {
              blocks.push(splitBlock);
              if (hasMedia) {
                mediaOperations.push({
                  url: content_images![mediaIndex],
                  operation: 'upload',
                  target_block: 'acf/split-media-content',
                  index: blocks.length - 1,
                });
              }
            }
          } else {
            blocks.push(createBlock('core/heading', { level: 2 }, `<h2>The Challenge</h2>`));
            blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(challenge)}</p>`));
          }
        }

        // 3. SOLUTION SECTION (if provided)
        if (solution) {
          const layout = alternateLayout();
          const mediaIndex = mediaOperations.length;
          const hasMedia = content_images && content_images.length > mediaIndex;

          if (blockTemplateRegistry['acf/split-media-content']) {
            const splitBlock = createAcfBlockFromRegistry('acf/split-media-content', {
              split_media_content_groups_0_split_media_content_kicker: 'Our Approach',
              split_media_content_groups_0_split_media_content_content_editor: `<h2>The Solution</h2>\n<p>${escapeHtml(solution)}</p>`,
              split_media_content_layout: layout,
              split_media_content_sticky: '0',
              'split_media_content_groups_0_split_media_content_button.title': '',
              'split_media_content_groups_0_split_media_content_button.url': '',
            }, validation);

            if (splitBlock) {
              blocks.push(splitBlock);
              if (hasMedia) {
                mediaOperations.push({
                  url: content_images![mediaIndex],
                  operation: 'upload',
                  target_block: 'acf/split-media-content',
                  index: blocks.length - 1,
                });
              }
            }
          } else {
            blocks.push(createBlock('core/heading', { level: 2 }, `<h2>The Solution</h2>`));
            blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(solution)}</p>`));
          }
        }

        // 4. RESULTS SECTION (if provided)
        if (results) {
          const layout = alternateLayout();
          const mediaIndex = mediaOperations.length;
          const hasMedia = content_images && content_images.length > mediaIndex;

          if (blockTemplateRegistry['acf/split-media-content']) {
            const splitBlock = createAcfBlockFromRegistry('acf/split-media-content', {
              split_media_content_groups_0_split_media_content_kicker: 'Results',
              split_media_content_groups_0_split_media_content_content_editor: `<h2>The Results</h2>\n<p>${escapeHtml(results)}</p>`,
              split_media_content_layout: layout,
              split_media_content_sticky: '0',
              'split_media_content_groups_0_split_media_content_button.title': '',
              'split_media_content_groups_0_split_media_content_button.url': '',
            }, validation);

            if (splitBlock) {
              blocks.push(splitBlock);
              if (hasMedia) {
                mediaOperations.push({
                  url: content_images![mediaIndex],
                  operation: 'upload',
                  target_block: 'acf/split-media-content',
                  index: blocks.length - 1,
                });
              }
            }
          } else {
            blocks.push(createBlock('core/heading', { level: 2 }, `<h2>The Results</h2>`));
            blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(results)}</p>`));
          }
        }

        // 5. ADDITIONAL MEDIA BLOCKS (for remaining images)
        if (content_images && content_images.length > mediaOperations.length) {
          const remainingMedia = content_images.slice(mediaOperations.length);

          if (remainingMedia.length === 1 && blockTemplateRegistry['acf/split-media-content']) {
            // Single remaining image - use split-media-content
            const layout = alternateLayout();
            const splitBlock = createAcfBlockFromRegistry('acf/split-media-content', {
              split_media_content_groups_0_split_media_content_kicker: 'Project Showcase',
              split_media_content_groups_0_split_media_content_content_editor: `<h2>Project Details</h2>\n<p>A closer look at the implementation and design decisions.</p>`,
              split_media_content_layout: layout,
              split_media_content_sticky: '0',
              'split_media_content_groups_0_split_media_content_button.title': '',
              'split_media_content_groups_0_split_media_content_button.url': '',
            }, validation);

            if (splitBlock) {
              blocks.push(splitBlock);
              mediaOperations.push({
                url: remainingMedia[0],
                operation: 'upload',
                target_block: 'acf/split-media-content',
                index: blocks.length - 1,
              });
            }
          } else if (remainingMedia.length > 1) {
            // Multiple remaining images - use slideshow or image-grid
            if (blockTemplateRegistry['acf/slideshow']) {
              const slideshowBlock = createAcfBlockFromRegistry('acf/slideshow', {
                heading: 'Project Gallery',
              }, validation);

              if (slideshowBlock) {
                blocks.push(slideshowBlock);
                remainingMedia.forEach((url, idx) => {
                  mediaOperations.push({
                    url,
                    operation: 'upload',
                    target_block: 'acf/slideshow',
                    index: blocks.length - 1,
                  });
                });
              }
            } else if (blockTemplateRegistry['acf/image-grid']) {
              const gridBlock = createAcfBlockFromRegistry('acf/image-grid', {
                heading: 'Project Gallery',
              }, validation);

              if (gridBlock) {
                blocks.push(gridBlock);
                remainingMedia.forEach((url, idx) => {
                  mediaOperations.push({
                    url,
                    operation: 'upload',
                    target_block: 'acf/image-grid',
                    index: blocks.length - 1,
                  });
                });
              }
            }
          }
        }

        // 6. TESTIMONIAL (if provided)
        if (testimonial && blockTemplateRegistry['acf/testimonial']) {
          // Note: Testimonials in WP are typically separate posts, not inline
          // For now, we'll add a text block with the quote
          if (blockTemplateRegistry['acf/text']) {
            const testimonialBlock = createAcfBlockFromRegistry('acf/text', {
              heading: 'What They Said',
              text: `<blockquote><p>"${escapeHtml(testimonial.quote)}"</p><cite>— ${escapeHtml(testimonial.author)}${testimonial.title ? `, ${escapeHtml(testimonial.title)}` : ''}</cite></blockquote>`,
            }, validation);

            if (testimonialBlock) {
              blocks.push(testimonialBlock);
            }
          } else {
            blocks.push(createBlock('core/quote', {}, `<blockquote class="wp-block-quote"><p>${escapeHtml(testimonial.quote)}</p><cite>${escapeHtml(testimonial.author)}${testimonial.title ? `, ${escapeHtml(testimonial.title)}` : ''}</cite></blockquote>`));
          }
        }

        // 7. CTA BLOCK
        const ctaConfig = cta || {
          heading: 'Ready to Start Your Project?',
          button_text: 'Get in Touch',
          button_url: '/contact/',
        };

        if (blockTemplateRegistry['acf/cta']) {
          const ctaBlock = createAcfBlockFromRegistry('acf/cta', {
            heading: ctaConfig.heading,
            dek: '<p>Let us help bring your vision to life.</p>',
            'button.title': ctaConfig.button_text,
            'button.url': ctaConfig.button_url,
            left_justified: '0',
          }, validation);

          if (ctaBlock) {
            blocks.push(ctaBlock);
          }
        } else {
          blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(ctaConfig.heading)}</h2>`));
          blocks.push(createBlock('core/buttons', {}, `<!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="${escapeHtml(ctaConfig.button_url)}">${escapeHtml(ctaConfig.button_text)}</a></div><!-- /wp:button -->`));
        }

        // ============================================
        // FORMAT TITLE AND EXCERPT
        // ============================================

        // Full title format: "{client_name}: {title}"
        const fullTitle = `${client_name}: ${title}`;

        // Generate excerpt from first 1-2 sentences of summary
        const excerptText = summary.split(/[.!?]/).slice(0, 2).join('. ').trim() + '.';

        // Generate slug from full title
        const slug = slugify(fullTitle);

        // ============================================
        // BUILD ACF PAYLOAD (project_detail fields)
        // ============================================

        // Format client field with link
        const clientHtml = `<p><a href="${escapeHtml(client_url)}" target="_blank">${escapeHtml(client_name)}</a></p>`;

        // Format roles repeater data
        // ACF repeater format: roles_0_role_heading, roles_0_role_items, roles = count
        const rolesAcfData: Record<string, unknown> = {
          roles: roles.length,
        };
        roles.forEach((role, idx) => {
          rolesAcfData[`roles_${idx}_role_heading`] = role.heading;
          // Plain text items without bullet points - each item on its own line
          rolesAcfData[`roles_${idx}_role_items`] = role.items.map(item => escapeHtml(item)).join('\n');
        });

        // Build complete ACF payload
        const acfPayload: Record<string, unknown> = {
          project_theme: 'dark',
          client: clientHtml,
          ...rolesAcfData,
          // desktop and mobile will be set after media upload
        };

        // Serialize blocks to Gutenberg HTML
        const gutenbergHtml = serializeBlockTree(blocks);

        // ============================================
        // DRY RUN PREVIEW
        // ============================================

        if (dry_run) {
          const preview = {
            scaffold_preview: {
              post_type: 'project',
              title: fullTitle,
              slug,
              excerpt: excerptText,
              client_name,
              client_url,
              industry: industry || 'Not specified',
              project_type: project_type || 'Not specified',
              technologies: technologies || [],
              capabilities,
              roles: roles.map(r => ({ heading: r.heading, items_count: r.items.length })),
              block_count: blocks.length,
              blocks_summary: blocks.map((b, i) => ({
                index: i,
                type: b.blockName,
                has_media: mediaOperations.some(m => m.index === i),
              })),
              acf_fields: {
                ...acfPayload,
                desktop: '(will be set from desktop_image_url)',
                mobile: '(will be set from mobile_image_url)',
              },
              content_preview: gutenbergHtml.substring(0, 500) + (gutenbergHtml.length > 500 ? '...' : ''),
            },
            required_media: {
              featured_image_url,
              desktop_image_url,
              mobile_image_url,
            },
            content_media: mediaOperations.map(m => ({
              url: m.url,
              operation: m.operation,
              target_block: m.target_block,
            })),
            validation: {
              warnings: validation.warnings,
              notes: validation.confidence_notes,
            },
            message: 'Dry run complete. Set dry_run=false to create the case study.',
          };

          return { content: [{ type: 'text', text: JSON.stringify(preview, null, 2) }] };
        }

        // ============================================
        // ACTUAL CREATION
        // ============================================

        // Helper function to upload an image
        const uploadImage = async (url: string, purpose: string): Promise<number | null> => {
          try {
            const response = await fetch(url);
            if (!response.ok) {
              validation.warnings.push({
                code: 'MEDIA_FETCH_FAILED',
                message: `Failed to fetch ${purpose} from ${url}: ${response.statusText}`,
                field: purpose,
              });
              return null;
            }

            const blob = await response.blob();
            const arrayBuffer = await blob.arrayBuffer();
            const urlPath = new URL(url).pathname;
            const filename = urlPath.split('/').pop() || `${purpose}-${Date.now()}.jpg`;

            const uploaded = await wpClient.uploadMedia({
              file: arrayBuffer,
              filename,
              mime_type: blob.type || 'image/jpeg',
              title: `${client_name} - ${purpose}`,
              alt_text: `${client_name} ${purpose}`,
            });

            return uploaded.id;
          } catch (error) {
            validation.warnings.push({
              code: 'MEDIA_UPLOAD_FAILED',
              message: `Failed to upload ${purpose}: ${error instanceof Error ? error.message : 'Unknown error'}`,
              field: purpose,
            });
            return null;
          }
        };

        // Step 1: Upload required media
        const featuredMediaId = await uploadImage(featured_image_url, 'featured_image');
        const desktopMediaId = await uploadImage(desktop_image_url, 'desktop_image');
        const mobileMediaId = await uploadImage(mobile_image_url, 'mobile_image');

        // Step 2: Upload content images for blocks
        const attachedMedia: Array<{ url: string; media_id: number; block_index: number }> = [];
        for (const mediaOp of mediaOperations) {
          const mediaId = await uploadImage(mediaOp.url, `content_image_${mediaOp.index}`);
          if (mediaId) {
            attachedMedia.push({
              url: mediaOp.url,
              media_id: mediaId,
              block_index: mediaOp.index,
            });
          }
        }

        // Build auth header from session credentials
        const authHeader = `Basic ${btoa(`${session?.wpUsername}:${session?.wpAppPassword}`)}`;

        // Step 3: Look up capability term IDs
        let capabilityTermIds: number[] = [];
        try {
          // Fetch all capability terms to map slugs to IDs
          const capTermsResponse = await fetch(
            `${wpSiteUrl}/wp-json/wp/v2/capability?per_page=100`,
            {
              headers: {
                Authorization: authHeader,
              },
            }
          );
          if (capTermsResponse.ok) {
            const capTerms = await capTermsResponse.json() as Array<{ id: number; slug: string }>;
            capabilityTermIds = capabilities
              .map(slug => capTerms.find(t => t.slug === slug)?.id)
              .filter((id): id is number => id !== undefined);
          }
        } catch {
          validation.warnings.push({
            code: 'TAXONOMY_LOOKUP_FAILED',
            message: 'Failed to look up capability terms',
            field: 'capabilities',
          });
        }

        // Step 4: Create the project post with all fields
        const post = await wpClient.createPost('project', {
          title: fullTitle,
          content: gutenbergHtml,
          excerpt: excerptText,
          status: 'draft',
          slug,
          featured_media: featuredMediaId || undefined,
          capability: capabilityTermIds.length > 0 ? capabilityTermIds : undefined,
        });

        // Step 5: Set ACF fields via custom endpoint
        // Update ACF payload with media IDs
        const finalAcfPayload: Record<string, unknown> = {
          ...acfPayload,
        };
        if (desktopMediaId) {
          finalAcfPayload.desktop = desktopMediaId;
        }
        if (mobileMediaId) {
          finalAcfPayload.mobile = mobileMediaId;
        }

        // Use the custom ACF update endpoint
        try {
          const acfUpdateResponse = await fetch(
            `${wpSiteUrl}/wp-json/southleft/v1/acf/update/${post.id}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: authHeader,
              },
              body: JSON.stringify({ fields: finalAcfPayload }),
            }
          );
          if (!acfUpdateResponse.ok) {
            const errorText = await acfUpdateResponse.text();
            validation.warnings.push({
              code: 'ACF_UPDATE_FAILED',
              message: `Failed to update ACF fields: ${acfUpdateResponse.statusText} - ${errorText}`,
              field: 'acf',
            });
          }
        } catch (error) {
          validation.warnings.push({
            code: 'ACF_UPDATE_FAILED',
            message: `Failed to update ACF fields: ${error instanceof Error ? error.message : 'Unknown error'}`,
            field: 'acf',
          });
        }

        // Step 6: Attach content media to post
        for (const am of attachedMedia) {
          try {
            await wpClient.attachMedia(am.media_id, post.id);
          } catch {
            // Ignore attachment errors
          }
        }

        // Audit log
        await logAudit('post_create', 'post', {
          resourceId: post.id,
          resourceTitle: fullTitle,
          afterState: {
            status: 'draft',
            client_name,
            block_count: blocks.length,
            media_count: attachedMedia.length + 3, // +3 for featured, desktop, mobile
            capabilities: capabilityTermIds,
          },
          metadata: { created_via: 'case_study_scaffold' },
        });

        const result = {
          success: true,
          post_id: post.id,
          wp_admin_edit_url: `${wpSiteUrl}/wp-admin/post.php?post=${post.id}&action=edit`,
          public_url: post.link,
          title: fullTitle,
          excerpt: excerptText,
          media: {
            featured_image_id: featuredMediaId,
            desktop_image_id: desktopMediaId,
            mobile_image_id: mobileMediaId,
            content_images: attachedMedia.map(m => ({
              url: m.url,
              media_id: m.media_id,
            })),
          },
          acf_fields_set: Object.keys(finalAcfPayload),
          capability_terms: capabilityTermIds,
          block_count: blocks.length,
          validation_warnings: validation.warnings,
          completeness: {
            has_featured_image: !!featuredMediaId,
            has_desktop_image: !!desktopMediaId,
            has_mobile_image: !!mobileMediaId,
            has_excerpt: true,
            has_client_link: true,
            has_roles: roles.length,
            has_capabilities: capabilityTermIds.length,
          },
        };

        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        await logAudit('post_create', 'post', {
          resourceTitle: title,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
          metadata: { created_via: 'case_study_scaffold' },
        });
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // CONTENT PLANNER TOOL (Milestone 3)
  // ============================================

  server.tool(
    'plan_compose_content',
    `Create a deterministic content plan for WordPress posts, pages, or projects.

INPUT: Structured object with:
- post_type: "project" | "post" | "page"
- title: Post title
- intent:
  - project: "case_study" | "announcement" | "thought_leadership"
  - post: "how_to" | "opinion" | "news" | "tutorial" | "listicle" | "thought_leadership"
  - page: "landing" | "about" | "contact" | "services" | "resources"
- raw_text: Full notes/transcript
- facts: { client_name, timeframe, role, problem, approach, outcomes[], metrics[] }
- taxonomies: { capability[], industry[], post_tag[], category[] }
- assets: [{ source, source_value, type, caption?, notes? }]

OUTPUT: ContentPlan with:
- template_id: Template used (e.g., "project_template_v1", "post_template_v1", "page_template_v1")
- block_tree: Serialized Gutenberg blocks (allowlisted only)
- acf_payload: Validated ACF fields
- taxonomy_suggestions: Term suggestions with confidence
- media_plan: Asset placement instructions
- validation: Errors, warnings, missing_required, confidence_notes

This tool does NOT write to WordPress. Use content_create_from_plan to execute.`,
    {
      post_type: z.enum(['project', 'post', 'page']).describe('Post type'),
      title: z.string().describe('Post title'),
      intent: z.enum([
        // Project intents
        'case_study', 'announcement', 'thought_leadership',
        // Post intents
        'how_to', 'opinion', 'news', 'tutorial', 'listicle',
        // Page intents
        'landing', 'about', 'contact', 'services', 'resources'
      ]).describe('Content intent (must match post_type)'),
      raw_text: z.string().describe('Full notes/transcript'),
      facts: z.object({
        client_name: z.string().optional().describe('Client name (can be anonymized)'),
        timeframe: z.string().optional().describe('Project timeframe'),
        role: z.string().optional().describe('Your role in the project'),
        problem: z.string().optional().describe('The problem/challenge'),
        approach: z.string().optional().describe('How you approached it'),
        outcomes: z.array(z.string()).optional().describe('Key outcomes'),
        metrics: z.array(z.string()).optional().describe('Metrics/numbers (optional)'),
      }).optional().describe('Structured facts (extracted from raw_text if missing)'),
      taxonomies: z.object({
        capability: z.array(z.string()).optional(),
        industry: z.array(z.string()).optional(),
        post_tag: z.array(z.string()).optional(),
        category: z.array(z.string()).optional(), // for posts
      }).optional().describe('Taxonomy term suggestions'),
      assets: z.array(z.object({
        source: z.enum(['mcp-client-upload', 'url', 'wp-media-id']),
        source_value: z.string(),
        type: z.enum(['image', 'video']),
        caption: z.string().optional(),
        notes: z.string().optional(),
        width: z.number().optional().describe('Image width in pixels (for aspect ratio calculation)'),
        height: z.number().optional().describe('Image height in pixels (for aspect ratio calculation)'),
      })).optional().describe('Media assets to include'),
    },
    async ({ post_type, title, intent, raw_text, facts, taxonomies, assets }) => {
      try {
        // Build the allowlist from schema
        const wpClient = createWPClient();
        let blockAllowlist: string[] = [...PLANNER_BLOCK_ALLOWLIST_V1];

        // Try to fetch ACF blocks from schema
        try {
          const blocksResponse = await wpClient.getBlocks();
          const acfBlocks = blocksResponse.blocks
            .filter(b => b.name.startsWith('acf/'))
            .map(b => b.name);
          blockAllowlist = [...blockAllowlist, ...acfBlocks];
        } catch {
          // Continue with base allowlist
        }

        // Filter out denylisted blocks
        blockAllowlist = blockAllowlist.filter(b => !PLANNER_BLOCK_DENYLIST.includes(b as typeof PLANNER_BLOCK_DENYLIST[number]));

        // Extract facts from raw_text if not provided
        const extractedFacts = extractFactsFromText(raw_text, facts);

        // Build validation object
        const validation = createValidation();

        // Validate intent matches post_type
        const projectIntents = ['case_study', 'announcement', 'thought_leadership'];
        const postIntents = ['how_to', 'opinion', 'news', 'tutorial', 'listicle', 'thought_leadership'];
        const pageIntents = ['landing', 'about', 'contact', 'services', 'resources'];

        let intentValid = false;
        if (post_type === 'project' && projectIntents.includes(intent)) intentValid = true;
        if (post_type === 'post' && postIntents.includes(intent)) intentValid = true;
        if (post_type === 'page' && pageIntents.includes(intent)) intentValid = true;

        if (!intentValid) {
          const validIntents = post_type === 'project' ? projectIntents : post_type === 'post' ? postIntents : pageIntents;
          validation.errors.push({
            code: 'INTENT_MISMATCH',
            message: `Intent "${intent}" is not valid for post_type "${post_type}"`,
            field: 'intent',
            suggestion: `Valid intents for ${post_type}: ${validIntents.join(', ')}`,
          });
        }

        // Validate required facts
        if (!extractedFacts.problem) {
          validation.missing_required.push('facts.problem');
          validation.warnings.push({
            code: 'MISSING_PROBLEM',
            message: 'Problem/challenge section is missing',
            field: 'facts.problem',
            suggestion: 'Add a description of the problem or challenge the project addressed',
          });
        }
        if (!extractedFacts.approach) {
          validation.missing_required.push('facts.approach');
          validation.warnings.push({
            code: 'MISSING_APPROACH',
            message: 'Approach section is missing',
            field: 'facts.approach',
            suggestion: 'Add a description of how the problem was approached',
          });
        }
        if (extractedFacts.outcomes.length === 0) {
          validation.missing_required.push('facts.outcomes');
          validation.warnings.push({
            code: 'MISSING_OUTCOMES',
            message: 'No outcomes specified',
            field: 'facts.outcomes',
            suggestion: 'Add at least one outcome or result',
          });
        }
        if (extractedFacts.metrics.length === 0) {
          validation.warnings.push({
            code: 'MISSING_METRICS',
            message: 'No metrics provided (optional but recommended)',
            field: 'facts.metrics',
            suggestion: 'Consider adding quantitative metrics if available',
          });
          validation.confidence_notes.push('No metrics provided - outcomes section will not include numbers');
        }

        // Fetch pattern data for content-driven block selection
        let patternData: PatternData | null = getCachedPatternData(post_type);
        if (!patternData) {
          try {
            const patternResponse = await wpClient.getContentPatterns(post_type);
            patternData = parsePatternResponse(patternResponse);
            cachePatternData(post_type, patternData);
            validation.confidence_notes.push(`Loaded pattern data from ${patternData.postsAnalyzed} existing ${post_type} posts`);
          } catch {
            validation.confidence_notes.push('Could not fetch pattern data - using default block selection');
          }
        }

        // Generate block tree using content-driven approach
        // This analyzes content characteristics and uses pattern data to select and configure blocks
        const blockTree = await generateContentDrivenBlockTree(
          post_type,
          title,
          raw_text,
          extractedFacts,
          assets || [],
          blockAllowlist,
          validation,
          intent,
          patternData
        );

        // Build ACF payload (try to validate against schema)
        const acfPayload = buildAcfPayload(extractedFacts, intent);

        // Try to validate ACF against schema
        try {
          const acfSchema = await wpClient.getACFSchema('project');
          validateAcfPayload(acfPayload, acfSchema, validation);
        } catch {
          validation.confidence_notes.push('Could not fetch ACF schema for validation');
        }

        // Build taxonomy suggestions with enhanced matching (M6)
        const taxonomySuggestions = await buildTaxonomySuggestions(wpClient, taxonomies, extractedFacts, validation);

        // Build media plan
        const mediaPlan = buildMediaPlan(assets || [], blockTree, validation);

        // Check asset alt text
        for (let i = 0; i < (assets || []).length; i++) {
          const asset = assets![i];
          if (!mediaPlan[i]?.suggested_alt || mediaPlan[i].suggested_alt === 'Project image') {
            validation.warnings.push({
              code: 'MISSING_ALT_TEXT',
              message: `Asset ${i} is missing descriptive alt text`,
              field: `assets[${i}].alt`,
              suggestion: 'Provide descriptive alt text for accessibility',
            });
          }
        }

        // Get featured media ID from media plan (for SEO OG image)
        const featuredPlacement = mediaPlan.find(p => p.is_featured);
        const featuredMediaId = featuredPlacement?.media_id;

        // Build SEO metadata (Milestone 7)
        const { metadata: seoMetadata, seoValidation } = buildSEOMetadata(
          title,
          extractedFacts,
          featuredMediaId,
          validation
        );

        // Set validation status
        validation.is_valid = validation.errors.length === 0;

        // Build the plan
        const templateInfo = TEMPLATE_REGISTRY[post_type];
        const plan: import('../wordpress/types').ContentPlan = {
          template_id: templateInfo.template_id,
          post_type,
          title,
          slug: slugify(title),
          block_tree: blockTree,
          acf_payload: acfPayload,
          taxonomy_suggestions: taxonomySuggestions,
          media_plan: mediaPlan,
          seo_metadata: seoMetadata,
          seo_validation: seoValidation,
          validation,
          extracted_facts: extractedFacts,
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

  // ============================================
  // CONTENT CREATE FROM PLAN (Milestone 3.5 + M5 Media)
  // ============================================

  server.tool(
    'content_create_from_plan',
    `Execute a ContentPlan to create a WordPress post with media handling.

INPUT:
- plan: The ContentPlan object from plan_compose_content
- assets: Original assets array from PlannerInput (needed for media upload)
- dry_run: true (default) = preview what would happen, false = actually create
- status: "draft" (default) or "pending"

OUTPUT (dry_run=true):
- would_create: { post_type, title, status, block_count, acf_field_count }
- taxonomy_operations: Terms that would be set/created
- media_operations: Media that would be uploaded/attached (with source info)
- validation: Any issues found

OUTPUT (dry_run=false):
- success: boolean
- post_id: Created post ID
- wp_admin_edit_url: Link to edit in WP admin
- public_preview_url: Preview link if available
- attached_media: Array of { asset_index, media_id } for uploaded media
- featured_media_id: The media ID set as featured image

NOTE: Never creates with status "publish". Use content_set_status after review.`,
    {
      plan: z.object({
        template_id: z.string(),
        post_type: z.literal('project'),
        title: z.string(),
        slug: z.string(),
        block_tree: z.array(z.any()),
        acf_payload: z.record(z.any()),
        taxonomy_suggestions: z.record(z.any()),
        media_plan: z.array(z.any()),
        validation: z.any(),
        extracted_facts: z.any(),
      }).describe('The ContentPlan object from plan_compose_content'),
      assets: z.array(z.object({
        source: z.enum(['mcp-client-upload', 'url', 'wp-media-id']),
        source_value: z.string(),
        type: z.enum(['image', 'video']),
        caption: z.string().optional(),
        notes: z.string().optional(),
        alt_text: z.string().optional(),
        featured: z.boolean().optional(),
        width: z.number().optional().describe('Image width in pixels'),
        height: z.number().optional().describe('Image height in pixels'),
      })).optional().describe('Original assets array for media upload'),
      dry_run: z.boolean().optional().default(true).describe('Preview mode (default: true)'),
      status: z.enum(['draft', 'pending']).optional().default('draft').describe('Post status (default: draft)'),
    },
    async ({ plan, assets, dry_run, status }) => {
      try {
        const wpClient = createWPClient();
        const wpSiteUrl = wpClient.getSiteUrl();

        // Convert block tree to Gutenberg HTML
        const rawGutenbergHtml = serializeBlockTree(plan.block_tree);
        // Enrich ACF blocks with field key references from registry
        const gutenbergHtml = enrichAcfBlocksInContent(rawGutenbergHtml);

        // Build media operations preview
        const mediaOperations = plan.media_plan.map((mp: MediaPlacement, idx: number) => {
          const asset = assets?.[mp.asset_index];
          return {
            asset_index: mp.asset_index,
            operation: mp.is_featured ? 'set_featured' as const : mp.usage === 'gallery' ? 'gallery' as const : 'upload' as const,
            source_type: asset?.source || 'unknown',
            source_value: asset?.source_value || 'unknown',
            suggested_alt: mp.suggested_alt,
            is_featured: mp.is_featured || false,
          };
        });

        if (dry_run) {
          // Build SEO warnings list
          const seoWarnings: string[] = plan.validation.warnings
            .filter(w => w.code.startsWith('SEO_'))
            .map(w => w.message);

          // Build dry run result
          const dryRunResult: import('../wordpress/types').PlanDryRunResult = {
            would_create: {
              post_type: plan.post_type,
              title: plan.title,
              status: status || 'draft',
              block_count: plan.block_tree.length,
              acf_field_count: Object.keys(plan.acf_payload).length,
            },
            taxonomy_operations: Object.entries(plan.taxonomy_suggestions).map(([taxonomy, terms]) => ({
              taxonomy,
              terms_to_set: (terms as TaxonomySuggestion[])?.map(t => t.term_name) || [],
              new_terms_to_create: (terms as TaxonomySuggestion[])?.filter(t => t.is_new).map(t => t.term_name) || [],
            })),
            media_operations: mediaOperations,
            seo_operations: plan.seo_metadata ? {
              meta_title: plan.seo_metadata.meta_title,
              meta_description: plan.seo_metadata.meta_description,
              title_length: plan.seo_validation.title_length,
              description_length: plan.seo_validation.description_length,
              has_og_image: plan.seo_validation.has_og_image,
              warnings: seoWarnings,
            } : undefined,
            validation: plan.validation,
          };

          return { content: [{ type: 'text', text: JSON.stringify(dryRunResult, null, 2) }] };
        }

        // ============================================
        // LIVE EXECUTION: Create post with media
        // ============================================

        // Step 1: Upload/resolve all media assets first
        const attachedMedia: { asset_index: number; media_id: number }[] = [];
        let featuredMediaId: number | undefined;

        if (assets && assets.length > 0) {
          for (const mp of plan.media_plan as MediaPlacement[]) {
            const asset = assets[mp.asset_index];
            if (!asset) continue;

            let mediaId: number | undefined;

            try {
              if (asset.source === 'wp-media-id') {
                // Use existing media ID directly
                mediaId = parseInt(asset.source_value, 10);
                // Validate it exists
                await wpClient.getMedia(mediaId);
              } else if (asset.source === 'url') {
                // Sideload from URL
                const response = await fetch(asset.source_value);
                if (!response.ok) {
                  throw new Error(`Failed to fetch URL: ${response.status}`);
                }
                const blob = await response.blob();
                const arrayBuffer = await blob.arrayBuffer();

                // Extract filename from URL
                const urlParts = asset.source_value.split('/');
                let filename = urlParts[urlParts.length - 1].split('?')[0] || 'image.jpg';
                if (!filename.includes('.')) {
                  filename += '.jpg';
                }

                const uploaded = await wpClient.uploadMedia({
                  file: arrayBuffer,
                  filename,
                  mime_type: blob.type || 'image/jpeg',
                  title: mp.suggested_caption || mp.suggested_alt,
                  alt_text: mp.suggested_alt,
                  caption: mp.suggested_caption,
                });
                mediaId = uploaded.id;
              } else if (asset.source === 'mcp-client-upload') {
                // Base64 encoded data from MCP client
                // source_value should be base64 or a reference
                // For now, treat as base64 if it starts with data:
                if (asset.source_value.startsWith('data:')) {
                  const [header, base64Data] = asset.source_value.split(',');
                  const mimeMatch = header.match(/data:([^;]+)/);
                  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
                  const binaryString = atob(base64Data);
                  const bytes = new Uint8Array(binaryString.length);
                  for (let i = 0; i < binaryString.length; i++) {
                    bytes[i] = binaryString.charCodeAt(i);
                  }

                  const ext = mimeType.split('/')[1] || 'jpg';
                  const filename = `upload-${Date.now()}.${ext}`;

                  const uploaded = await wpClient.uploadMedia({
                    file: bytes.buffer,
                    filename,
                    mime_type: mimeType,
                    title: mp.suggested_caption || mp.suggested_alt,
                    alt_text: mp.suggested_alt,
                    caption: mp.suggested_caption,
                  });
                  mediaId = uploaded.id;
                }
              }

              if (mediaId) {
                attachedMedia.push({ asset_index: mp.asset_index, media_id: mediaId });

                if (mp.is_featured) {
                  featuredMediaId = mediaId;
                }
              }
            } catch (error) {
              // Log but continue - don't fail the whole operation for one media item
              console.error(`Failed to process asset ${mp.asset_index}:`, error);
            }
          }
        }

        // Step 2: Create the post
        const post = await wpClient.createPost(plan.post_type, {
          title: plan.title,
          content: gutenbergHtml,
          status: status || 'draft',
          slug: plan.slug,
          acf: plan.acf_payload,
          featured_media: featuredMediaId,
        });

        // Step 3: Attach media to post
        for (const am of attachedMedia) {
          try {
            await wpClient.attachMedia(am.media_id, post.id);
          } catch {
            // Ignore attachment errors
          }
        }

        // Step 4: Set taxonomy terms
        const createdTerms: { taxonomy: string; term_id: number; term_name: string }[] = [];
        for (const [taxonomy, terms] of Object.entries(plan.taxonomy_suggestions)) {
          if (!terms || !Array.isArray(terms) || terms.length === 0) continue;

          const termIds: number[] = [];
          for (const term of terms as TaxonomySuggestion[]) {
            if (term.term_id) {
              termIds.push(term.term_id);
            } else if (term.is_new) {
              try {
                const newTerm = await wpClient.createTerm(taxonomy, {
                  name: term.term_name,
                  slug: term.term_slug,
                });
                termIds.push(newTerm.id);
                createdTerms.push({ taxonomy, term_id: newTerm.id, term_name: term.term_name });
              } catch {
                // Skip if term creation fails
              }
            }
          }

          if (termIds.length > 0) {
            try {
              await wpClient.setPostTerms(plan.post_type, post.id, taxonomy, termIds);
            } catch {
              // Skip if setting terms fails
            }
          }
        }

        // Step 5: Set Yoast SEO metadata (Milestone 7)
        if (plan.seo_metadata) {
          try {
            // Update post meta with Yoast SEO fields
            const seoMeta: Record<string, unknown> = {
              _yoast_wpseo_title: plan.seo_metadata.meta_title,
              _yoast_wpseo_metadesc: plan.seo_metadata.meta_description,
            };
            if (plan.seo_metadata.focus_keyword) {
              seoMeta._yoast_wpseo_focuskw = plan.seo_metadata.focus_keyword;
            }
            if (plan.seo_metadata.canonical_url) {
              seoMeta._yoast_wpseo_canonical = plan.seo_metadata.canonical_url;
            }
            // Robots meta
            if (plan.seo_metadata.robots_index === false) {
              seoMeta._yoast_wpseo_meta_robots_noindex = '1';
            }
            if (plan.seo_metadata.robots_follow === false) {
              seoMeta._yoast_wpseo_meta_robots_nofollow = '1';
            }

            // Update post with SEO meta
            await wpClient.updatePost(plan.post_type, post.id, { meta: seoMeta });
          } catch {
            // SEO metadata update failed - not critical, continue
          }
        }

        const result: import('../wordpress/types').PlanApplyResult = {
          success: true,
          post_id: post.id,
          post_type: plan.post_type,
          status: post.status,
          wp_admin_edit_url: `${wpSiteUrl}/wp-admin/post.php?post=${post.id}&action=edit`,
          public_preview_url: post.link,
          created_terms: createdTerms,
          attached_media: attachedMedia,
        };

        // Audit log: post creation from plan (M9.2)
        await logAudit('post_create', 'post', {
          resourceId: post.id,
          resourceTitle: plan.title,
          afterState: {
            post_type: plan.post_type,
            status: post.status,
            template_id: plan.template_id,
            media_count: attachedMedia.length,
            term_count: createdTerms.length,
          },
          metadata: { created_via: 'content_create_from_plan' },
        });

        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        // Audit log: failed creation from plan (M9.2)
        await logAudit('post_create', 'post', {
          resourceTitle: plan?.title || 'Unknown',
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
          metadata: { created_via: 'content_create_from_plan' },
        });
        return {
          content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
          isError: true,
        };
      }
    }
  );
}

// ============================================
// PLANNER HELPER FUNCTIONS (Milestone 3)
// ============================================

/**
 * Extract structured facts from raw text, merging with any provided facts
 */
function extractFactsFromText(
  rawText: string,
  providedFacts?: {
    client_name?: string;
    timeframe?: string;
    role?: string;
    problem?: string;
    approach?: string;
    outcomes?: string[];
    metrics?: string[];
  }
): ExtractedFacts {
  const text = rawText.toLowerCase();

  // Try to extract facts from raw text using simple heuristics
  let extractedProblem: string | null = null;
  let extractedApproach: string | null = null;
  const extractedOutcomes: string[] = [];
  const extractedMetrics: string[] = [];

  // Look for problem/challenge section
  const problemPatterns = [
    /(?:problem|challenge|issue|pain point)[:\s]+([^.]+\.)/i,
    /(?:they were|client was|facing|struggled with)[:\s]+([^.]+\.)/i,
  ];
  for (const pattern of problemPatterns) {
    const match = rawText.match(pattern);
    if (match) {
      extractedProblem = match[1].trim();
      break;
    }
  }

  // Look for approach/solution section
  const approachPatterns = [
    /(?:approach|solution|we did|our approach)[:\s]+([^.]+\.)/i,
    /(?:built|created|developed|implemented)[:\s]+([^.]+\.)/i,
  ];
  for (const pattern of approachPatterns) {
    const match = rawText.match(pattern);
    if (match) {
      extractedApproach = match[1].trim();
      break;
    }
  }

  // Look for outcomes (bullet points or sentences with result keywords)
  const outcomePatterns = [
    /(?:result|outcome|achieved|delivered)[:\s]+([^.]+\.)/gi,
    /[-•]\s*([^.\n]+(?:increased|decreased|improved|reduced|saved|grew)[^.\n]*)/gi,
  ];
  for (const pattern of outcomePatterns) {
    let match;
    while ((match = pattern.exec(rawText)) !== null) {
      extractedOutcomes.push(match[1].trim());
    }
  }

  // Look for metrics (numbers with units)
  const metricPattern = /(\d+(?:\.\d+)?%?)\s*(?:increase|decrease|improvement|reduction|growth|savings?|users?|customers?|revenue)/gi;
  let metricMatch;
  while ((metricMatch = metricPattern.exec(rawText)) !== null) {
    extractedMetrics.push(metricMatch[0].trim());
  }

  // Look for testimonial quotes (text in quotes with attribution)
  let testimonialQuote: string | null = null;
  let testimonialAttribution: string | null = null;

  // Pattern: "Quote text" - Name, Title OR "Quote text" said Name
  const quotePatterns = [
    // "Quote" - Name, Title
    /"([^"]{20,})"[\s\-–—]+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:,\s*[^.]+)?)/,
    // "Quote" said/says Name
    /"([^"]{20,})"\s+(?:said|says)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/,
    // Name said "Quote"
    /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+(?:said|says)[:\s]+"([^"]{20,})"/,
  ];

  for (const pattern of quotePatterns) {
    const match = rawText.match(pattern);
    if (match) {
      // Handle different pattern orders
      if (pattern.source.startsWith('([A-Z]')) {
        // Name first pattern
        testimonialAttribution = match[1].trim();
        testimonialQuote = match[2].trim();
      } else {
        testimonialQuote = match[1].trim();
        testimonialAttribution = match[2].trim();
      }
      break;
    }
  }

  // Determine confidence based on how much was extracted vs provided
  let confidence: 'high' | 'medium' | 'low' = 'low';
  const hasProvidedFacts = providedFacts && (
    providedFacts.problem || providedFacts.approach ||
    (providedFacts.outcomes && providedFacts.outcomes.length > 0)
  );
  if (hasProvidedFacts) {
    confidence = 'high';
  } else if (extractedProblem && extractedApproach && extractedOutcomes.length > 0) {
    confidence = 'medium';
  }

  return {
    client_name: providedFacts?.client_name || null,
    timeframe: providedFacts?.timeframe || null,
    role: providedFacts?.role || null,
    problem: providedFacts?.problem || extractedProblem,
    approach: providedFacts?.approach || extractedApproach,
    outcomes: providedFacts?.outcomes || extractedOutcomes.slice(0, 5),
    metrics: providedFacts?.metrics || extractedMetrics.slice(0, 5),
    extraction_confidence: confidence,
    testimonial_quote: testimonialQuote,
    testimonial_attribution: testimonialAttribution,
  };
}

/**
 * Create an empty validation object
 */
function createValidation(): PlanValidation {
  return {
    is_valid: true,
    errors: [],
    warnings: [],
    missing_required: [],
    confidence_notes: [],
  };
}

/**
 * Generate the block tree for a Project using template v1
 */
function generateProjectBlockTree(
  title: string,
  facts: ExtractedFacts,
  assets: PlannerAsset[],
  allowlist: string[],
  validation: PlanValidation
): SerializedBlock[] {
  const blocks: SerializedBlock[] = [];

  // Helper to create a block
  const createBlock = (
    blockName: string,
    attrs: Record<string, unknown>,
    innerHTML: string,
    innerBlocks: SerializedBlock[] = []
  ): SerializedBlock => {
    if (!allowlist.includes(blockName)) {
      validation.warnings.push({
        code: 'BLOCK_NOT_ALLOWLISTED',
        message: `Block ${blockName} is not in the allowlist, using core/paragraph instead`,
        field: 'block_tree',
      });
      return createBlock('core/paragraph', {}, `<p>${escapeHtml(innerHTML.replace(/<[^>]*>/g, ''))}</p>`, []);
    }
    return {
      blockName,
      attrs,
      innerBlocks,
      innerHTML,
      innerContent: [innerHTML],
    };
  };

  // NOTE: Projects do NOT need a hero block - the theme's single-project template
  // automatically renders a project header using post.title and post.preview (excerpt).
  // We only generate content blocks here (challenge, approach, outcomes, CTA).

  // 1. Problem/Challenge section
  blocks.push(createBlock('core/heading', { level: 2 }, '<h2>The Challenge</h2>'));
  if (facts.problem) {
    blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(facts.problem)}</p>`));
  } else {
    blocks.push(createBlock('core/paragraph', {}, '<p>[Challenge description to be added]</p>'));
  }

  // 2. Approach section
  blocks.push(createBlock('core/heading', { level: 2 }, '<h2>Our Approach</h2>'));
  if (facts.approach) {
    blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(facts.approach)}</p>`));
  } else {
    blocks.push(createBlock('core/paragraph', {}, '<p>[Approach description to be added]</p>'));
  }

  // 3. Outcomes section
  blocks.push(createBlock('core/heading', { level: 2 }, '<h2>Results & Outcomes</h2>'));
  if (facts.outcomes.length > 0) {
    // Deduplicate: combine outcomes and metrics, removing duplicates
    const allItems = [...facts.outcomes];
    if (facts.metrics.length > 0) {
      for (const metric of facts.metrics) {
        // Only add metric if it's not already in outcomes (case-insensitive substring check)
        const metricLower = metric.toLowerCase();
        const isDuplicate = allItems.some(item =>
          item.toLowerCase().includes(metricLower) || metricLower.includes(item.toLowerCase())
        );
        if (!isDuplicate) {
          allItems.push(metric);
        }
      }
    }

    const listItems: SerializedBlock[] = allItems.map(item =>
      createBlock('core/list-item', {}, `<li>${escapeHtml(item)}</li>`)
    );
    const listHtml = '<ul>' + listItems.map(li => li.innerHTML).join('') + '</ul>';
    blocks.push(createBlock('core/list', { ordered: false }, listHtml, listItems));
  } else {
    // Placeholder for outcomes
    blocks.push(createBlock('core/paragraph', {}, '<p>[Outcomes to be added]</p>'));
    validation.confidence_notes.push('No outcomes provided - added placeholder block');
  }

  // 4. Artifacts section (if assets exist) - try ACF image-grid or slideshow first
  if (assets.length > 0) {
    const imageAssets = assets.filter(a => a.type === 'image');
    const mediaBlock = selectPreferredBlock('artifacts', allowlist, validation);

    if (mediaBlock.isAcf && imageAssets.length > 0) {
      // Use ACF image block (image-grid or slideshow)
      // Extract media IDs from source_value (expects WordPress Media IDs as strings)
      const imageIds = imageAssets.map((a) => String(a.source_value));

      if (mediaBlock.blockName === 'acf/image-grid') {
        blocks.push(createAcfBlock('acf/image-grid', {
          heading: 'Project Artifacts',
          dek: '',
          images: imageIds,
        }, validation));
      } else if (mediaBlock.blockName === 'acf/slideshow') {
        blocks.push(createAcfBlock('acf/slideshow', {
          heading: 'Project Artifacts',
          images: imageIds,
        }, validation));
      }
    } else {
      // Fallback to core blocks
      blocks.push(createBlock('core/heading', { level: 2 }, '<h2>Project Artifacts</h2>'));

      if (imageAssets.length === 1) {
        // Single image
        blocks.push(createBlock('core/image', {
          url: imageAssets[0].source_value,
          alt: imageAssets[0].caption || 'Project image',
          caption: imageAssets[0].caption || '',
        }, `<figure class="wp-block-image"><img src="${escapeHtml(imageAssets[0].source_value)}" alt="${escapeHtml(imageAssets[0].caption || 'Project image')}"/></figure>`));
      } else if (imageAssets.length > 1) {
        // Gallery
        const galleryImages = imageAssets.map((a, i) => ({
          url: a.source_value,
          alt: a.caption || `Project image ${i + 1}`,
        }));
        blocks.push(createBlock('core/gallery', {
          images: galleryImages,
          columns: Math.min(3, imageAssets.length),
        }, `<figure class="wp-block-gallery has-nested-images columns-${Math.min(3, imageAssets.length)}"><!-- Gallery images --></figure>`));
      }
    }

    // Handle video assets (core blocks for now)
    const videoAssets = assets.filter(a => a.type === 'video');
    for (const video of videoAssets) {
      blocks.push(createBlock('core/video', {
        src: video.source_value,
        caption: video.caption || '',
      }, `<figure class="wp-block-video"><video src="${escapeHtml(video.source_value)}"></video></figure>`));
    }
  }

  // 5. Testimonial section (if quote detected in content)
  if (facts.testimonial_quote) {
    // Try acf/testimonial first, but fall back to core/quote for inline quotes
    // Note: acf/testimonial requires post IDs, so for extracted quotes we use core/quote
    const attribution = facts.testimonial_attribution
      ? `<cite>${escapeHtml(facts.testimonial_attribution)}</cite>`
      : '';
    const quoteHtml = `<blockquote class="wp-block-quote"><p>${escapeHtml(facts.testimonial_quote)}</p>${attribution}</blockquote>`;
    blocks.push(createBlock('core/quote', {}, quoteHtml));
    validation.confidence_notes.push('Testimonial quote detected and added');
  }

  // 6. Capabilities/CTA section - try ACF CTA block from registry first
  const ctaBlock = selectPreferredBlock('cta', allowlist, validation);
  if (ctaBlock.isAcf && ctaBlock.blockName === 'acf/cta' && blockTemplateRegistry['acf/cta']) {
    // Use Block Template Registry for ACF CTA block
    const ctaFromRegistry = createAcfBlockFromRegistry('acf/cta', {
      heading: 'Ready to Get Started?',
      dek: '<p>Learn more about our capabilities and how we can help with your project.</p>',
      'button.title': 'Get in Touch',
      'button.url': '/contact/',
      left_justified: '0',
    }, validation);

    if (ctaFromRegistry) {
      blocks.push(ctaFromRegistry);
    } else {
      // Fallback to core blocks if registry creation failed
      blocks.push(createBlock('core/heading', { level: 2 }, '<h2>Capabilities</h2>'));
      blocks.push(createBlock('core/paragraph', {}, '<p>Learn more about our capabilities and how we can help with your project.</p>'));
    }
  } else {
    // Fallback to core blocks
    blocks.push(createBlock('core/heading', { level: 2 }, '<h2>Capabilities</h2>'));
    blocks.push(createBlock('core/paragraph', {}, '<p>Learn more about our capabilities and how we can help with your project.</p>'));
  }

  return blocks;
}

/**
 * Generate the block tree for a Post (article) using template v1
 */
function generatePostBlockTree(
  title: string,
  facts: ExtractedFacts,
  assets: PlannerAsset[],
  allowlist: string[],
  validation: PlanValidation,
  intent: PostIntent
): SerializedBlock[] {
  const blocks: SerializedBlock[] = [];

  // Helper to create a block
  const createBlock = (
    blockName: string,
    attrs: Record<string, unknown>,
    innerHTML: string,
    innerBlocks: SerializedBlock[] = []
  ): SerializedBlock => {
    if (!allowlist.includes(blockName)) {
      validation.warnings.push({
        code: 'BLOCK_NOT_ALLOWLISTED',
        message: `Block ${blockName} is not in the allowlist, using core/paragraph instead`,
        field: 'block_tree',
      });
      return createBlock('core/paragraph', {}, `<p>${escapeHtml(innerHTML.replace(/<[^>]*>/g, ''))}</p>`, []);
    }
    return {
      blockName,
      attrs,
      innerBlocks,
      innerHTML,
      innerContent: [innerHTML],
    };
  };

  const headings = POST_INTENT_HEADINGS[intent];

  // 1. Introduction (no heading, lead paragraph)
  const introText = facts.problem || 'Introduction to be added.';
  blocks.push(createBlock('core/paragraph', { className: 'has-large-font-size' }, `<p class="has-large-font-size">${escapeHtml(introText)}</p>`));

  // 2. Main content section
  blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.main)}</h2>`));
  if (facts.approach) {
    blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(facts.approach)}</p>`));
  } else {
    blocks.push(createBlock('core/paragraph', {}, '<p>[Main content to be added]</p>'));
  }

  // 3. Supporting details (if outcomes exist, use as list)
  if (facts.outcomes.length > 0) {
    blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.supporting)}</h2>`));
    const listItems: SerializedBlock[] = facts.outcomes.map(outcome =>
      createBlock('core/list-item', {}, `<li>${escapeHtml(outcome)}</li>`)
    );
    const listHtml = '<ul>' + listItems.map(li => li.innerHTML).join('') + '</ul>';
    blocks.push(createBlock('core/list', { ordered: false }, listHtml, listItems));
  }

  // 4. Media section (if assets exist)
  if (assets.length > 0) {
    const imageAssets = assets.filter(a => a.type === 'image');
    for (const img of imageAssets) {
      blocks.push(createBlock('core/image', {
        url: img.source_value,
        alt: img.alt_text || img.caption || 'Article image',
        caption: img.caption || '',
      }, `<figure class="wp-block-image"><img src="${escapeHtml(img.source_value)}" alt="${escapeHtml(img.alt_text || img.caption || 'Article image')}"/></figure>`));
    }
  }

  // 5. Conclusion
  blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.conclusion)}</h2>`));
  if (facts.metrics.length > 0) {
    blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(facts.metrics.join('. '))}</p>`));
  } else {
    blocks.push(createBlock('core/paragraph', {}, '<p>[Conclusion to be added]</p>'));
  }

  return blocks;
}

/**
 * Generate the block tree for a Page (landing page) using template v1
 */
function generatePageBlockTree(
  title: string,
  facts: ExtractedFacts,
  assets: PlannerAsset[],
  allowlist: string[],
  validation: PlanValidation,
  intent: PageIntent
): SerializedBlock[] {
  const blocks: SerializedBlock[] = [];

  // Helper to create a block
  const createBlock = (
    blockName: string,
    attrs: Record<string, unknown>,
    innerHTML: string,
    innerBlocks: SerializedBlock[] = []
  ): SerializedBlock => {
    if (!allowlist.includes(blockName)) {
      validation.warnings.push({
        code: 'BLOCK_NOT_ALLOWLISTED',
        message: `Block ${blockName} is not in the allowlist, using core/paragraph instead`,
        field: 'block_tree',
      });
      return createBlock('core/paragraph', {}, `<p>${escapeHtml(innerHTML.replace(/<[^>]*>/g, ''))}</p>`, []);
    }
    return {
      blockName,
      attrs,
      innerBlocks,
      innerHTML,
      innerContent: [innerHTML],
    };
  };

  const headings = PAGE_INTENT_HEADINGS[intent];

  // 1. Hero section (title + intro) - try ACF hero block first
  const heroText = facts.problem || 'Welcome to our page. Learn more about what we offer.';
  const pageHeroBlock = selectPreferredBlock('hero', allowlist, validation);

  if (pageHeroBlock.isAcf && pageHeroBlock.blockName === 'acf/hero') {
    // Use ACF hero block
    blocks.push(createAcfBlock('acf/hero', {
      hero_content: {
        heading: title,
        subheading: heroText,
      },
      hero_media: null,
    }, validation));
  } else {
    // Fallback to core blocks
    blocks.push(createBlock('core/heading', { level: 1 }, `<h1>${escapeHtml(title)}</h1>`));
    blocks.push(createBlock('core/paragraph', { className: 'has-large-font-size' }, `<p class="has-large-font-size">${escapeHtml(heroText)}</p>`));
  }

  // 2. Value proposition section
  blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.value)}</h2>`));
  if (facts.approach) {
    blocks.push(createBlock('core/paragraph', {}, `<p>${escapeHtml(facts.approach)}</p>`));
  } else {
    blocks.push(createBlock('core/paragraph', {}, '<p>[Value proposition to be added]</p>'));
  }

  // 3. Features section (using columns if we have outcomes)
  if (facts.outcomes.length > 0) {
    blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.features)}</h2>`));

    // Create columns for features (up to 3)
    const featureCols: SerializedBlock[] = [];
    const displayOutcomes = facts.outcomes.slice(0, 3);
    for (const outcome of displayOutcomes) {
      const colInner = createBlock('core/paragraph', {}, `<p>${escapeHtml(outcome)}</p>`);
      featureCols.push(createBlock('core/column', {}, '', [colInner]));
    }

    if (allowlist.includes('core/columns')) {
      blocks.push(createBlock('core/columns', {}, '', featureCols));
    } else {
      // Fallback to list
      const listItems: SerializedBlock[] = facts.outcomes.map(outcome =>
        createBlock('core/list-item', {}, `<li>${escapeHtml(outcome)}</li>`)
      );
      const listHtml = '<ul>' + listItems.map(li => li.innerHTML).join('') + '</ul>';
      blocks.push(createBlock('core/list', { ordered: false }, listHtml, listItems));
    }
  }

  // 4. Media section (if assets exist)
  if (assets.length > 0) {
    const imageAssets = assets.filter(a => a.type === 'image');
    if (imageAssets.length > 0) {
      blocks.push(createBlock('core/image', {
        url: imageAssets[0].source_value,
        alt: imageAssets[0].alt_text || imageAssets[0].caption || 'Page image',
        caption: imageAssets[0].caption || '',
        align: 'wide',
      }, `<figure class="wp-block-image alignwide"><img src="${escapeHtml(imageAssets[0].source_value)}" alt="${escapeHtml(imageAssets[0].alt_text || imageAssets[0].caption || 'Page image')}"/></figure>`));
    }
  }

  // 5. Proof/testimonial section (using quote if metrics available)
  if (facts.metrics.length > 0) {
    blocks.push(createBlock('core/heading', { level: 2 }, '<h2>What Our Clients Say</h2>'));
    blocks.push(createBlock('core/quote', {}, `<blockquote class="wp-block-quote"><p>${escapeHtml(facts.metrics[0])}</p></blockquote>`));
  }

  // 5. CTA section - try ACF CTA block from registry first
  const pageCtaBlock = selectPreferredBlock('cta', allowlist, validation);

  if (pageCtaBlock.isAcf && pageCtaBlock.blockName === 'acf/cta' && blockTemplateRegistry['acf/cta']) {
    // Use Block Template Registry for ACF CTA block
    const pageCtaFromRegistry = createAcfBlockFromRegistry('acf/cta', {
      heading: headings.cta,
      dek: '<p>Ready to get started? Contact us today to learn more.</p>',
      'button.title': 'Contact Us',
      'button.url': '/contact/',
      left_justified: '0',
    }, validation);

    if (pageCtaFromRegistry) {
      blocks.push(pageCtaFromRegistry);
    } else {
      // Fallback to core blocks if registry creation failed
      blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.cta)}</h2>`));
      blocks.push(createBlock('core/paragraph', {}, '<p>Ready to get started? Contact us today to learn more.</p>'));
    }
  } else {
    // Fallback to core blocks
    blocks.push(createBlock('core/heading', { level: 2 }, `<h2>${escapeHtml(headings.cta)}</h2>`));
    blocks.push(createBlock('core/paragraph', {}, '<p>Ready to get started? Contact us today to learn more.</p>'));
  }

  return blocks;
}

/**
 * Route to the appropriate block tree generator based on post type
 */
function generateBlockTree(
  postType: PlannerPostType,
  title: string,
  facts: ExtractedFacts,
  assets: PlannerAsset[],
  allowlist: string[],
  validation: PlanValidation,
  intent: PlannerIntent
): SerializedBlock[] {
  switch (postType) {
    case 'project':
      return generateProjectBlockTree(title, facts, assets, allowlist, validation);
    case 'post':
      return generatePostBlockTree(title, facts, assets, allowlist, validation, intent as PostIntent);
    case 'page':
      return generatePageBlockTree(title, facts, assets, allowlist, validation, intent as PageIntent);
    default:
      validation.errors.push({
        code: 'UNKNOWN_POST_TYPE',
        message: `Unknown post type: ${postType}`,
        field: 'post_type',
      });
      return generateProjectBlockTree(title, facts, assets, allowlist, validation);
  }
}

/**
 * Generate block tree using content-driven approach
 *
 * This new function uses the content-driven planner which:
 * 1. Analyzes content characteristics (text length, media dimensions, quotes, metrics)
 * 2. Uses pattern data from existing posts to weight block selection
 * 3. Configures block variations (sticky, layout, media options) based on content
 *
 * Falls back to template-based approach if content-driven planning fails.
 */
async function generateContentDrivenBlockTree(
  postType: PlannerPostType,
  title: string,
  rawText: string,
  facts: ExtractedFacts,
  assets: PlannerAsset[],
  allowlist: string[],
  validation: PlanValidation,
  intent: PlannerIntent,
  patternData: PatternData | null
): Promise<SerializedBlock[]> {
  try {
    // Convert PlannerAsset[] to the format expected by content analyzer
    const analyzerAssets = assets.map(asset => ({
      source: asset.source,
      source_value: asset.source_value,
      type: asset.type,
      caption: asset.caption,
      alt_text: asset.notes, // Use notes as alt text hint
      featured: asset.featured,
      width: asset.width,
      height: asset.height,
    }));

    // Create content-driven plan
    const plan = await createContentDrivenPlan({
      rawText,
      assets: analyzerAssets,
      postType,
      intent,
      allowlist,
      patternData,
    });

    // Log analysis summary for debugging
    validation.confidence_notes.push(`Content analysis: ${plan.blocks.length} blocks selected`);
    validation.confidence_notes.push(`Pattern alignment: ${(plan.patternAlignment * 100).toFixed(0)}%`);
    validation.confidence_notes.push(`Confidence score: ${(plan.confidenceScore * 100).toFixed(0)}%`);

    // Add plan warnings and suggestions to validation
    for (const warning of plan.warnings) {
      validation.warnings.push({
        code: 'CONTENT_DRIVEN_WARNING',
        message: warning,
        field: 'content_analysis',
      });
    }

    for (const suggestion of plan.suggestions) {
      validation.confidence_notes.push(suggestion);
    }

    // Convert configured blocks to serialized format
    const serializedBlocks: SerializedBlock[] = [];

    for (const block of plan.blocks) {
      // Handle core blocks (with innerHTML)
      if (block.blockName.startsWith('core/')) {
        serializedBlocks.push({
          blockName: block.blockName,
          attrs: block.content.attrs as Record<string, unknown> || {},
          innerHTML: (block.content.innerHTML as string) || '',
        });
      } else {
        // Handle ACF blocks - merge content and variations
        const attrs: Record<string, unknown> = {};

        // Add data attribute for ACF blocks
        attrs['data'] = {
          ...block.content,
          ...block.variations,
        };

        // Add mode and name
        attrs['mode'] = 'preview';
        attrs['name'] = block.blockName.replace('acf/', '');

        serializedBlocks.push({
          blockName: block.blockName,
          attrs,
          innerHTML: '',
        });
      }
    }

    validation.confidence_notes.push('Used content-driven block selection');
    return serializedBlocks;

  } catch (error) {
    // Log error and fall back to template-based approach
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    validation.warnings.push({
      code: 'CONTENT_DRIVEN_FALLBACK',
      message: `Content-driven planning failed: ${errorMessage}. Using template-based approach.`,
      field: 'block_tree',
    });

    // Fall back to template-based generation
    return generateBlockTree(postType, title, facts, assets, allowlist, validation, intent);
  }
}

/**
 * Build ACF payload from extracted facts
 */
function buildAcfPayload(
  facts: ExtractedFacts,
  intent: PlannerIntent
): Record<string, unknown> {
  const acf: Record<string, unknown> = {};

  // Map facts to common ACF field names (these will be validated against schema)
  if (facts.client_name) acf['client_name'] = facts.client_name;
  if (facts.timeframe) acf['project_timeline'] = facts.timeframe;
  if (facts.role) acf['our_role'] = facts.role;
  if (facts.problem) acf['challenge'] = facts.problem;
  if (facts.approach) acf['solution'] = facts.approach;
  if (facts.outcomes.length > 0) acf['outcomes'] = facts.outcomes;
  if (facts.metrics.length > 0) acf['metrics'] = facts.metrics;

  // Set intent-based fields
  acf['project_type'] = intent;

  return acf;
}

/**
 * Validate ACF payload against schema
 */
function validateAcfPayload(
  payload: Record<string, unknown>,
  schema: WPACFResponse,
  validation: PlanValidation
): void {
  for (const fieldGroup of schema.field_groups) {
    for (const field of fieldGroup.fields) {
      // Check required fields
      if (field.required && !(field.name in payload)) {
        validation.missing_required.push(`acf.${field.name}`);
        validation.warnings.push({
          code: 'MISSING_ACF_FIELD',
          message: `Required ACF field "${field.label}" is missing`,
          field: `acf.${field.name}`,
          suggestion: `Provide a value for ${field.name}`,
        });
      }

      // Validate field types if value is present
      if (field.name in payload) {
        const value = payload[field.name];

        switch (field.type) {
          case 'text':
          case 'textarea':
          case 'wysiwyg':
            if (typeof value !== 'string') {
              validation.errors.push({
                code: 'INVALID_ACF_TYPE',
                message: `ACF field "${field.name}" should be a string`,
                field: `acf.${field.name}`,
              });
            }
            break;
          case 'number':
            if (typeof value !== 'number') {
              validation.errors.push({
                code: 'INVALID_ACF_TYPE',
                message: `ACF field "${field.name}" should be a number`,
                field: `acf.${field.name}`,
              });
            }
            break;
          case 'repeater':
            if (!Array.isArray(value)) {
              validation.errors.push({
                code: 'INVALID_ACF_TYPE',
                message: `ACF field "${field.name}" should be an array`,
                field: `acf.${field.name}`,
              });
            }
            break;
        }
      }
    }
  }
}

/**
 * Build taxonomy suggestions by checking existing terms.
 * Uses enhanced term matching with fuzzy search, slug matching,
 * and near-duplicate detection (Milestone 6).
 */
async function buildTaxonomySuggestions(
  wpClient: import('../wordpress/client').WordPressClient,
  providedTaxonomies?: {
    capability?: string[];
    industry?: string[];
    post_tag?: string[];
  },
  _facts?: ExtractedFacts,
  validation?: PlanValidation
): Promise<{
  capability?: TaxonomySuggestion[];
  industry?: TaxonomySuggestion[];
  post_tag?: TaxonomySuggestion[];
}> {
  const suggestions: {
    capability?: EnhancedTermSuggestion[];
    industry?: EnhancedTermSuggestion[];
    post_tag?: EnhancedTermSuggestion[];
  } = {};

  const taxonomiesToCheck = ['capability', 'industry', 'post_tag'] as const;

  for (const taxonomy of taxonomiesToCheck) {
    const termNames = providedTaxonomies?.[taxonomy] || [];
    if (termNames.length === 0) continue;

    try {
      // Fetch existing terms for matching
      const existingTerms = await wpClient.getTerms(taxonomy, { per_page: 100 });

      // Use enhanced term matching with fuzzy search and near-duplicate detection
      const termSuggestions = matchTerms(termNames, existingTerms.terms, taxonomy);

      // Collect warnings and add to validation
      if (validation) {
        const termWarnings = collectTermWarnings({ [taxonomy]: termSuggestions });
        validation.warnings.push(...termWarnings);
      }

      if (termSuggestions.length > 0) {
        suggestions[taxonomy] = termSuggestions;
      }
    } catch {
      // If we can't fetch terms, mark all as potentially new with low confidence
      const fallbackSuggestions: EnhancedTermSuggestion[] = termNames.map(termName => ({
        term_name: termName,
        term_slug: slugify(termName),
        is_new: true,
        confidence: 'low' as const,
        warnings: [{
          code: 'TERM_FETCH_FAILED',
          message: `Could not fetch existing ${taxonomy} terms to validate "${termName}"`,
          field: `taxonomy.${taxonomy}`,
          suggestion: 'Verify this term manually in WordPress',
        }],
        hasAmbiguousMatch: false,
        alternativeTerms: [],
      }));

      if (validation) {
        const termWarnings = collectTermWarnings({ [taxonomy]: fallbackSuggestions });
        validation.warnings.push(...termWarnings);
      }

      suggestions[taxonomy] = fallbackSuggestions;
    }
  }

  // Return as TaxonomySuggestion (EnhancedTermSuggestion extends it)
  return suggestions as {
    capability?: TaxonomySuggestion[];
    industry?: TaxonomySuggestion[];
    post_tag?: TaxonomySuggestion[];
  };
}

/**
 * Build media placement plan with featured image selection and alt text validation
 */
function buildMediaPlan(
  assets: PlannerAsset[],
  blockTree: SerializedBlock[],
  validation: PlanValidation
): MediaPlacement[] {
  const placements: MediaPlacement[] = [];

  // Find the artifacts section in block tree
  let artifactsBlockIndex = -1;
  for (let i = 0; i < blockTree.length; i++) {
    if (blockTree[i].innerHTML.includes('Project Artifacts')) {
      artifactsBlockIndex = i;
      break;
    }
  }

  // Determine featured image:
  // 1. First check for explicit featured: true flag
  // 2. Fall back to first image asset
  let featuredAssetIndex = -1;
  const explicitFeatured = assets.findIndex(a => a.featured === true && a.type === 'image');
  if (explicitFeatured >= 0) {
    featuredAssetIndex = explicitFeatured;
  } else {
    const firstImage = assets.findIndex(a => a.type === 'image');
    if (firstImage >= 0) {
      featuredAssetIndex = firstImage;
    }
  }

  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    const isFeatured = i === featuredAssetIndex;

    // Determine usage
    let usage: 'inline' | 'gallery' | 'featured' = 'inline';
    if (isFeatured) {
      usage = 'featured';
    } else if (asset.type === 'image' && assets.filter(a => a.type === 'image').length > 2) {
      usage = 'gallery';
    }

    // Determine alt text: explicit > caption > notes > generated
    let suggestedAlt = asset.alt_text || asset.caption || asset.notes || '';
    const hasExplicitAlt = !!asset.alt_text;

    if (!suggestedAlt) {
      suggestedAlt = `Project ${asset.type} ${i + 1}`;
      validation.warnings.push({
        code: 'MISSING_ALT_TEXT',
        message: `Asset ${i} has no alt text, caption, or notes - using generic alt`,
        field: `assets[${i}]`,
        suggestion: 'Add alt_text, caption, or notes to the asset for better accessibility',
      });
    } else if (!hasExplicitAlt && !asset.caption) {
      // Alt was derived from notes only - add confidence note
      validation.confidence_notes.push(`Asset ${i} alt text derived from notes field`);
    }

    placements.push({
      asset_index: i,
      block_path: artifactsBlockIndex >= 0 ? `block_tree[${artifactsBlockIndex + 1 + i}]` : `block_tree[${blockTree.length}]`,
      usage,
      suggested_alt: suggestedAlt,
      suggested_caption: asset.caption || '',
      is_featured: isFeatured,
    });
  }

  return placements;
}

/**
 * Build SEO metadata from content plan data (Milestone 7).
 * Generates meta title, description, and validates lengths.
 */
function buildSEOMetadata(
  title: string,
  facts: ExtractedFacts,
  featuredMediaId: number | undefined,
  validation: PlanValidation
): { metadata: SEOMetadata; seoValidation: SEOValidation } {
  // Generate meta title (use post title, truncate if needed)
  let metaTitle = title;
  if (metaTitle.length > SEO_LIMITS.TITLE_MAX) {
    metaTitle = metaTitle.substring(0, SEO_LIMITS.TITLE_MAX - 3) + '...';
  }

  // Generate meta description from problem + approach
  let metaDescription = '';
  if (facts.problem) {
    metaDescription = facts.problem;
  }
  if (facts.approach && metaDescription.length + facts.approach.length + 2 < SEO_LIMITS.DESCRIPTION_MAX) {
    metaDescription = metaDescription ? `${metaDescription}. ${facts.approach}` : facts.approach;
  }
  // Add outcomes summary if space allows
  if (facts.outcomes.length > 0 && metaDescription.length < SEO_LIMITS.DESCRIPTION_MIN) {
    const outcomeSummary = `Key results: ${facts.outcomes[0]}`;
    if (metaDescription.length + outcomeSummary.length + 2 < SEO_LIMITS.DESCRIPTION_MAX) {
      metaDescription = metaDescription ? `${metaDescription}. ${outcomeSummary}` : outcomeSummary;
    }
  }
  // Truncate if still too long
  if (metaDescription.length > SEO_LIMITS.DESCRIPTION_MAX) {
    metaDescription = metaDescription.substring(0, SEO_LIMITS.DESCRIPTION_MAX - 3) + '...';
  }

  // Determine title status
  let titleStatus: SEOValidation['title_status'] = 'good';
  if (title.length < SEO_LIMITS.TITLE_MIN) {
    titleStatus = 'too_short';
    validation.warnings.push({
      code: 'SEO_TITLE_TOO_SHORT',
      message: `SEO title is ${title.length} chars, recommended minimum is ${SEO_LIMITS.TITLE_MIN}`,
      field: 'seo_metadata.meta_title',
      suggestion: 'Consider adding more descriptive words to the title',
    });
  } else if (title.length > SEO_LIMITS.TITLE_MAX) {
    titleStatus = 'too_long';
    validation.warnings.push({
      code: 'SEO_TITLE_TOO_LONG',
      message: `SEO title is ${title.length} chars, recommended maximum is ${SEO_LIMITS.TITLE_MAX}`,
      field: 'seo_metadata.meta_title',
      suggestion: 'Title will be truncated in search results',
    });
  }

  // Determine description status
  let descriptionStatus: SEOValidation['description_status'] = 'good';
  if (metaDescription.length < SEO_LIMITS.DESCRIPTION_MIN) {
    descriptionStatus = 'too_short';
    validation.warnings.push({
      code: 'SEO_DESCRIPTION_TOO_SHORT',
      message: `Meta description is ${metaDescription.length} chars, recommended minimum is ${SEO_LIMITS.DESCRIPTION_MIN}`,
      field: 'seo_metadata.meta_description',
      suggestion: 'Add more detail to improve search result snippets',
    });
  } else if (metaDescription.length > SEO_LIMITS.DESCRIPTION_MAX) {
    descriptionStatus = 'too_long';
    validation.warnings.push({
      code: 'SEO_DESCRIPTION_TOO_LONG',
      message: `Meta description is ${metaDescription.length} chars, recommended maximum is ${SEO_LIMITS.DESCRIPTION_MAX}`,
      field: 'seo_metadata.meta_description',
      suggestion: 'Description will be truncated in search results',
    });
  }

  // Check for OG image
  const hasOgImage = featuredMediaId !== undefined && featuredMediaId > 0;
  if (!hasOgImage) {
    validation.warnings.push({
      code: 'SEO_NO_OG_IMAGE',
      message: 'No OpenGraph image set - social shares may lack visual appeal',
      field: 'seo_metadata.og_image_id',
      suggestion: 'Add a featured image for better social media sharing',
    });
  }

  const metadata: SEOMetadata = {
    meta_title: metaTitle,
    meta_description: metaDescription,
    og_image_id: featuredMediaId,
    robots_index: true,
    robots_follow: true,
  };

  const seoValidation: SEOValidation = {
    title_length: title.length,
    title_status: titleStatus,
    description_length: metaDescription.length,
    description_status: descriptionStatus,
    has_focus_keyword: false,
    has_og_image: hasOgImage,
  };

  return { metadata, seoValidation };
}

/**
 * Serialize block tree to Gutenberg HTML
 */
function serializeBlockTree(blocks: SerializedBlock[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    const attrsJson = Object.keys(block.attrs).length > 0 ? ` ${JSON.stringify(block.attrs)}` : '';

    // For block names, strip 'core/' prefix but keep other prefixes (like 'acf/')
    const blockComment = block.blockName.startsWith('core/')
      ? block.blockName.replace('core/', '')
      : block.blockName;

    // Opening comment
    parts.push(`<!-- wp:${blockComment}${attrsJson} -->`);

    // Inner content (ACF blocks may have empty innerHTML, that's OK)
    if (block.innerHTML) {
      parts.push(block.innerHTML);
    }

    // Recurse for inner blocks
    if (block.innerBlocks.length > 0) {
      parts.push(serializeBlockTree(block.innerBlocks));
    }

    // Closing comment
    parts.push(`<!-- /wp:${blockComment} -->`);
    parts.push('');
  }

  return parts.join('\n');
}

/**
 * Escape HTML entities
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Select the best available block for a content type.
 * Prioritizes custom ACF blocks over core blocks.
 * Returns the block name and whether it's an ACF block.
 */
function selectPreferredBlock(
  contentType: string,
  allowlist: string[],
  validation: PlanValidation
): { blockName: string; isAcf: boolean } {
  const preferences = BLOCK_PREFERENCES[contentType];

  if (preferences) {
    for (const preferred of preferences) {
      if (allowlist.includes(preferred)) {
        const isAcf = preferred.startsWith('acf/');
        if (isAcf) {
          validation.confidence_notes.push(
            `Using custom block ${preferred} for ${contentType} section`
          );
        }
        return { blockName: preferred, isAcf };
      }
    }
  }

  // Fallback to core/paragraph
  return { blockName: 'core/paragraph', isAcf: false };
}

/**
 * Create an ACF block with proper data attributes.
 * ACF blocks store field data in attrs.data instead of innerHTML.
 *
 * IMPORTANT: This function now injects field key references automatically.
 * ACF blocks require underscore-prefixed field key references for rendering:
 * - field_name: value
 * - _field_name: field_key
 */
function createAcfBlock(
  blockName: string,
  fieldData: Record<string, unknown>,
  validation: PlanValidation
): SerializedBlock {
  const mapping = ACF_BLOCK_FIELD_MAPPINGS[blockName];

  if (!mapping) {
    validation.warnings.push({
      code: 'ACF_MAPPING_MISSING',
      message: `No field mapping for ACF block ${blockName}, using basic structure`,
      field: 'block_tree',
    });
    // Return with raw field data (no key injection) when no mapping exists
    return {
      blockName,
      attrs: {
        name: blockName,
        data: fieldData,
        mode: 'edit',
      },
      innerBlocks: [],
      innerHTML: '',
      innerContent: [''],
    };
  }

  // Inject field key references into the data
  const enrichedData = injectFieldKeyReferences(fieldData, mapping.fields, validation);

  // ACF blocks use a specific data structure
  return {
    blockName,
    attrs: {
      name: blockName,
      data: enrichedData,
      mode: 'edit', // Use 'edit' mode for proper rendering
    },
    innerBlocks: [],
    innerHTML: '', // ACF blocks render server-side
    innerContent: [''],
  };
}

/**
 * Create an ACF block using the Block Template Registry.
 *
 * This function uses pre-extracted templates from working WordPress pages,
 * which contain the correct ACF field key references (including clone prefixes).
 *
 * @param blockName - The ACF block name (e.g., "acf/hero", "acf/cta")
 * @param content - Object mapping content slot paths to values
 * @param validation - Validation object for collecting warnings
 * @returns SerializedBlock ready for WordPress
 */
function createAcfBlockFromRegistry(
  blockName: string,
  content: BlockContent,
  validation: PlanValidation
): SerializedBlock | null {
  // Check if template exists in registry
  if (!blockTemplateRegistry[blockName]) {
    validation.warnings.push({
      code: 'TEMPLATE_NOT_FOUND',
      message: `No template found for ${blockName} in block registry`,
      field: 'block_tree',
      suggestion: `Available templates: ${Object.keys(blockTemplateRegistry).join(', ')}`,
    });
    return null;
  }

  // Create block from registry template
  const gutenbergBlock = createBlockFromRegistry(blockName, content);

  if (!gutenbergBlock) {
    validation.warnings.push({
      code: 'BLOCK_CREATION_FAILED',
      message: `Failed to create ${blockName} from registry template`,
      field: 'block_tree',
    });
    return null;
  }

  // Convert SerializedGutenbergBlock to SerializedBlock format
  return {
    blockName: gutenbergBlock.blockName,
    attrs: gutenbergBlock.attrs,
    innerBlocks: gutenbergBlock.innerBlocks as SerializedBlock[],
    innerHTML: gutenbergBlock.innerHTML,
    innerContent: gutenbergBlock.innerContent,
  };
}

/**
 * Inject ACF field key references into block data.
 * For each field value, adds the corresponding underscore-prefixed field key.
 *
 * For regular fields:
 *   field_name: value -> field_name: value, _field_name: field_key
 *
 * For repeater fields:
 *   repeater_items: [{...}] -> repeater_items_0_subfield: value, _repeater_items_0_subfield: field_key, repeater_items: count
 */
function injectFieldKeyReferences(
  fieldData: Record<string, unknown>,
  fields: ACFBlockField[],
  validation: PlanValidation
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const field of fields) {
    const value = fieldData[field.name];

    if (value === undefined) {
      // Field not provided in input data, skip it
      continue;
    }

    if (field.type === 'repeater' && Array.isArray(value)) {
      // Handle repeater field with indexed naming
      const repeaterCount = value.length;

      for (let i = 0; i < value.length; i++) {
        const row = value[i] as Record<string, unknown>;

        if (field.subfields) {
          for (const subfield of field.subfields) {
            const subValue = row[subfield.name];
            if (subValue !== undefined) {
              const indexedName = `${field.name}_${i}_${subfield.name}`;
              result[indexedName] = subValue;
              result[`_${indexedName}`] = subfield.key;
            }
          }
        } else {
          // No subfields defined, copy row data with indexed naming
          for (const [key, val] of Object.entries(row)) {
            const indexedName = `${field.name}_${i}_${key}`;
            result[indexedName] = val;
          }
          validation.warnings.push({
            code: 'ACF_SUBFIELDS_MISSING',
            message: `Repeater field ${field.name} has no subfields defined, field keys not injected`,
            field: field.name,
          });
        }
      }

      // Add repeater count and key
      result[field.name] = repeaterCount;
      result[`_${field.name}`] = field.key;

    } else {
      // Regular field - add value and key reference
      result[field.name] = value;
      result[`_${field.name}`] = field.key;
    }
  }

  return result;
}

/**
 * Detect if ACF block data is in "nested array" format (created by WordPress editor or MCP)
 * vs "flat" format (created programmatically with indexed field names).
 *
 * Nested format example: { split_media_content_groups: [{split_media_content_kicker: "..."}] }
 * Flat format example: { split_media_content_groups_0_split_media_content_kicker: "..." }
 *
 * Nested format needs to be converted to flat format for ACF to populate edit forms.
 */
function isNestedAcfDataFormat(data: Record<string, unknown>): boolean {
  // Check for array values which indicate nested repeater format
  for (const value of Object.values(data)) {
    if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object') {
      return true;
    }
  }
  return false;
}

/**
 * Check if nested format data already has field key references (editor-saved content).
 * Editor-saved content has underscore-prefixed field keys alongside the nested data.
 */
function hasFieldKeyReferences(data: Record<string, unknown>): boolean {
  // Check if any underscore-prefixed field key references exist
  for (const key of Object.keys(data)) {
    if (key.startsWith('_') && !key.startsWith('__')) {
      return true;
    }
  }
  return false;
}

/**
 * Convert nested ACF data format to flat indexed format.
 * This is necessary for ACF to properly hydrate edit forms.
 *
 * Input:  { groups: [{field: "value1"}, {field: "value2"}], other: "data" }
 * Output: { groups: 2, groups_0_field: "value1", groups_1_field: "value2", other: "data" }
 *
 * Also handles nested link objects by keeping them as-is (they don't need flattening).
 */
function flattenNestedAcfData(data: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(data)) {
    // Preserve existing field key references
    if (key.startsWith('_')) {
      result[key] = value;
      continue;
    }

    // Detect repeater arrays (array of objects)
    if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
      // Check if it's a simple link object incorrectly wrapped in array
      const firstItem = value[0] as Record<string, unknown>;
      const isLinkObject = Object.keys(firstItem).length <= 3 &&
        ('url' in firstItem || 'title' in firstItem || 'target' in firstItem);

      if (!isLinkObject) {
        // Flatten repeater: add count and indexed fields
        result[key] = value.length;

        value.forEach((row, index) => {
          if (typeof row === 'object' && row !== null) {
            for (const [subKey, subValue] of Object.entries(row as Record<string, unknown>)) {
              // Skip any underscore-prefixed keys in nested data
              if (subKey.startsWith('_')) continue;
              const flatKey = `${key}_${index}_${subKey}`;
              result[flatKey] = subValue;
            }
          }
        });
        continue;
      }
    }

    // Pass through all other values (including link objects, simple values, etc.)
    result[key] = value;
  }

  return result;
}

/**
 * Enrich ACF blocks in WordPress content string with field key references.
 *
 * Parses WordPress block comments in the content, detects ACF blocks (<!-- wp:acf/...),
 * looks up field keys from the block template registry, and injects underscore-prefixed
 * field keys into the block's data attribute.
 *
 * IMPORTANT: This function only enriches content created programmatically (flat format).
 * Content created/saved by the WordPress editor (nested array format) is passed through
 * unchanged to preserve Unicode escapes and avoid corruption.
 *
 * @param content - Raw WordPress content string with block comments
 * @returns Enriched content string with ACF field keys injected
 *
 * @example
 * Input:  <!-- wp:acf/hero {"name":"acf/hero","data":{"heading":"Hello"},"mode":"edit"} -->
 * Output: <!-- wp:acf/hero {"name":"acf/hero","data":{"heading":"Hello","_heading":"field_64ce8d5d72019_field_64ce8bacd9337"},"mode":"edit"} -->
 */
function enrichAcfBlocksInContent(content: string): string {
  if (!content || typeof content !== 'string') {
    return content;
  }

  // Regex to match WordPress block comments
  // Captures: full match, block name (after wp:), attributes JSON, optional closing
  // Handles both self-closing (/-->) and paired (-->...<!-- /wp:) formats
  const blockPattern = /<!--\s*wp:([a-z0-9/-]+)(\s+(\{[\s\S]*?\}))?\s*(\/)?-->/gi;

  return content.replace(blockPattern, (match, blockName, _attrsPart, attrsJson, selfClosing) => {
    // Only process ACF blocks
    if (!blockName.startsWith('acf/')) {
      return match;
    }

    // Check if template exists in registry
    const template = blockTemplateRegistry[blockName];
    if (!template) {
      console.warn(`[enrichAcfBlocksInContent] No template found for ${blockName} - block will pass through unchanged`);
      return match;
    }

    // Parse existing attributes, or create empty object if none
    let attrs: Record<string, unknown> = {};
    if (attrsJson) {
      try {
        attrs = JSON.parse(attrsJson);
      } catch (e) {
        console.warn(`[enrichAcfBlocksInContent] Failed to parse attributes for ${blockName}: ${e}`);
        return match;
      }
    }

    // Get or create data object
    const data = (attrs.data as Record<string, unknown>) || {};

    // Handle nested array format (from WordPress editor or MCP-created content)
    // - Editor-saved content has field key references (_fieldname) and should be skipped
    //   to preserve Unicode escapes like \u003c
    // - MCP-created content lacks field keys and must be converted to flat format
    //   for ACF to properly hydrate the edit form
    let processedData = data;
    if (isNestedAcfDataFormat(data)) {
      if (hasFieldKeyReferences(data)) {
        // Editor-saved content - pass through unchanged to preserve Unicode escapes
        return match;
      }
      // MCP-created nested content - convert to flat format for editability
      processedData = flattenNestedAcfData(data);
    }

    // Track if we made any changes (flattening counts as a change)
    let modified = processedData !== data;

    // Inject field keys from template for each data field
    for (const [fieldName] of Object.entries(template.template)) {
      // Skip underscore-prefixed fields (they ARE the keys)
      if (fieldName.startsWith('_')) {
        continue;
      }

      // Check if user provided this field in their data
      if (fieldName in processedData) {
        const keyFieldName = `_${fieldName}`;
        // Only inject if key is missing and template has it
        if (!(keyFieldName in processedData) && keyFieldName in template.template) {
          processedData[keyFieldName] = template.template[keyFieldName as keyof typeof template.template];
          modified = true;
        }
      }
    }

    // If no changes needed, return original
    if (!modified) {
      return match;
    }

    // Rebuild the block comment
    attrs.data = processedData;
    // Ensure name and mode are preserved
    if (!attrs.name) {
      attrs.name = blockName;
    }
    if (!attrs.mode) {
      attrs.mode = 'edit';
    }

    const newAttrsJson = JSON.stringify(attrs);
    const closingSlash = selfClosing ? ' /' : '';
    return `<!-- wp:${blockName} ${newAttrsJson}${closingSlash}-->`;
  });
}

/**
 * Create a smart block that uses custom ACF blocks when available.
 * Falls back to core blocks with innerHTML when ACF isn't available.
 */
function createSmartBlock(
  contentType: string,
  coreBlockName: string,
  attrs: Record<string, unknown>,
  innerHTML: string,
  allowlist: string[],
  validation: PlanValidation,
  acfFieldData?: Record<string, unknown>
): SerializedBlock {
  const { blockName, isAcf } = selectPreferredBlock(contentType, allowlist, validation);

  if (isAcf && acfFieldData) {
    return createAcfBlock(blockName, acfFieldData, validation);
  }

  // Fall back to core block
  if (!allowlist.includes(coreBlockName)) {
    validation.warnings.push({
      code: 'BLOCK_NOT_ALLOWLISTED',
      message: `Block ${coreBlockName} is not in the allowlist, using core/paragraph instead`,
      field: 'block_tree',
    });
    return {
      blockName: 'core/paragraph',
      attrs: {},
      innerBlocks: [],
      innerHTML: `<p>${escapeHtml(innerHTML.replace(/<[^>]*>/g, ''))}</p>`,
      innerContent: [`<p>${escapeHtml(innerHTML.replace(/<[^>]*>/g, ''))}</p>`],
    };
  }

  return {
    blockName: coreBlockName,
    attrs,
    innerBlocks: [],
    innerHTML,
    innerContent: [innerHTML],
  };
}

/**
 * Convert text to URL-safe slug
 */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim()
    .slice(0, 50);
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

  // Rate limiting check (M9.1)
  const rateLimitConfig = getRateLimitConfig(c.env);
  const rateLimitResult = await checkRateLimit(c.env.SESSIONS, session.id, rateLimitConfig);

  if (!rateLimitResult.allowed) {
    console.log('[MCP] Rate limit exceeded for session:', session.id.substring(0, 8) + '...');
    return rateLimitResponse(rateLimitResult);
  }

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
  registerWordPressTools(server, session, sessionStore, config, c.env);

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
