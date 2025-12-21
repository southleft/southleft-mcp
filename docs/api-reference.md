# API Reference

Complete reference for all MCP tools, their parameters, and response formats.

---

## Table of Contents

- [Health & Status](#health--status)
- [Schema Discovery](#schema-discovery)
- [Content Tools (Read)](#content-tools-read)
- [Content Tools (Write)](#content-tools-write)
- [Taxonomy Tools](#taxonomy-tools)
- [Media Tools](#media-tools)
- [Content Planner](#content-planner)

---

## Health & Status

### health

Get server status and WordPress connection info.

**Parameters**: None

**Response**:
```typescript
{
  status: 'connected' | 'disconnected';
  mcp_version: string;
  wp_site_url?: string;
  wp_user?: {
    id: number;
    username: string;
    display_name: string;
    roles: string[];
  };
  environment?: string;
  rate_limit?: {
    remaining: { minute: number; hour: number };
  };
}
```

---

### environments

List available WordPress environments.

**Parameters**: None

**Response**:
```typescript
{
  environments: Array<{
    name: string;
    url: string;
    is_active: boolean;
  }>;
}
```

---

### switch_environment

Switch to a different WordPress environment.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `environment` | `string` | Yes | Environment name (local, dev, test, live) |

**Response**:
```typescript
{
  success: boolean;
  environment: string;
  wp_site_url: string;
}
```

---

## Schema Discovery

### schema_get_post_types

List all WordPress post types.

**Parameters**: None

**Response**:
```typescript
{
  post_types: Array<{
    name: string;
    slug: string;
    rest_base: string;
    hierarchical: boolean;
    supports: string[];
    taxonomies: string[];
    capabilities: Record<string, string>;
  }>;
}
```

---

### schema_get_blocks

List available Gutenberg blocks.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `category` | `string` | No | Filter by block category |

**Response**:
```typescript
{
  blocks: Array<{
    name: string;
    title: string;
    description: string;
    category: string;
    attributes: Record<string, { type: string; default?: any }>;
    supports: Record<string, boolean>;
  }>;
}
```

---

### schema_get_acf_schema

Get ACF field groups for a post type.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `post_type` | `string` | Yes | Post type slug |

**Response**:
```typescript
{
  field_groups: Array<{
    key: string;
    title: string;
    fields: Array<{
      key: string;
      name: string;
      label: string;
      type: string;
      required: boolean;
      default_value?: any;
      instructions?: string;
      choices?: Record<string, string>;
      sub_fields?: Array<...>;
    }>;
  }>;
}
```

---

### schema_get_templates

Get authoring templates.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `post_type` | `string` | No | Filter by post type |

**Response**:
```typescript
{
  templates: Array<{
    id: string;
    name: string;
    post_type: string;
    sections: Array<{
      id: string;
      name: string;
      required: boolean;
      blocks: string[];
    }>;
    block_allowlist: string[];
  }>;
}
```

---

## Content Tools (Read)

### content_get_post

Get a single post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | No* | Post ID |
| `slug` | `string` | No* | Post slug |
| `post_type` | `string` | No | Post type (default: 'post') |

*One of `id` or `slug` required

**Response**:
```typescript
{
  id: number;
  title: string;
  slug: string;
  status: 'draft' | 'publish' | 'pending' | 'private' | 'trash';
  post_type: string;
  content: string;  // Raw block content
  excerpt: string;
  date: string;
  modified: string;
  author: number;
  featured_media: number;
  categories?: number[];
  tags?: number[];
  acf?: Record<string, any>;
  yoast_meta?: {
    title: string;
    description: string;
  };
  _links: {
    edit: string;
    view: string;
  };
}
```

---

### content_search_posts

Search posts with filters.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `search` | `string` | No | Search term |
| `post_type` | `string` | No | Post type filter |
| `status` | `string` | No | Status filter |
| `per_page` | `number` | No | Results per page (default: 10) |
| `page` | `number` | No | Page number (default: 1) |
| `orderby` | `string` | No | Order by field |
| `order` | `'asc' \| 'desc'` | No | Sort order |
| `categories` | `number[]` | No | Category IDs |
| `tags` | `number[]` | No | Tag IDs |
| `author` | `number` | No | Author ID |

**Response**:
```typescript
{
  posts: Array<{
    id: number;
    title: string;
    slug: string;
    status: string;
    date: string;
    excerpt: string;
    // ... same fields as content_get_post
  }>;
  total: number;
  pages: number;
}
```

---

## Content Tools (Write)

All write tools support `dry_run: true` (default) for preview.

### content_create_post

Create a new post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `title` | `string` | Yes | Post title |
| `content` | `string` | No | Block content (serialized) |
| `post_type` | `string` | No | Post type (default: 'post') |
| `status` | `string` | No | Status (default: 'draft') |
| `excerpt` | `string` | No | Post excerpt |
| `slug` | `string` | No | URL slug |
| `featured_media` | `number` | No | Featured image ID |
| `categories` | `number[]` | No | Category IDs |
| `tags` | `number[]` | No | Tag IDs |
| `acf` | `object` | No | ACF field values |
| `meta` | `object` | No | Post meta values |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response (dry_run: true)**:
```typescript
{
  dry_run: true;
  would_create: {
    title: string;
    slug: string;
    post_type: string;
    status: string;
    content_preview: string;
    // ... preview of all fields
  };
}
```

**Response (dry_run: false)**:
```typescript
{
  id: number;
  title: string;
  slug: string;
  status: string;
  wp_admin_edit_url: string;
  wp_view_url: string;
}
```

---

### content_update_post

Update an existing post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | Yes | Post ID |
| `title` | `string` | No | New title |
| `content` | `string` | No | New content |
| `excerpt` | `string` | No | New excerpt |
| `status` | `string` | No | New status |
| `featured_media` | `number` | No | Featured image ID |
| `categories` | `number[]` | No | Category IDs |
| `tags` | `number[]` | No | Tag IDs |
| `acf` | `object` | No | ACF field values |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**: Same structure as `content_create_post`

---

### content_delete_post

Delete a post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | Yes | Post ID |
| `force` | `boolean` | No | Permanently delete (default: false = trash) |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**:
```typescript
{
  id: number;
  deleted: boolean;
  action: 'trashed' | 'deleted';
  previous_status: string;
}
```

---

### content_set_status

Change post status.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | Yes | Post ID |
| `status` | `string` | Yes | New status |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Valid statuses**: `draft`, `publish`, `pending`, `private`, `trash`

**Response**:
```typescript
{
  id: number;
  previous_status: string;
  new_status: string;
  wp_view_url?: string;  // Only for publish status
}
```

---

## Taxonomy Tools

### taxonomy_list

List taxonomies.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `post_type` | `string` | No | Filter by post type |

**Response**:
```typescript
{
  taxonomies: Array<{
    name: string;
    slug: string;
    rest_base: string;
    hierarchical: boolean;
    post_types: string[];
  }>;
}
```

---

### taxonomy_get_terms

Get terms for a taxonomy.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `taxonomy` | `string` | Yes | Taxonomy slug |
| `search` | `string` | No | Search term |
| `parent` | `number` | No | Parent term ID |
| `per_page` | `number` | No | Results per page |

**Response**:
```typescript
{
  terms: Array<{
    id: number;
    name: string;
    slug: string;
    description: string;
    count: number;
    parent: number;
  }>;
  total: number;
}
```

---

### taxonomy_create_term

Create a new term.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `taxonomy` | `string` | Yes | Taxonomy slug |
| `name` | `string` | Yes | Term name |
| `slug` | `string` | No | URL slug |
| `description` | `string` | No | Term description |
| `parent` | `number` | No | Parent term ID |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**:
```typescript
{
  id: number;
  name: string;
  slug: string;
  taxonomy: string;
}
```

---

### taxonomy_set_terms

Set terms on a post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `post_id` | `number` | Yes | Post ID |
| `taxonomy` | `string` | Yes | Taxonomy slug |
| `terms` | `Array<number \| string>` | Yes | Term IDs or names |
| `append` | `boolean` | No | Append vs replace (default: false) |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**:
```typescript
{
  post_id: number;
  taxonomy: string;
  terms: Array<{
    id: number;
    name: string;
    is_new: boolean;
  }>;
}
```

---

## Media Tools

### media_get

Get a media item.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | Yes | Media ID |

**Response**:
```typescript
{
  id: number;
  title: string;
  alt_text: string;
  caption: string;
  description: string;
  media_type: string;
  mime_type: string;
  source_url: string;
  media_details: {
    width: number;
    height: number;
    file: string;
    sizes: Record<string, { width: number; height: number; source_url: string }>;
  };
}
```

---

### media_search

Search the media library.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `search` | `string` | No | Search term |
| `media_type` | `string` | No | Filter by type (image, video, etc.) |
| `mime_type` | `string` | No | Filter by MIME type |
| `per_page` | `number` | No | Results per page |
| `page` | `number` | No | Page number |

**Response**:
```typescript
{
  media: Array<{ /* same as media_get */ }>;
  total: number;
  pages: number;
}
```

---

### media_upload

Upload a media file.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `source` | `string` | Yes | Source type: `url`, `mcp-client-upload`, `base64` |
| `source_value` | `string` | Yes | URL, base64 data, or attachment reference |
| `filename` | `string` | No | Target filename |
| `title` | `string` | No | Media title |
| `alt_text` | `string` | No | Alt text |
| `caption` | `string` | No | Caption |
| `description` | `string` | No | Description |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**:
```typescript
{
  id: number;
  source_url: string;
  title: string;
  alt_text: string;
}
```

---

### media_update

Update media metadata.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | Yes | Media ID |
| `title` | `string` | No | New title |
| `alt_text` | `string` | No | New alt text |
| `caption` | `string` | No | New caption |
| `description` | `string` | No | New description |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**: Same as `media_get`

---

### media_attach

Attach media to a post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `media_id` | `number` | Yes | Media ID |
| `post_id` | `number` | Yes | Post ID |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**:
```typescript
{
  media_id: number;
  post_id: number;
  attached: boolean;
}
```

---

### media_set_featured

Set featured image on a post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `media_id` | `number` | Yes | Media ID |
| `post_id` | `number` | Yes | Post ID |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response**:
```typescript
{
  post_id: number;
  featured_media: number;
  media_url: string;
}
```

---

## Content Planner

### plan_compose_content

Create a structured content plan from raw input.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `post_type` | `string` | No | Post type (default: 'project') |
| `title` | `string` | Yes | Content title |
| `intent` | `string` | No | Content intent (see valid values below) |
| `raw_text` | `string` | No* | Unstructured text input |
| `facts` | `object` | No* | Structured facts object |
| `taxonomies` | `object` | No | Taxonomy term assignments |
| `assets` | `array` | No | Media assets to include |

*At least one of `raw_text` or `facts` required

**Intent values by post type**:
- `project`: `case_study`, `announcement`, `thought_leadership`
- `post`: `how_to`, `opinion`, `news`, `tutorial`
- `page`: `landing`, `about`, `contact`, `services`

**Assets format**:
```typescript
{
  source: 'url' | 'mcp-client-upload' | 'wp-media-id';
  source_value: string;
  type: 'image' | 'video' | 'document';
  caption?: string;
  alt_text?: string;
  featured?: boolean;
}
```

**Response**:
```typescript
{
  template_id: string;
  post_type: string;
  title: string;
  slug: string;
  block_tree: Array<{
    blockName: string;
    attrs: Record<string, any>;
    innerHTML: string;
    innerBlocks?: Array<...>;
  }>;
  acf_payload: Record<string, any>;
  taxonomy_suggestions: Record<string, Array<{
    term_name: string;
    term_slug: string;
    term_id?: number;
    is_new: boolean;
    confidence: 'high' | 'medium' | 'low';
  }>>;
  media_plan: Array<{
    asset_index: number;
    usage: 'featured' | 'inline' | 'gallery';
    suggested_alt: string;
    media_id?: number;
  }>;
  seo_metadata: {
    meta_title: string;
    meta_description: string;
    og_image_id?: number;
  };
  validation: {
    is_valid: boolean;
    errors: string[];
    warnings: string[];
    missing_required: string[];
    confidence_notes: string[];
  };
}
```

---

### content_create_from_plan

Apply a content plan to create a post.

**Parameters**:
| Name | Type | Required | Description |
|------|------|----------|-------------|
| `plan` | `ContentPlan` | Yes | Plan from `plan_compose_content` |
| `dry_run` | `boolean` | No | Preview mode (default: true) |

**Response (dry_run: true)**:
```typescript
{
  dry_run: true;
  would_create: {
    title: string;
    slug: string;
    post_type: string;
    status: 'draft';
    block_count: number;
    taxonomies_to_assign: Record<string, string[]>;
    media_to_upload: number;
    seo_fields: {
      meta_title: string;
      meta_description: string;
    };
  };
  validation: {
    is_valid: boolean;
    errors: string[];
    warnings: string[];
  };
}
```

**Response (dry_run: false)**:
```typescript
{
  post_id: number;
  title: string;
  slug: string;
  status: 'draft';
  wp_admin_edit_url: string;
  wp_preview_url: string;
  created_terms: Array<{
    taxonomy: string;
    term_name: string;
    term_id: number;
  }>;
  uploaded_media: Array<{
    original_index: number;
    media_id: number;
    source_url: string;
  }>;
}
```

---

## Type Definitions

For complete TypeScript type definitions, see [`src/workers/types.ts`](../src/workers/types.ts).
