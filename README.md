# Southleft WordPress MCP

A remote MCP (Model Context Protocol) server running on Cloudflare Workers for AI-assisted WordPress content authoring.

## Current Status: v1.0 Complete

This MCP provides **full read and write** access to WordPress content, taxonomies, and media, plus **AI-assisted content planning** with comprehensive safety features. All write operations support `dry_run=true` (default) for safe preview before execution.

### Features

- **Multi-Post-Type Templates**: Support for projects, posts (articles), and pages (landing pages)
- **Rich Media Uploads**: Upload images and videos from URLs directly into WordPress media library
- **SEO & Yoast Integration**: Auto-generated meta titles, descriptions, and OG images
- **Pattern Analysis**: Learn from existing content to match site style and block preferences
- **Safety Features**: Rate limiting, audit logging, and guardrails for dangerous operations
- **Reversibility**: Trash instead of permanent delete by default

## Overview

This MCP server enables Claude and other AI assistants to:
- **Discover** WordPress post types, Gutenberg blocks, and ACF schemas
- **Read and search** WordPress content
- **Plan content** from raw transcripts, notes, or bullet points
- **Create, update, and delete** posts with dry_run safety
- **Upload and manage** media with proper metadata
- **Manage taxonomies** with smart term matching
- **Set SEO metadata** via Yoast integration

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
wrangler kv:namespace create AUDIT_LOGS
wrangler kv:namespace create AUDIT_LOGS --preview

# Update wrangler.toml with the namespace IDs

# Set secrets
wrangler secret put SESSION_SECRET

# Deploy
npm run deploy
```

### Connecting from Claude Desktop

1. In Claude Desktop settings, add a new MCP connector
2. Set the URL to `https://your-worker.workers.dev/mcp`
3. The OAuth flow will authenticate you with your WordPress credentials

---

## Common Workflows

### 1. Create a Project Case Study

```
You: "Create a case study for our TechRetail project. Client: TechRetail Inc.
     We redesigned their e-commerce platform over 6 months.
     Problem: 8-second load times.
     Solution: React/Next.js headless rebuild.
     Results: 75% faster, 300% conversion increase."

Claude uses: plan_compose_content → content_create_from_plan (dry_run=true) →
             content_create_from_plan (dry_run=false) → [optional] content_set_status
```

### 2. Write a Blog Article

```
You: "Write a blog post about React performance optimization tips.
      Include sections on memoization, lazy loading, and bundle splitting."

Claude uses: plan_compose_content (post_type: "post", intent: "how_to") →
             content_create_from_plan
```

### 3. Create a Landing Page

```
You: "Create a landing page for our consulting services with a hero section,
      benefits list, testimonials, and a CTA."

Claude uses: plan_compose_content (post_type: "page", intent: "landing") →
             content_create_from_plan
```

### 4. Upload Images from URLs

```
You: "Use this image for the hero: https://images.unsplash.com/photo-123.jpg"

Claude uses: media_upload (source: "url") → content_create_post (with media ID)
```

**Note:** Chat-attached images cannot be directly passed to MCP tools (protocol limitation). Use public URLs instead—the image will be fetched and imported into WordPress media library.

### 5. Manage Taxonomies

```
You: "Tag this post with React, Next.js, and add it to the Web Development category"

Claude uses: taxonomy_get_terms → taxonomy_set_terms
```

---

## MCP Tools Reference

### Health & Status
| Tool | Description |
|------|-------------|
| `health` | Get server status, connection info, and WordPress site details |
| `environments` | List available WordPress environments |
| `switch_environment` | Switch to a different WordPress environment |

### Schema Discovery
| Tool | Description |
|------|-------------|
| `schema_get_post_types` | List all WordPress post types with their capabilities |
| `schema_get_blocks` | List available Gutenberg blocks (filter by namespace, category) |
| `schema_get_acf_schema` | Get ACF field groups for a post type |
| `schema_get_templates` | Get authoring templates for content creation guidance |
| `schema_analyze_patterns` | Analyze existing content to learn block usage patterns and preferences |

### Content (Read)
| Tool | Description |
|------|-------------|
| `content_get_post` | Get a single post by ID or slug |
| `content_search_posts` | Search posts with filters |

### Content (Write) - All support `dry_run=true` (default)
| Tool | Description |
|------|-------------|
| `content_create_post` | Create a new post/page/custom post type |
| `content_update_post` | Update an existing post |
| `content_delete_post` | Delete a post (trash by default, force=true for permanent) |
| `content_set_status` | Change post status (draft, publish, pending, private, trash) |

### Taxonomies
| Tool | Description |
|------|-------------|
| `taxonomy_list` | List all taxonomies or by post type |
| `taxonomy_get_terms` | Get terms for a taxonomy |
| `taxonomy_create_term` | Create a new term (dry_run supported) |
| `taxonomy_set_terms` | Set terms on a post (dry_run supported) |

### Media
| Tool | Description |
|------|-------------|
| `media_get` | Get a media item by ID |
| `media_search` | Search the media library |
| `media_upload` | Upload a new media file from URL or base64 (dry_run supported) |
| `media_update` | Update media metadata (dry_run supported) |
| `media_attach` | Attach media to a post (dry_run supported) |
| `media_set_featured` | Set featured image on a post (dry_run supported) |

---

## Media Upload Workflows

The MCP supports multiple ways to upload images and videos to WordPress.

### Option 1: URL-Based Upload (Recommended for Chat Interfaces)

Upload images from any public URL. The file is fetched and imported into WordPress media library.

```json
{
  "source": "url",
  "source_value": "https://images.unsplash.com/photo-1551434678-e076c223a692?w=1200",
  "filename": "team-collaboration.jpg",
  "title": "Team Collaboration",
  "alt_text": "Team members collaborating in modern office"
}
```

**Features:**
- Auto-detects filename from URL path
- Auto-detects MIME type from response headers
- 30-second timeout for large files
- 10MB file size limit
- HTTPS URLs required

**Supported sources:** Unsplash, Pexels, Dropbox public links, S3 public URLs, any CDN

### Option 2: Base64 Upload (CLI Only)

For CLI environments, convert local files to base64:

```bash
# Convert image to base64
base64 -i photo.jpg | pbcopy
```

Then use:
```json
{
  "source": "base64",
  "file_base64": "[paste base64 data]",
  "filename": "photo.jpg",
  "mime_type": "image/jpeg",
  "title": "Photo Title",
  "alt_text": "Description of the photo"
}
```

### Option 3: Reuse Existing Media

Search the WordPress media library for existing assets:

```json
// Search for existing images
media_search: { "search": "team meeting", "media_type": "image" }

// Returns media IDs you can reference in content
```

### Video Upload

Videos work the same way as images:

```json
{
  "source": "url",
  "source_value": "https://videos.pexels.com/video-files/3129671/3129671-sd_640_360_30fps.mp4",
  "filename": "team-meeting.mp4",
  "title": "Team Meeting Video",
  "alt_text": "Short video of team collaboration"
}
```

**Supported formats:** MP4, MOV, WebM (whatever WordPress allows)

### Complete Workflow Example

Here's a full workflow creating a blog post with multiple images and video:

```
1. Upload images from URLs:
   media_upload (source: "url", "https://unsplash.com/...") → returns media_id: 3247
   media_upload (source: "url", "https://unsplash.com/...") → returns media_id: 3248
   media_upload (source: "url", "https://pexels.com/video/...") → returns media_id: 3250

2. Create post with media references:
   content_create_post:
     - featured_media: 3247
     - content: includes wp:image blocks with id:3248
     - content: includes wp:video block with id:3250

3. Post is created with all media properly attached and rendered
```

### Real-World Rich Media Example

This example creates a complete article with hero image, inline video, article image, YouTube embed, and taxonomy:

```
Step 1: Upload media assets
─────────────────────────────────────────────────────────────────
media_upload:
  source: "url"
  source_value: "https://cdn.example.com/hero-image.png"
  title: "Article Hero"
  alt_text: "Hero image description"
  caption: "Caption for the hero image"
→ Returns: media_id: 3253

media_upload:
  source: "url"
  source_value: "https://cdn.example.com/video.mp4"
  title: "Explainer Video"
→ Returns: media_id: 3252

media_upload:
  source: "url"
  source_value: "https://cdn.example.com/inline-image.jpg"
  title: "Supporting Image"
  alt_text: "Description for accessibility"
→ Returns: media_id: 3254

Step 2: Create taxonomy terms (if needed)
─────────────────────────────────────────────────────────────────
taxonomy_create_term:
  taxonomy: "category"
  name: "Investments"
  dry_run: false
→ Returns: term_id: 75

taxonomy_create_term:
  taxonomy: "post_tag"
  name: "Finance"
  dry_run: false
→ Returns: term_id: 76

Step 3: Create the post with all media
─────────────────────────────────────────────────────────────────
content_create_post:
  post_type: "post"
  title: "Why Companies Must Invest in Design Systems"
  status: "draft"
  featured_media: 3253
  categories: [55, 75]
  tags: [76, 77, 78]
  content: |
    <!-- wp:paragraph -->
    <p>Introduction paragraph...</p>
    <!-- /wp:paragraph -->

    <!-- wp:video {"id":3252} -->
    <figure class="wp-block-video">
      <video controls src="https://site.com/wp-content/uploads/video.mp4"></video>
      <figcaption>Video caption here</figcaption>
    </figure>
    <!-- /wp:video -->

    <!-- wp:image {"id":3254} -->
    <figure class="wp-block-image">
      <img src="https://site.com/wp-content/uploads/image.jpg" alt="Alt text"/>
      <figcaption>Image caption</figcaption>
    </figure>
    <!-- /wp:image -->

    <!-- wp:embed {"url":"https://www.youtube.com/watch?v=VIDEO_ID","type":"video","providerNameSlug":"youtube"} -->
    <figure class="wp-block-embed is-type-video is-provider-youtube">
      <div class="wp-block-embed__wrapper">
        https://www.youtube.com/watch?v=VIDEO_ID
      </div>
    </figure>
    <!-- /wp:embed -->
  dry_run: false
→ Returns: post_id: 3255, edit_url, permalink
```

### Why Chat Attachments Don't Work Directly

The MCP protocol currently has no mechanism to pass user-attached images from chat interfaces (Claude Desktop, browser chat) to MCP tools. This is a [known limitation](https://github.com/modelcontextprotocol/specification/issues/155) being tracked as a P0 priority.

**Workaround:** Upload images to a public URL first (Unsplash, Imgur, Dropbox, your CDN), then share the URL in chat. The `media_upload` tool will fetch and import it into WordPress.

---

### Content Planner
| Tool | Description |
|------|-------------|
| `plan_compose_content` | Analyze raw input and produce a structured content plan with blocks, ACF, taxonomy suggestions, and SEO metadata |
| `content_create_from_plan` | Apply a plan to create a draft post |

---

## Content Planning

### Supported Post Types

| Post Type | Template | Intents |
|-----------|----------|---------|
| `project` | Project Template v1 | `case_study`, `announcement`, `thought_leadership` |
| `post` | Article Template v1 | `how_to`, `opinion`, `news`, `tutorial` |
| `page` | Landing Page Template v1 | `landing`, `about`, `contact`, `services` |

### Example: Project Case Study

```json
{
  "post_type": "project",
  "title": "E-commerce Platform Redesign for TechRetail Inc.",
  "intent": "case_study",
  "raw_text": "We worked with TechRetail Inc. over 6 months...",
  "facts": {
    "client_name": "TechRetail Inc.",
    "timeframe": "6 months",
    "problem": "Legacy platform with 8-second load times",
    "approach": "Headless commerce rebuild using React/Next.js",
    "outcomes": ["75% faster load times", "300% conversion increase"]
  },
  "taxonomies": {
    "capability": ["Web Development", "E-commerce"],
    "industry": ["Retail"]
  },
  "assets": [
    {
      "source": "url",
      "source_value": "https://example.com/screenshot.png",
      "type": "image",
      "caption": "Redesigned homepage",
      "featured": true
    }
  ]
}
```

### Example: Blog Article

```json
{
  "post_type": "post",
  "title": "10 React Performance Tips for 2024",
  "intent": "how_to",
  "raw_text": "React performance optimization starts with...",
  "taxonomies": {
    "category": ["Web Development"],
    "post_tag": ["React", "Performance", "JavaScript"]
  }
}
```

### Example: Landing Page

```json
{
  "post_type": "page",
  "title": "Transform Your Digital Presence",
  "intent": "landing",
  "raw_text": "Our consulting services help businesses...",
  "facts": {
    "value_proposition": "Expert digital transformation consulting",
    "benefits": ["Faster time to market", "Reduced costs", "Better UX"],
    "social_proof": ["50+ successful projects", "100% client satisfaction"],
    "cta_text": "Schedule a Consultation"
  }
}
```

### Block Allowlist

**Project/Post templates:**
- `core/heading`, `core/paragraph`, `core/list`, `core/list-item`, `core/quote`
- `core/image`, `core/gallery`, `core/video`
- `core/group`, `core/columns`, `core/column`, `core/separator`

**Page templates (additional):**
- `core/buttons`, `core/button`
- `core/cover`

---

## SEO & Yoast Integration

Content plans automatically include SEO metadata:

```json
{
  "seo_metadata": {
    "meta_title": "E-commerce Platform Redesign | TechRetail Case Study",
    "meta_description": "How we helped TechRetail achieve 75% faster load times...",
    "og_image_id": 123
  }
}
```

- **Meta title**: Auto-generated, max 60 characters
- **Meta description**: Auto-generated from content, max 160 characters
- **OG Image**: Featured image or first image in content

If Yoast SEO is not installed, metadata fields are gracefully skipped.

---

## Safety Features

### Rate Limiting

Requests are limited to prevent abuse:
- **200 requests per minute** (configurable via `RATE_LIMIT_PER_MINUTE`)
- **5000 requests per hour** (configurable via `RATE_LIMIT_PER_HOUR`)

When exceeded, a `429 Too Many Requests` response is returned with `Retry-After` header.

### Audit Logging

All write operations are logged with:
- Session and user identification
- Action type (create, update, delete, publish, etc.)
- Resource type and ID
- Before/after state for updates
- Timestamp and success status

Logs are retained for 90 days in Cloudflare KV.

### Guardrails

| Protection | Behavior |
|------------|----------|
| Bulk delete | Blocked - delete items one at a time |
| Permanent delete | Requires `force: true` flag |
| Publish with errors | Blocked - fix validation errors first |
| Auto-publish | Never - use `content_set_status` explicitly |

### Reversibility

- **Delete defaults to trash** - posts go to trash, not permanent deletion
- **Before-state preserved** - audit logs capture state before updates
- **Recovery steps documented** - trash items can be restored in WordPress

---

## Troubleshooting

### Common Issues

#### "Rate limit exceeded"
You've made too many requests. Wait for the time indicated in the `Retry-After` header.

#### "Guardrail violation: bulk_delete"
Bulk delete is blocked for safety. Delete items one at a time.

#### "Cannot publish content with validation errors"
Fix the validation errors shown in the response before publishing.

#### "Term not found: X"
The taxonomy term doesn't exist. Either create it with `taxonomy_create_term` or check for typos.

#### "Yoast fields not set"
Yoast SEO plugin may not be installed on the WordPress site. SEO fields are skipped gracefully.

#### "Permanent delete requires force flag"
Add `force: true` to your delete request to permanently delete instead of trashing.

### Validation Warnings

Warnings don't prevent creation but indicate potential issues:
- **Missing alt text** - Add alt text for accessibility
- **SEO title too long** - Keep under 60 characters
- **SEO description too long** - Keep under 160 characters
- **Near-duplicate term** - Similar term exists, may want to use that instead

---

## Architecture

```
+-------------------------------------------------------------------+
|                     Claude Desktop / AI Client                     |
|                    (MCP Streamable HTTP Client)                    |
+-------------------------------------------------------------------+
                                |
                                v OAuth 2.0 + MCP over HTTPS
+-------------------------------------------------------------------+
|              Cloudflare Worker (southleft-mcp)                     |
|  +---------------------------------------------------------------+ |
|  | MCP SDK Transport                                              | |
|  | - WebStandardStreamableHTTPServerTransport                     | |
|  | - McpServer with tool registration                             | |
|  +---------------------------------------------------------------+ |
|  +---------------------------------------------------------------+ |
|  | Safety Layer (M9)                                              | |
|  | - Rate limiting (200/min, 5000/hour)                           | |
|  | - Audit logging (90-day retention)                             | |
|  | - Guardrails (bulk delete, force delete, publish)              | |
|  +---------------------------------------------------------------+ |
|  +---------------------------------------------------------------+ |
|  | Hono Router                                                    | |
|  | - /mcp (MCP transport endpoint)                                | |
|  | - /connect (WordPress credential entry)                        | |
|  | - /.well-known/* (OAuth & MCP discovery)                       | |
|  | - /authorize, /token, /register (OAuth endpoints)              | |
|  +---------------------------------------------------------------+ |
|  +---------------------------------------------------------------+ |
|  | Session Store (Cloudflare KV)                                  | |
|  | - OAuth sessions and tokens                                    | |
|  | - WordPress credentials (encrypted)                            | |
|  | - Rate limit state                                             | |
|  | - Audit logs                                                   | |
|  +---------------------------------------------------------------+ |
+-------------------------------------------------------------------+
                                |
                                v WordPress REST API (Basic Auth)
+-------------------------------------------------------------------+
|                        WordPress Site                              |
|  +---------------------------------------------------------------+ |
|  | WP REST API (/wp-json/wp/v2/*)                                 | |
|  | - Posts, Pages, Media, Taxonomies                              | |
|  +---------------------------------------------------------------+ |
|  +---------------------------------------------------------------+ |
|  | ACF REST API (/wp-json/acf/v3/*)                               | |
|  | - Field groups and schemas                                     | |
|  +---------------------------------------------------------------+ |
|  +---------------------------------------------------------------+ |
|  | Yoast REST API                                                 | |
|  | - SEO metadata fields                                          | |
|  +---------------------------------------------------------------+ |
|  +---------------------------------------------------------------+ |
|  | Schema Plugin (/wp-json/southleft/v1/schema/*)                 | |
|  | - Block definitions, templates                                 | |
|  +---------------------------------------------------------------+ |
+-------------------------------------------------------------------+
```

---

## Running Tests

```bash
# Planner tests
npx tsx tests/planner.test.ts

# Multi-template smoke test (M8)
npx tsx tests/smoke-test-templates-m8.ts

# Safety smoke test (M9)
npx tsx tests/smoke-test-safety-m9.ts
```

---

## Roadmap

- [x] **Milestone 1**: MCP connection with read-only tools
- [x] **Milestone 2**: Write capabilities with dry_run support
- [x] **Milestone 3**: Content planner (plan_compose_content)
- [x] **Milestone 3.5**: Gated apply step (content_create_from_plan)
- [x] **Milestone 4**: Real-World Smoke Test Workflows
- [x] **Milestone 5**: Asset Upload UX
- [x] **Milestone 6**: Taxonomy & Term Matching Hardening
- [x] **Milestone 7**: SEO & Yoast Metadata Support
- [x] **Milestone 8**: Multi-Post-Type Templates
- [x] **Milestone 9**: Safety, Auditing, and Guardrails
- [x] **Milestone 10**: Developer Ergonomics & Documentation

See [docs/ROADMAP.md](docs/ROADMAP.md) for detailed task breakdown.

---

## License

MIT - Southleft, LLC
