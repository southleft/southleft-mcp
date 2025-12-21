/**
 * WordPress REST API Types
 */

// Post type schema
export interface WPPostType {
  name: string;
  label: string;
  labels: {
    singular_name: string;
    add_new: string;
    add_new_item: string;
    edit_item: string;
    new_item: string;
    view_item: string;
    search_items: string;
    not_found: string;
  };
  description: string;
  public: boolean;
  hierarchical: boolean;
  rest_base: string;
  rest_namespace: string;
  supports: string[];
  taxonomies: WPTaxonomy[];
  capabilities: Record<string, string>;
  has_archive: boolean | string;
  rewrite: Record<string, unknown> | false;
  menu_icon: string | null;
}

export interface WPTaxonomy {
  name: string;
  label: string;
  hierarchical: boolean;
  rest_base: string;
  rest_namespace: string;
}

export interface WPPostTypesResponse {
  post_types: WPPostType[];
  count: number;
}

// Block schema
export interface WPBlockAttribute {
  type: string;
  default?: unknown;
  enum?: string[];
  source?: string;
  selector?: string;
  attribute?: string;
}

export interface WPBlockVariation {
  name: string;
  title: string;
  description: string;
  icon?: string;
  isDefault: boolean;
  attributes: Record<string, unknown>;
  innerBlocks: unknown[];
  scope: string[];
}

export interface WPBlock {
  name: string;
  title: string;
  description: string;
  category: string;
  icon: string | { src: string; background?: string; foreground?: string };
  keywords: string[];
  attributes: Record<string, WPBlockAttribute>;
  supports: Record<string, unknown>;
  styles: Array<{ name: string; label: string; isDefault?: boolean }>;
  variations: WPBlockVariation[];
  parent: string[];
  ancestor: string[];
  allowed_blocks: string[];
  example: Record<string, unknown> | null;
  uses_context: string[];
  provides_context: Record<string, string>;
  is_dynamic: boolean;
  api_version: number;
}

export interface WPBlocksResponse {
  blocks: WPBlock[];
  grouped: Record<string, string[]>;
  count: number;
  namespaces: string[];
}

// ACF schema
export interface ACFField {
  key: string;
  name: string;
  label: string;
  type: string;
  instructions: string;
  required: boolean;
  default_value?: unknown;
  choices?: Record<string, string>;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  maxlength?: number;
  return_format?: string;
  multiple?: boolean;
  allow_null?: boolean;
  sub_fields?: ACFField[];
  layouts?: ACFLayout[];
}

export interface ACFLayout {
  key: string;
  name: string;
  label: string;
  sub_fields: ACFField[];
}

export interface ACFFieldGroup {
  key: string;
  title: string;
  description: string;
  menu_order: number;
  position: string;
  style: string;
  active: boolean;
  fields: ACFField[];
}

export interface WPACFResponse {
  post_type: string;
  field_groups: ACFFieldGroup[];
  count: number;
}

// WordPress post
export interface WPPost {
  id: number;
  date: string;
  date_gmt: string;
  modified: string;
  modified_gmt: string;
  slug: string;
  status: string;
  type: string;
  link: string;
  title: { rendered: string; raw?: string };
  content: { rendered: string; raw?: string; protected: boolean };
  excerpt: { rendered: string; raw?: string; protected: boolean };
  author: number;
  featured_media: number;
  comment_status: string;
  ping_status: string;
  template: string;
  meta: Record<string, unknown>;
  categories?: number[];
  tags?: number[];
  acf?: Record<string, unknown>;
}

export interface WPPostsSearchParams {
  search?: string;
  post_type?: string;
  status?: string;
  per_page?: number;
  page?: number;
  orderby?: string;
  order?: 'asc' | 'desc';
}

// Post creation/update params
export interface WPPostCreateParams {
  title: string;
  content?: string;
  excerpt?: string;
  status?: 'draft' | 'publish' | 'pending' | 'private' | 'future';
  slug?: string;
  author?: number;
  featured_media?: number;
  categories?: number[];
  tags?: number[];
  meta?: Record<string, unknown>;
  acf?: Record<string, unknown>;
  template?: string;
  date?: string;
}

export interface WPPostUpdateParams extends Partial<WPPostCreateParams> {
  id: number;
}

// Media types
export interface WPMedia {
  id: number;
  date: string;
  date_gmt: string;
  modified: string;
  modified_gmt: string;
  slug: string;
  status: string;
  type: string;
  link: string;
  title: { rendered: string; raw?: string };
  author: number;
  description: { rendered: string; raw?: string };
  caption: { rendered: string; raw?: string };
  alt_text: string;
  media_type: string;
  mime_type: string;
  media_details: {
    width?: number;
    height?: number;
    file?: string;
    sizes?: Record<string, {
      file: string;
      width: number;
      height: number;
      mime_type: string;
      source_url: string;
    }>;
  };
  post: number | null;
  source_url: string;
}

export interface WPMediaUploadParams {
  file: ArrayBuffer | Blob;
  filename: string;
  mime_type: string;
  title?: string;
  alt_text?: string;
  caption?: string;
  description?: string;
}

export interface WPMediaUpdateParams {
  id: number;
  title?: string;
  alt_text?: string;
  caption?: string;
  description?: string;
  post?: number | null;
}

// Taxonomy term types
export interface WPTerm {
  id: number;
  count: number;
  description: string;
  link: string;
  name: string;
  slug: string;
  taxonomy: string;
  parent?: number;
  meta?: Record<string, unknown>;
}

export interface WPTermCreateParams {
  name: string;
  slug?: string;
  description?: string;
  parent?: number;
  meta?: Record<string, unknown>;
}

// Error response
export interface WPError {
  code: string;
  message: string;
  data?: {
    status: number;
  };
}

// ============================================
// CONTENT PLANNER TYPES
// ============================================

/**
 * A structured content plan produced by the planner tool.
 * This can be reviewed, modified, and then executed via content_create_post.
 */
export interface ContentPlan {
  // Post metadata
  title: string;
  slug?: string;
  excerpt?: string;
  recommended_status: 'draft' | 'publish';
  post_type: string;

  // Content structure as Gutenberg blocks
  blocks: BlockPlan[];

  // ACF field suggestions (if applicable)
  acf_fields?: Record<string, ACFFieldSuggestion>;

  // Taxonomy suggestions
  taxonomies: {
    categories?: TaxonomySuggestion[];
    tags?: TaxonomySuggestion[];
    [custom_taxonomy: string]: TaxonomySuggestion[] | undefined;
  };

  // Analysis metadata
  analysis: ContentAnalysis;

  // Execution helpers
  gutenberg_html?: string; // Pre-rendered block HTML if needed
}

/**
 * A planned Gutenberg block
 */
export interface BlockPlan {
  block_name: string;           // e.g., 'core/paragraph', 'core/heading', 'acf/hero'
  content?: string;             // Text content for the block
  attributes?: Record<string, unknown>; // Block attributes
  inner_blocks?: BlockPlan[];   // Nested blocks for containers
}

/**
 * A suggested ACF field value
 */
export interface ACFFieldSuggestion {
  field_name: string;
  field_type: string;
  suggested_value: unknown;
  reasoning?: string;
}

/**
 * A taxonomy term suggestion
 */
export interface TaxonomySuggestion {
  term_id?: number;              // Populated if existing term
  term_name: string;
  term_slug?: string;
  is_new: boolean;               // True if this would create a new term
  confidence: 'high' | 'medium' | 'low';
  reasoning?: string;
}

/**
 * Content analysis metadata
 */
export interface ContentAnalysis {
  input_type: 'transcript' | 'notes' | 'outline' | 'article' | 'mixed';
  detected_topics: string[];
  key_phrases: string[];
  word_count: number;
  estimated_read_time_minutes: number;
  structure_hints: string[];
  similar_posts?: SimilarPost[];
}

/**
 * A similar existing post for reference
 */
export interface SimilarPost {
  id: number;
  title: string;
  slug: string;
  similarity_reason: string;
}
