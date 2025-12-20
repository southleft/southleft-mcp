/**
 * Health check tool - returns version, env, and connection status
 */

import type { Config } from '../workers/config.js';
import type { Session } from '../session/types.js';
import { isSessionAuthenticated } from '../session/types.js';

export interface HealthResponse {
  status: 'healthy' | 'degraded' | 'unhealthy';
  version: string;
  environment: string;
  timestamp: string;
  connection: {
    authenticated: boolean;
    wpSiteUrl: string | null;
    wpUsername: string | null;
  };
  capabilities: {
    schemaDiscovery: boolean;
    contentRead: boolean;
    contentWrite: boolean;
    mediaUpload: boolean;
  };
}

export function createHealthResponse(config: Config, session: Session | null): HealthResponse {
  const isAuthenticated = session ? isSessionAuthenticated(session) : false;

  return {
    status: 'healthy',
    version: config.mcp.version,
    environment: config.server.environment,
    timestamp: new Date().toISOString(),
    connection: {
      authenticated: isAuthenticated,
      wpSiteUrl: session?.wpSiteUrl || null,
      wpUsername: session?.wpUsername || null,
    },
    capabilities: {
      // All capabilities require authentication
      schemaDiscovery: isAuthenticated,
      contentRead: isAuthenticated,
      contentWrite: isAuthenticated,
      mediaUpload: isAuthenticated,
    },
  };
}

/**
 * Health tool definition for MCP registration
 */
export const healthToolDefinition = {
  name: 'health',
  description: 'Get the health status of the Southleft MCP server, including version, environment, and WordPress connection status.',
  inputSchema: {
    type: 'object' as const,
    properties: {},
    required: [] as string[],
  },
};

/**
 * Execute health tool
 */
export function executeHealthTool(config: Config, session: Session | null): {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
} {
  const health = createHealthResponse(config, session);

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(health, null, 2),
      },
    ],
  };
}
