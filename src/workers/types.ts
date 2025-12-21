/**
 * Cloudflare Workers environment bindings and types
 */

export interface Env {
  // KV Namespaces
  SESSIONS: KVNamespace;

  // Environment variables
  ENVIRONMENT: string;
  LOG_LEVEL: string;
  SESSION_TTL_HOURS: string;
  ALLOWED_ORIGINS: string;
  WP_SITE_URL?: string;

  // Secrets
  SESSION_SECRET: string;

  // Environment URL presets (secrets - set via wrangler secret put)
  WP_LOCAL_URL?: string;    // e.g., https://southleft.lndo.site
  WP_DEV_URL?: string;      // e.g., https://dev-southleft.pantheonsite.io
  WP_TEST_URL?: string;     // e.g., https://test-southleft.pantheonsite.io
  WP_LIVE_URL?: string;     // e.g., https://live-southleft.pantheonsite.io
}

export interface WorkerContext {
  env: Env;
  request: Request;
  baseUrl: string;
}

/**
 * Session data stored in KV
 */
export interface Session {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;

  // WordPress connection
  wpSiteUrl?: string;
  wpUsername?: string;
  wpAppPassword?: string; // Encrypted
  wpUserId?: number;
  wpUserEmail?: string;

  // MCP state
  mcpInitialized: boolean;

  // OAuth flow state (for connect flow)
  pendingConnectState?: string;
}

/**
 * Session store interface
 */
export interface SessionStore {
  get(sessionId: string): Promise<Session | null>;
  set(sessionId: string, session: Session): Promise<void>;
  delete(sessionId: string): Promise<void>;
  isMcpInitialized(sessionId: string): Promise<boolean>;
  setMcpInitialized(sessionId: string): Promise<void>;
}
