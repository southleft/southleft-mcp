/**
 * Configuration loader for Cloudflare Workers
 */

import type { Env } from './types.js';

export interface Config {
  server: {
    environment: 'development' | 'staging' | 'production';
    logLevel: 'debug' | 'info' | 'warn' | 'error';
    baseUrl: string;
  };
  security: {
    allowedOrigins: string[];
    sessionSecret: string;
    sessionTtlHours: number;
  };
  wordpress: {
    defaultSiteUrl?: string;
  };
  mcp: {
    name: string;
    version: string;
  };
  // Raw env for accessing environment URL presets
  env: Env;
}

export function loadWorkersConfig(env: Env, request: Request): Config {
  const url = new URL(request.url);
  const baseUrl = `${url.protocol}//${url.host}`;

  return {
    server: {
      environment: (env.ENVIRONMENT || 'development') as Config['server']['environment'],
      logLevel: (env.LOG_LEVEL || 'info') as Config['server']['logLevel'],
      baseUrl,
    },
    security: {
      allowedOrigins: (env.ALLOWED_ORIGINS || 'https://claude.ai').split(',').map(s => s.trim()),
      sessionSecret: env.SESSION_SECRET || (() => { throw new Error('SESSION_SECRET environment variable is required'); })(),
      sessionTtlHours: parseInt(env.SESSION_TTL_HOURS || '24', 10),
    },
    wordpress: {
      defaultSiteUrl: env.WP_SITE_URL || undefined,
    },
    mcp: {
      name: 'southleft-mcp',
      version: '0.1.0',
    },
    env,
  };
}

/**
 * Get the package version from environment or default
 */
export function getVersion(): string {
  return '0.1.0';
}
