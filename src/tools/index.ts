/**
 * MCP Tool Registration
 *
 * This module registers all available tools with the MCP server.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Config } from '../workers/config.js';
import type { Session, SessionStore } from '../session/types.js';
import { isSessionAuthenticated } from '../session/types.js';
import { healthToolDefinition, executeHealthTool } from './health.js';

/**
 * Get the WordPress site connect URL for unauthenticated tool responses
 */
function getConnectUrl(config: Config, session: Session | null): string {
  const sessionId = session?.id || 'new';
  return `${config.server.baseUrl}/connect?session=${sessionId}`;
}

/**
 * Create an unauthenticated response with connect link
 */
function createUnauthenticatedResponse(config: Config, session: Session | null) {
  const connectUrl = getConnectUrl(config, session);
  return {
    content: [
      {
        type: 'text' as const,
        text: `Authentication required. Please connect your WordPress site first.\n\nConnect URL: ${connectUrl}`,
      },
    ],
    isError: true,
  };
}

/**
 * Register all MCP tools on the server
 */
export function registerTools(
  server: McpServer,
  session: Session | null,
  sessionStore: SessionStore,
  config: Config
): void {
  // Health tool - always available, no auth required
  server.tool(
    healthToolDefinition.name,
    healthToolDefinition.description,
    {},
    async () => {
      return executeHealthTool(config, session);
    }
  );

  // Schema tools - require authentication
  server.tool(
    'schema_get_post_types',
    'Get all registered WordPress post types with their taxonomies and capabilities.',
    {},
    async () => {
      if (!session || !isSessionAuthenticated(session)) {
        return createUnauthenticatedResponse(config, session);
      }
      // TODO: Implement in Milestone 2
      return {
        content: [{ type: 'text', text: 'Not implemented yet. Coming in Milestone 2.' }],
      };
    }
  );

  server.tool(
    'schema_get_blocks',
    'Get all registered Gutenberg blocks with their attributes and supports.',
    {},
    async () => {
      if (!session || !isSessionAuthenticated(session)) {
        return createUnauthenticatedResponse(config, session);
      }
      // TODO: Implement in Milestone 2
      return {
        content: [{ type: 'text', text: 'Not implemented yet. Coming in Milestone 2.' }],
      };
    }
  );

  server.tool(
    'schema_get_acf_schema',
    'Get ACF field groups and fields for a specific post type.',
    {
      post_type: z.string().describe('The post type to get ACF schema for (e.g., "post", "page", "project")'),
    },
    async ({ post_type }) => {
      if (!session || !isSessionAuthenticated(session)) {
        return createUnauthenticatedResponse(config, session);
      }
      // TODO: Implement in Milestone 2
      return {
        content: [{ type: 'text', text: `ACF schema for post type "${post_type}" - Not implemented yet. Coming in Milestone 2.` }],
      };
    }
  );

  server.tool(
    'schema_get_templates',
    'Get available content authoring templates with their block sequences and required sections.',
    {},
    async () => {
      if (!session || !isSessionAuthenticated(session)) {
        return createUnauthenticatedResponse(config, session);
      }
      // TODO: Implement in Milestone 2
      return {
        content: [{ type: 'text', text: 'Not implemented yet. Coming in Milestone 2.' }],
      };
    }
  );

  // Content read tools
  server.tool(
    'content_get_post',
    'Get a WordPress post by ID or slug.',
    {
      id: z.number().optional().describe('Post ID'),
      slug: z.string().optional().describe('Post slug'),
      post_type: z.string().optional().describe('Post type (default: "post")'),
    },
    async ({ id, slug, post_type }) => {
      if (!session || !isSessionAuthenticated(session)) {
        return createUnauthenticatedResponse(config, session);
      }
      // TODO: Implement in Milestone 2
      return {
        content: [{ type: 'text', text: `Get post ${id || slug} - Not implemented yet. Coming in Milestone 2.` }],
      };
    }
  );

  server.tool(
    'content_search_posts',
    'Search WordPress posts with filters.',
    {
      search: z.string().optional().describe('Search query'),
      post_type: z.string().optional().describe('Post type to search (default: "post")'),
      status: z.string().optional().describe('Post status filter (draft, publish, etc.)'),
      per_page: z.number().optional().describe('Results per page (default: 10, max: 100)'),
    },
    async () => {
      if (!session || !isSessionAuthenticated(session)) {
        return createUnauthenticatedResponse(config, session);
      }
      // TODO: Implement in Milestone 2
      return {
        content: [{ type: 'text', text: 'Search posts - Not implemented yet. Coming in Milestone 2.' }],
      };
    }
  );
}
