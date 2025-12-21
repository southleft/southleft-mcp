# Southleft WordPress MCP

A remote MCP (Model Context Protocol) server running on Cloudflare Workers for AI-assisted WordPress content authoring.

## Current Status: Milestone 3 (CONTENT PLANNER)

This MCP provides **full read and write** access to WordPress content, taxonomies, and media, plus **AI-assisted content planning** from raw transcripts, notes, and outlines. All write operations support `dry_run=true` (default) for safe preview before execution.

## Overview

This MCP server enables Claude and other AI assistants to:
- Discover WordPress post types, Gutenberg blocks, and ACF schemas
- Read and search WordPress content
- View authoring templates
- Create, update, and delete posts (with dry_run support)
- Upload and manage media
- Manage taxonomies (categories, tags, custom taxonomies)
- **Plan content from raw input** - analyze transcripts, notes, or bullet points and generate structured content plans with Gutenberg blocks

## Technical Implementation

- **MCP SDK**: Uses `@modelcontextprotocol/sdk` with `WebStandardStreamableHTTPServerTransport`
- **Protocol**: MCP Streamable HTTP Transport (stateless per-request)
- **Runtime**: Cloudflare Workers with KV session storage
- **Framework**: Hono for HTTP routing
- **Auth**: OAuth 2.0 with PKCE for Claude Desktop; Basic Auth passthrough to WordPress

## Quick Start

### Prerequisites

- Node.js 20+
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/)
- A Cloudflare account
- A WordPress site with App Passwords enabled

### Installation

```bash
# Clone the repo
git clone https://github.com/southleft/southleft-mcp.git
cd southleft-mcp

# Install dependencies
npm install

# Copy environment example
cp .dev.vars.example .dev.vars
# Edit .dev.vars with your values
```

### Local Development

```bash
# Start the local dev server
npm run dev

# The server will be available at http://localhost:8787
```

### Deployment

```bash
# Create KV namespaces (first time only)
wrangler kv:namespace create SESSIONS
wrangler kv:namespace create SESSIONS --preview

# Update wrangler.toml with the namespace IDs

# Set secrets
wrangler secret put SESSION_SECRET

# Deploy
npm run deploy
```

## Connecting from Claude Desktop

1. In Claude Desktop settings, add a new MCP connector
2. Set the URL to `https://your-worker.workers.dev/mcp`
3. The OAuth flow will authenticate you with your WordPress credentials

## MCP Tools (Current)

### Health & Status
- `health` - Get server status, connection info, and WordPress site details
- `environments` - List available WordPress environments
- `switch_environment` - Switch to a different WordPress environment

### Schema Discovery
- `schema_get_post_types` - List all WordPress post types with their capabilities
- `schema_get_blocks` - List available Gutenberg blocks
- `schema_get_acf_schema` - Get ACF field groups for a post type
- `schema_get_templates` - Get authoring templates for content creation guidance

### Content (Read)
- `content_get_post` - Get a single post by ID or slug
- `content_search_posts` - Search posts with filters

### Content (Write) - All support `dry_run=true` (default)
- `content_create_post` - Create a new post/page/custom post type
- `content_update_post` - Update an existing post
- `content_delete_post` - Delete a post (trash or permanent)
- `content_set_status` - Change post status (draft, publish, pending, private, trash)

### Taxonomies
- `taxonomy_list` - List all taxonomies or by post type
- `taxonomy_get_terms` - Get terms for a taxonomy
- `taxonomy_create_term` - Create a new term (dry_run supported)
- `taxonomy_set_terms` - Set terms on a post (dry_run supported)

### Media
- `media_get` - Get a media item by ID
- `media_search` - Search the media library
- `media_upload` - Upload a new media file (dry_run supported)
- `media_update` - Update media metadata (dry_run supported)
- `media_attach` - Attach media to a post (dry_run supported)
- `media_set_featured` - Set featured image on a post (dry_run supported)

### Content Planner
- `plan_compose_content` - Analyze raw input (transcript, notes, bullet points) and produce a structured content plan with:
  - Gutenberg block tree ready for `content_create_post`
  - Taxonomy suggestions (categories, tags)
  - Content analysis (topics, key phrases, word count, read time)
  - Pre-rendered Gutenberg HTML

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     Claude Desktop / AI Client                   │
│                    (MCP Streamable HTTP Client)                  │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼ OAuth 2.0 + MCP over HTTPS
┌─────────────────────────────────────────────────────────────────┐
│              Cloudflare Worker (southleft-mcp)                   │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ MCP SDK Transport                                            ││
│  │ - WebStandardStreamableHTTPServerTransport                   ││
│  │ - McpServer with tool registration                           ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Hono Router                                                  ││
│  │ - /mcp (MCP transport endpoint)                              ││
│  │ - /connect (WordPress credential entry)                      ││
│  │ - /.well-known/* (OAuth & MCP discovery)                     ││
│  │ - /authorize, /token, /register (OAuth endpoints)            ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Session Store (Cloudflare KV)                                ││
│  │ - OAuth sessions and tokens                                  ││
│  │ - WordPress credentials (encrypted)                          ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼ WordPress REST API (Basic Auth)
┌─────────────────────────────────────────────────────────────────┐
│                        WordPress Site                            │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ WP REST API (/wp-json/wp/v2/*)                               ││
│  │ - Posts, Pages, Media, Taxonomies                            ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ ACF REST API (/wp-json/acf/v3/*)                             ││
│  │ - Field groups and schemas                                   ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Schema Plugin (/wp-json/southleft/v1/schema/*)               ││
│  │ - Block definitions, templates                               ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

## Roadmap

- [x] **Milestone 1**: MCP connection with read-only tools
- [x] **Milestone 2**: Write capabilities (create, update, delete posts; media; taxonomies) with dry_run support
- [x] **Milestone 3**: Content planner tool for AI-assisted authoring from transcripts and notes

## License

MIT - Southleft, LLC
