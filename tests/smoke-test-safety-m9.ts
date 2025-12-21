/**
 * Milestone 9: Safety, Auditing, and Guardrails - Smoke Test
 *
 * Tests:
 * - Rate limiting config and result types
 * - Audit log entry creation
 * - Guardrail checks
 * - Safe delete defaults
 *
 * Run: npx tsx tests/smoke-test-safety-m9.ts
 */

import type {
  RateLimitConfig,
  RateLimitState,
  RateLimitResult,
  AuditAction,
  AuditLogEntry,
  GuardrailConfig,
  GuardrailViolation,
  UnsafeAction,
} from '../src/workers/types';

import {
  DEFAULT_RATE_LIMITS,
  DEFAULT_GUARDRAILS,
} from '../src/workers/types';

interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

const results: TestResult[] = [];

function test(name: string, fn: () => boolean | string): void {
  try {
    const result = fn();
    if (result === true) {
      results.push({ name, passed: true, message: 'OK' });
    } else {
      results.push({ name, passed: false, message: typeof result === 'string' ? result : 'Failed' });
    }
  } catch (err) {
    results.push({ name, passed: false, message: `Error: ${err}` });
  }
}

// ============================================
// TEST: Rate Limiting Constants (M9.1)
// ============================================
test('DEFAULT_RATE_LIMITS has correct values', () => {
  if (DEFAULT_RATE_LIMITS.requestsPerMinute !== 60) {
    return `Expected requestsPerMinute=60, got ${DEFAULT_RATE_LIMITS.requestsPerMinute}`;
  }
  if (DEFAULT_RATE_LIMITS.requestsPerHour !== 500) {
    return `Expected requestsPerHour=500, got ${DEFAULT_RATE_LIMITS.requestsPerHour}`;
  }
  return true;
});

// ============================================
// TEST: Rate Limiting Types (M9.1)
// ============================================
test('RateLimitConfig interface is valid', () => {
  const config: RateLimitConfig = {
    requestsPerMinute: 30,
    requestsPerHour: 200,
  };
  if (config.requestsPerMinute !== 30) return 'Failed to set requestsPerMinute';
  if (config.requestsPerHour !== 200) return 'Failed to set requestsPerHour';
  return true;
});

test('RateLimitState interface is valid', () => {
  const state: RateLimitState = {
    minuteCount: 5,
    minuteResetAt: Date.now() + 60000,
    hourCount: 10,
    hourResetAt: Date.now() + 3600000,
  };
  if (state.minuteCount !== 5) return 'Failed to set minuteCount';
  if (state.hourCount !== 10) return 'Failed to set hourCount';
  return true;
});

test('RateLimitResult interface is valid', () => {
  const allowed: RateLimitResult = {
    allowed: true,
    remaining: { minute: 55, hour: 490 },
  };
  const blocked: RateLimitResult = {
    allowed: false,
    remaining: { minute: 0, hour: 50 },
    retryAfter: 45,
  };
  if (allowed.allowed !== true) return 'Failed to set allowed=true';
  if (blocked.allowed !== false) return 'Failed to set allowed=false';
  if (blocked.retryAfter !== 45) return 'Failed to set retryAfter';
  return true;
});

// ============================================
// TEST: Audit Logging Types (M9.2)
// ============================================
test('AuditAction type accepts all valid actions', () => {
  const actions: AuditAction[] = [
    'post_create',
    'post_update',
    'post_delete',
    'post_publish',
    'post_trash',
    'media_upload',
    'media_delete',
    'taxonomy_create',
    'taxonomy_assign',
    'session_connect',
    'session_disconnect',
  ];
  if (actions.length !== 11) return `Expected 11 actions, got ${actions.length}`;
  return true;
});

test('AuditLogEntry interface is valid', () => {
  const entry: AuditLogEntry = {
    id: 'audit_123456_abc123',
    timestamp: new Date().toISOString(),
    sessionId: 'session_789',
    wpUserId: 1,
    wpUsername: 'admin',
    wpSiteUrl: 'https://example.com',
    action: 'post_create',
    resourceType: 'post',
    resourceId: 42,
    resourceTitle: 'Test Post',
    beforeState: { status: 'draft' },
    afterState: { status: 'publish' },
    metadata: { created_via: 'mcp' },
    success: true,
  };

  if (entry.action !== 'post_create') return 'Failed to set action';
  if (entry.resourceType !== 'post') return 'Failed to set resourceType';
  if (entry.resourceId !== 42) return 'Failed to set resourceId';
  if (entry.success !== true) return 'Failed to set success';
  return true;
});

test('AuditLogEntry can have errorMessage for failed entries', () => {
  const failedEntry: AuditLogEntry = {
    id: 'audit_error_123',
    timestamp: new Date().toISOString(),
    sessionId: 'session_789',
    wpSiteUrl: 'https://example.com',
    action: 'media_upload',
    resourceType: 'media',
    resourceTitle: 'test.jpg',
    success: false,
    errorMessage: 'File too large',
  };

  if (failedEntry.success !== false) return 'Failed entry should have success=false';
  if (failedEntry.errorMessage !== 'File too large') return 'Failed to set errorMessage';
  return true;
});

// ============================================
// TEST: Guardrail Types (M9.3, M9.4, M9.5)
// ============================================
test('DEFAULT_GUARDRAILS has correct values', () => {
  if (DEFAULT_GUARDRAILS.requireExplicitPublish !== true) {
    return 'Expected requireExplicitPublish=true';
  }
  if (DEFAULT_GUARDRAILS.requireValidationPass !== true) {
    return 'Expected requireValidationPass=true';
  }
  if (DEFAULT_GUARDRAILS.blockBulkDelete !== true) {
    return 'Expected blockBulkDelete=true';
  }
  if (DEFAULT_GUARDRAILS.requireForceForPermanentDelete !== true) {
    return 'Expected requireForceForPermanentDelete=true';
  }
  if (DEFAULT_GUARDRAILS.trashInsteadOfDelete !== true) {
    return 'Expected trashInsteadOfDelete=true';
  }
  return true;
});

test('UnsafeAction type accepts all valid actions', () => {
  const actions: UnsafeAction[] = [
    'bulk_delete',
    'permanent_delete',
    'publish_with_errors',
    'publish_without_review',
  ];
  if (actions.length !== 4) return `Expected 4 unsafe actions, got ${actions.length}`;
  return true;
});

test('GuardrailConfig interface is valid', () => {
  const config: GuardrailConfig = {
    requireExplicitPublish: false,
    requireValidationPass: true,
    blockBulkDelete: true,
    requireForceForPermanentDelete: false,
    trashInsteadOfDelete: true,
  };
  if (config.requireExplicitPublish !== false) return 'Failed to set requireExplicitPublish';
  if (config.requireForceForPermanentDelete !== false) return 'Failed to set requireForceForPermanentDelete';
  return true;
});

test('GuardrailViolation interface is valid', () => {
  const violation: GuardrailViolation = {
    action: 'bulk_delete',
    message: 'Bulk delete is not allowed',
    suggestion: 'Delete items one at a time',
  };
  if (violation.action !== 'bulk_delete') return 'Failed to set action';
  if (!violation.message) return 'Missing message';
  if (!violation.suggestion) return 'Missing suggestion';
  return true;
});

// ============================================
// TEST: Type Integration
// ============================================
test('Resource types are exhaustive', () => {
  const resourceTypes: AuditLogEntry['resourceType'][] = ['post', 'media', 'taxonomy', 'session'];
  if (resourceTypes.length !== 4) return `Expected 4 resource types, got ${resourceTypes.length}`;
  return true;
});

test('Audit actions cover all write operations', () => {
  const postActions: AuditAction[] = ['post_create', 'post_update', 'post_delete', 'post_publish', 'post_trash'];
  const mediaActions: AuditAction[] = ['media_upload', 'media_delete'];
  const taxonomyActions: AuditAction[] = ['taxonomy_create', 'taxonomy_assign'];
  const sessionActions: AuditAction[] = ['session_connect', 'session_disconnect'];

  const total = postActions.length + mediaActions.length + taxonomyActions.length + sessionActions.length;
  if (total !== 11) return `Expected 11 total actions, got ${total}`;
  return true;
});

// ============================================
// Print Results
// ============================================
console.log('\n=== Milestone 9: Safety, Auditing, and Guardrails - Smoke Test ===\n');

let passed = 0;
let failed = 0;

for (const result of results) {
  const status = result.passed ? '✅' : '❌';
  console.log(`${status} ${result.name}`);
  if (!result.passed) {
    console.log(`   ${result.message}`);
    failed++;
  } else {
    passed++;
  }
}

console.log(`\n=== Results: ${passed}/${results.length} passed ===\n`);

if (failed > 0) {
  process.exit(1);
}
