# Southleft WordPress MCP

A remote MCP (Model Context Protocol) server running on Cloudflare Workers for AI-assisted WordPress content authoring.

## Overview

This MCP server enables Claude and other AI assistants to:
- Discover WordPress post types, Gutenberg blocks, and ACF schemas
- Read and search WordPress content
- Create and update drafts (with dry_run support)
- Upload and attach media
- Plan content from transcripts and notes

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

## Connecting WordPress

1. Navigate to the MCP server's `/connect` endpoint
2. Enter your WordPress site URL
3. Generate an App Password in WordPress (Users → Profile → Application Passwords)
4. Enter your username and app password
5. The returned session ID is your Bearer token for MCP requests

## MCP Tools

### Health & Status
- `health` - Get server status and connection info

### Schema Discovery (Milestone 2)
- `schema_get_post_types` - List WordPress post types
- `schema_get_blocks` - List Gutenberg blocks
- `schema_get_acf_schema` - Get ACF fields for a post type
- `schema_get_templates` - Get authoring templates

### Content (Milestone 2+)
- `content_get_post` - Get post by ID/slug
- `content_search_posts` - Search posts

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Claude / MCP Client                       │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│              Cloudflare Worker (southleft-mcp)                   │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Hono Router                                                  ││
│  │ - /mcp (MCP transport)                                       ││
│  │ - /connect (WordPress auth)                                  ││
│  │ - /.well-known/* (OAuth discovery)                          ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Session Store (Cloudflare KV)                                ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                        WordPress Site                            │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ WP REST API (/wp-json/wp/v2/*)                              ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Schema Plugin (/wp-json/southleft/v1/schema/*)              ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

## License

MIT - Southleft, LLC
