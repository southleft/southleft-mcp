/**
 * Cloudflare Workers environment bindings and types
 */

export interface Env {
  // KV Namespaces
  SESSIONS: KVNamespace;
  AUDIT_LOGS: KVNamespace;

  // Environment variables
  ENVIRONMENT: string;
  LOG_LEVEL: string;
  SESSION_TTL_HOURS: string;
  ALLOWED_ORIGINS: string;
  WP_SITE_URL?: string;
  RATE_LIMIT_PER_MINUTE?: string;  // Default: 60
  RATE_LIMIT_PER_HOUR?: string;    // Default: 500

  // Secrets
  SESSION_SECRET: string;

  // Environment URL presets (secrets - set via wrangler secret put)
  WP_LOCAL_URL?: string;    // e.g., https://southleft.lndo.site
  WP_DEV_URL?: string;      // e.g., https://dev-southleft.pantheonsite.io
  WP_TEST_URL?: string;     // e.g., https://test-southleft.pantheonsite.io
  WP_LIVE_URL?: string;     // e.g., https://southleft.com (use public domain, not Pantheon URL)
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
  wpAppPassword?: string; // Stored in KV (Cloudflare-managed encryption at rest)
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

// ============================================
// Rate Limiting Types (M9.1)
// ============================================

export interface RateLimitConfig {
  requestsPerMinute: number;
  requestsPerHour: number;
}

export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  requestsPerMinute: 60,
  requestsPerHour: 500,
};

export interface RateLimitState {
  minuteCount: number;
  minuteResetAt: number;
  hourCount: number;
  hourResetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: {
    minute: number;
    hour: number;
  };
  retryAfter?: number; // seconds until allowed
}

// ============================================
// Audit Logging Types (M9.2)
// ============================================

export type AuditAction =
  | 'post_create'
  | 'post_update'
  | 'post_delete'
  | 'post_publish'
  | 'post_trash'
  | 'media_upload'
  | 'media_delete'
  | 'taxonomy_create'
  | 'taxonomy_assign'
  | 'session_connect'
  | 'session_disconnect';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  sessionId: string;
  wpUserId?: number;
  wpUsername?: string;
  wpSiteUrl: string;
  action: AuditAction;
  resourceType: 'post' | 'media' | 'taxonomy' | 'session';
  resourceId?: number | string;
  resourceTitle?: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  success: boolean;
  errorMessage?: string;
}

// ============================================
// Safety Guardrails Types (M9.3, M9.4, M9.5)
// ============================================

export type UnsafeAction =
  | 'bulk_delete'
  | 'permanent_delete'
  | 'publish_with_errors'
  | 'publish_without_review';

export interface GuardrailConfig {
  requireExplicitPublish: boolean;
  requireValidationPass: boolean;
  blockBulkDelete: boolean;
  requireForceForPermanentDelete: boolean;
  trashInsteadOfDelete: boolean;
}

export const DEFAULT_GUARDRAILS: GuardrailConfig = {
  requireExplicitPublish: true,
  requireValidationPass: true,
  blockBulkDelete: true,
  requireForceForPermanentDelete: true,
  trashInsteadOfDelete: true,
};

export interface GuardrailViolation {
  action: UnsafeAction;
  message: string;
  suggestion: string;
}
