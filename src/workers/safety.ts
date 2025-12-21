/**
 * Safety utilities for rate limiting, audit logging, and guardrails
 * Milestone 9: Safety, Auditing, and Guardrails
 */

import type {
  Env,
  Session,
  RateLimitConfig,
  RateLimitState,
  RateLimitResult,
  AuditAction,
  AuditLogEntry,
  GuardrailConfig,
  GuardrailViolation,
  UnsafeAction,
} from './types.js';

import {
  DEFAULT_RATE_LIMITS,
  DEFAULT_GUARDRAILS,
} from './types.js';

// ============================================
// Rate Limiting (M9.1)
// ============================================

/**
 * Get rate limit config from environment or use defaults
 */
export function getRateLimitConfig(env: Env): RateLimitConfig {
  return {
    requestsPerMinute: parseInt(env.RATE_LIMIT_PER_MINUTE || '60', 10) || DEFAULT_RATE_LIMITS.requestsPerMinute,
    requestsPerHour: parseInt(env.RATE_LIMIT_PER_HOUR || '500', 10) || DEFAULT_RATE_LIMITS.requestsPerHour,
  };
}

/**
 * Check and update rate limit for a session
 * Uses SESSIONS KV with rate_limit: prefix
 */
export async function checkRateLimit(
  kv: KVNamespace,
  sessionId: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const key = `rate_limit:${sessionId}`;
  const now = Date.now();
  const minuteWindow = 60 * 1000;
  const hourWindow = 60 * 60 * 1000;

  // Get current state
  let state = await kv.get<RateLimitState>(key, 'json');

  if (!state) {
    state = {
      minuteCount: 0,
      minuteResetAt: now + minuteWindow,
      hourCount: 0,
      hourResetAt: now + hourWindow,
    };
  }

  // Reset windows if expired
  if (now >= state.minuteResetAt) {
    state.minuteCount = 0;
    state.minuteResetAt = now + minuteWindow;
  }
  if (now >= state.hourResetAt) {
    state.hourCount = 0;
    state.hourResetAt = now + hourWindow;
  }

  // Check limits
  const minuteRemaining = config.requestsPerMinute - state.minuteCount;
  const hourRemaining = config.requestsPerHour - state.hourCount;

  if (minuteRemaining <= 0) {
    const retryAfter = Math.ceil((state.minuteResetAt - now) / 1000);
    return {
      allowed: false,
      remaining: { minute: 0, hour: Math.max(0, hourRemaining) },
      retryAfter,
    };
  }

  if (hourRemaining <= 0) {
    const retryAfter = Math.ceil((state.hourResetAt - now) / 1000);
    return {
      allowed: false,
      remaining: { minute: minuteRemaining, hour: 0 },
      retryAfter,
    };
  }

  // Increment counters
  state.minuteCount++;
  state.hourCount++;

  // Store updated state (TTL of 1 hour to auto-cleanup)
  await kv.put(key, JSON.stringify(state), { expirationTtl: 3600 });

  return {
    allowed: true,
    remaining: {
      minute: minuteRemaining - 1,
      hour: hourRemaining - 1,
    },
  };
}

/**
 * Create 429 response with rate limit headers
 */
export function rateLimitResponse(result: RateLimitResult): Response {
  return new Response(
    JSON.stringify({
      error: 'Rate limit exceeded',
      message: 'Too many requests. Please wait before trying again.',
      retryAfter: result.retryAfter,
      remaining: result.remaining,
    }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(result.retryAfter || 60),
        'X-RateLimit-Remaining-Minute': String(result.remaining.minute),
        'X-RateLimit-Remaining-Hour': String(result.remaining.hour),
      },
    }
  );
}

// ============================================
// Audit Logging (M9.2)
// ============================================

/**
 * Generate unique audit log ID
 */
function generateAuditId(): string {
  return `audit_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Create an audit log entry
 */
export function createAuditEntry(
  session: Session,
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
): AuditLogEntry {
  return {
    id: generateAuditId(),
    timestamp: new Date().toISOString(),
    sessionId: session.id,
    wpUserId: session.wpUserId,
    wpUsername: session.wpUsername,
    wpSiteUrl: session.wpSiteUrl || 'unknown',
    action,
    resourceType,
    resourceId: options.resourceId,
    resourceTitle: options.resourceTitle,
    beforeState: options.beforeState,
    afterState: options.afterState,
    metadata: options.metadata,
    success: options.success !== false,
    errorMessage: options.errorMessage,
  };
}

/**
 * Store audit log entry in KV
 * Uses prefixed keys for easy querying:
 * - audit:session:{sessionId}:{timestamp} - for session history
 * - audit:action:{action}:{timestamp} - for action history
 * - audit:resource:{type}:{id}:{timestamp} - for resource history
 */
export async function storeAuditLog(
  kv: KVNamespace,
  entry: AuditLogEntry
): Promise<void> {
  const ttl = 90 * 24 * 60 * 60; // 90 days retention
  const entryJson = JSON.stringify(entry);

  // Store with multiple indexes for querying
  const keys = [
    `audit:session:${entry.sessionId}:${entry.timestamp}`,
    `audit:action:${entry.action}:${entry.timestamp}`,
  ];

  if (entry.resourceId) {
    keys.push(`audit:resource:${entry.resourceType}:${entry.resourceId}:${entry.timestamp}`);
  }

  // Store entry under all keys
  await Promise.all(
    keys.map(key => kv.put(key, entryJson, { expirationTtl: ttl }))
  );
}

/**
 * Get recent audit logs for a session
 */
export async function getSessionAuditLogs(
  kv: KVNamespace,
  sessionId: string,
  limit: number = 50
): Promise<AuditLogEntry[]> {
  const prefix = `audit:session:${sessionId}:`;
  const list = await kv.list({ prefix, limit });

  const entries: AuditLogEntry[] = [];
  for (const key of list.keys) {
    const entry = await kv.get<AuditLogEntry>(key.name, 'json');
    if (entry) {
      entries.push(entry);
    }
  }

  // Sort by timestamp descending (most recent first)
  return entries.sort((a, b) =>
    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

/**
 * Get audit logs for a specific resource
 */
export async function getResourceAuditLogs(
  kv: KVNamespace,
  resourceType: AuditLogEntry['resourceType'],
  resourceId: number | string,
  limit: number = 50
): Promise<AuditLogEntry[]> {
  const prefix = `audit:resource:${resourceType}:${resourceId}:`;
  const list = await kv.list({ prefix, limit });

  const entries: AuditLogEntry[] = [];
  for (const key of list.keys) {
    const entry = await kv.get<AuditLogEntry>(key.name, 'json');
    if (entry) {
      entries.push(entry);
    }
  }

  return entries.sort((a, b) =>
    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

// ============================================
// Guardrails (M9.3, M9.4, M9.5)
// ============================================

/**
 * Check if an action is allowed by guardrails
 */
export function checkGuardrails(
  action: UnsafeAction,
  context: {
    hasValidationErrors?: boolean;
    isExplicitPublish?: boolean;
    isBulkOperation?: boolean;
    isPermanentDelete?: boolean;
    hasForceFlag?: boolean;
  },
  config: GuardrailConfig = DEFAULT_GUARDRAILS
): GuardrailViolation | null {
  switch (action) {
    case 'bulk_delete':
      if (config.blockBulkDelete && context.isBulkOperation) {
        return {
          action: 'bulk_delete',
          message: 'Bulk delete operations are not allowed for safety.',
          suggestion: 'Delete items one at a time, or use the WordPress admin interface.',
        };
      }
      break;

    case 'permanent_delete':
      if (config.requireForceForPermanentDelete && context.isPermanentDelete && !context.hasForceFlag) {
        return {
          action: 'permanent_delete',
          message: 'Permanent deletion requires explicit confirmation.',
          suggestion: 'Set force: true to permanently delete, or use trash to safely remove.',
        };
      }
      break;

    case 'publish_with_errors':
      if (config.requireValidationPass && context.hasValidationErrors) {
        return {
          action: 'publish_with_errors',
          message: 'Cannot publish content with validation errors.',
          suggestion: 'Fix the validation errors first, or save as draft.',
        };
      }
      break;

    case 'publish_without_review':
      if (config.requireExplicitPublish && !context.isExplicitPublish) {
        return {
          action: 'publish_without_review',
          message: 'Publishing requires explicit status change.',
          suggestion: 'Use content_set_status tool to explicitly publish after review.',
        };
      }
      break;
  }

  return null;
}

/**
 * Get the safe delete status based on guardrails
 */
export function getSafeDeleteStatus(
  hasForceFlag: boolean,
  config: GuardrailConfig = DEFAULT_GUARDRAILS
): 'trash' | 'delete' {
  if (config.trashInsteadOfDelete && !hasForceFlag) {
    return 'trash';
  }
  return 'delete';
}

/**
 * Create error response for guardrail violation
 */
export function guardrailViolationResponse(violation: GuardrailViolation): Response {
  return new Response(
    JSON.stringify({
      error: 'Guardrail violation',
      code: `GUARDRAIL_${violation.action.toUpperCase()}`,
      message: violation.message,
      suggestion: violation.suggestion,
    }),
    {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}
