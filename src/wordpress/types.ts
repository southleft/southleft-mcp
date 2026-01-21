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
// CONTENT PLANNER TYPES (Milestone 3)
// ============================================

/**
 * Supported post types for the planner
 */
export type PlannerPostType = 'project' | 'post' | 'page';

/**
 * Intent options per post type
 */
export type ProjectIntent = 'case_study' | 'announcement' | 'thought_leadership';
export type PostIntent = 'how_to' | 'opinion' | 'news' | 'tutorial' | 'listicle' | 'thought_leadership';
export type PageIntent = 'landing' | 'about' | 'contact' | 'services' | 'resources';
export type PlannerIntent = ProjectIntent | PostIntent | PageIntent;

/**
 * Input schema for plan_compose_content tool.
 * Structured input with facts, assets, and taxonomy suggestions.
 */
export interface PlannerInput {
  post_type: PlannerPostType;
  title: string;
  intent: PlannerIntent;
  raw_text: string; // Full notes/transcript

  // Structured facts (can be extracted from raw_text if missing)
  facts?: {
    client_name?: string; // Can be anonymized
    timeframe?: string;
    role?: string;
    problem?: string;
    approach?: string;
    outcomes?: string[];
    metrics?: string[]; // Optional
  };

  // Taxonomy assignments
  taxonomies?: {
    capability?: string[];
    industry?: string[];
    post_tag?: string[];
  };

  // Media assets to include
  assets?: PlannerAsset[];
}

/**
 * Asset input for the planner
 */
export interface PlannerAsset {
  source: 'mcp-client-upload' | 'url' | 'wp-media-id';
  source_value: string; // URL, media ID, or upload reference
  type: 'image' | 'video';
  caption?: string;
  notes?: string; // Additional context about the asset
  alt_text?: string; // Explicit alt text (optional, will use caption as fallback)
  featured?: boolean; // If true, use as featured image for the post
  width?: number; // Image width in pixels (for aspect ratio calculation)
  height?: number; // Image height in pixels (for aspect ratio calculation)
}

// ============================================
// SEO METADATA TYPES (Milestone 7)
// ============================================

/**
 * SEO metadata for posts.
 * Compatible with Yoast SEO meta fields.
 */
export interface SEOMetadata {
  /** SEO title (max 60 chars recommended) */
  meta_title: string;
  /** Meta description (max 160 chars recommended) */
  meta_description: string;
  /** Focus keyword for SEO analysis */
  focus_keyword?: string;
  /** OpenGraph image ID (typically the featured image) */
  og_image_id?: number;
  /** Canonical URL override (optional) */
  canonical_url?: string;
  /** Whether this content should be indexed */
  robots_index?: boolean;
  /** Whether links should be followed */
  robots_follow?: boolean;
}

/**
 * SEO validation result
 */
export interface SEOValidation {
  title_length: number;
  title_status: 'good' | 'too_short' | 'too_long';
  description_length: number;
  description_status: 'good' | 'too_short' | 'too_long';
  has_focus_keyword: boolean;
  has_og_image: boolean;
}

/**
 * SEO character limits (Yoast recommendations)
 */
export const SEO_LIMITS = {
  TITLE_MIN: 30,
  TITLE_MAX: 60,
  TITLE_OPTIMAL: 55,
  DESCRIPTION_MIN: 120,
  DESCRIPTION_MAX: 160,
  DESCRIPTION_OPTIMAL: 155,
} as const;

/**
 * The output Plan object from plan_compose_content.
 * This is a deterministic, validated plan ready for content_create_from_plan.
 */
export interface ContentPlan {
  template_id: string; // e.g., "project_template_v1", "post_template_v1", "page_template_v1"
  post_type: PlannerPostType;
  title: string;
  slug: string;

  // Serialized Gutenberg block tree
  block_tree: SerializedBlock[];

  // ACF field payload (validated against schema)
  acf_payload: Record<string, unknown>;

  // Taxonomy suggestions with term info
  taxonomy_suggestions: {
    capability?: TaxonomySuggestion[];
    industry?: TaxonomySuggestion[];
    post_tag?: TaxonomySuggestion[];
  };

  // Media placement plan
  media_plan: MediaPlacement[];

  // SEO metadata (Milestone 7)
  seo_metadata: SEOMetadata;

  // SEO validation status
  seo_validation: SEOValidation;

  // Validation results
  validation: PlanValidation;

  // Extracted/structured facts (for review)
  extracted_facts: ExtractedFacts;
}

/**
 * Serialized Gutenberg block matching WordPress format
 */
export interface SerializedBlock {
  blockName: string; // e.g., 'core/heading', 'core/paragraph'
  attrs: Record<string, unknown>;
  innerBlocks: SerializedBlock[];
  innerHTML: string;
  innerContent: string[];
}

/**
 * Media placement instruction
 */
export interface MediaPlacement {
  asset_index: number; // Index in the input assets array
  block_path: string; // e.g., "block_tree[5]"
  usage: 'inline' | 'gallery' | 'featured';
  suggested_alt: string;
  suggested_caption: string;
  media_id?: number; // Resolved WP media ID (populated during apply step)
  is_featured?: boolean; // True if this is the featured image
}

/**
 * Validation results for the plan
 */
export interface PlanValidation {
  is_valid: boolean; // true if no errors
  errors: ValidationIssue[]; // Blocking issues
  warnings: ValidationIssue[]; // Non-blocking issues
  missing_required: string[]; // Required fields not provided
  confidence_notes: string[]; // Uncertainty flags
}

/**
 * A validation issue (error or warning)
 */
export interface ValidationIssue {
  code: string;
  message: string;
  field?: string;
  suggestion?: string;
}

/**
 * Extracted/structured facts from input
 */
export interface ExtractedFacts {
  client_name: string | null;
  timeframe: string | null;
  role: string | null;
  problem: string | null;
  approach: string | null;
  outcomes: string[];
  metrics: string[];
  extraction_confidence: 'high' | 'medium' | 'low';
  // Testimonial quote detection
  testimonial_quote: string | null;
  testimonial_attribution: string | null; // e.g., "Sarah Chen, Marketing Director"
}

/**
 * A taxonomy term suggestion
 */
export interface TaxonomySuggestion {
  term_id?: number; // Populated if existing term found
  term_name: string;
  term_slug: string;
  is_new: boolean; // True if this would create a new term
  confidence: 'high' | 'medium' | 'low';
}

// ============================================
// BLOCK ALLOWLIST (v1)
// ============================================

/**
 * Allowlisted blocks for v1 planner.
 * Only these blocks can be used in generated plans.
 */
export const PLANNER_BLOCK_ALLOWLIST_V1 = [
  // Core content blocks
  'core/heading',
  'core/paragraph',
  'core/list',
  'core/list-item',
  'core/quote',
  'core/table',

  // Core media blocks
  'core/image',
  'core/gallery',
  'core/video',
  'core/embed', // YouTube, Vimeo, Twitter, Spotify, etc.
  'core/cover', // Hero-like sections with background media

  // Core layout
  'core/group',
  'core/columns',
  'core/column',
  'core/separator',
  'core/spacer',
  'core/buttons',
  'core/button',

  // Third-party blocks
  'prismatic/blocks', // Code syntax highlighting

  // ACF blocks will be added dynamically based on schema
] as const;

/**
 * Blocks explicitly excluded from planner
 */
export const PLANNER_BLOCK_DENYLIST = [
  // Yoast blocks
  'yoast/faq-block',
  'yoast/how-to-block',
  'yoast-seo/breadcrumbs',

  // Complex layout blocks that may break theme
  'core/template-part',
  'core/post-template',
  'core/query',
  'core/navigation',
] as const;

// ============================================
// BLOCK PREFERENCE MAPPING (for custom block selection)
// ============================================

/**
 * Maps content types/sections to preferred blocks in priority order.
 * The planner will use the first available block from the list.
 * Custom ACF blocks are prioritized over core blocks.
 */
export const BLOCK_PREFERENCES: Record<string, string[]> = {
  // Section types (used in template generation)
  hero: ['acf/hero', 'core/cover', 'core/group'],
  cta: ['acf/cta', 'core/buttons', 'core/paragraph'],
  testimonial: ['acf/testimonial', 'core/quote'],
  proof: ['acf/testimonial', 'acf/partners', 'core/quote'],
  services: ['acf/services', 'core/list', 'core/columns'],
  projects: ['acf/projects', 'core/gallery', 'core/columns'],
  insights: ['acf/insights', 'core/list', 'core/columns'], // Blog posts, articles, related content
  artifacts: ['acf/image-grid', 'acf/slideshow', 'core/gallery', 'core/image'],

  // Content types (generic)
  paragraph: ['acf/text', 'acf/split-media-content', 'core/paragraph'],
  text: ['acf/text', 'core/paragraph'],
  list: ['acf/accordion', 'core/list'],
  media: ['acf/image-grid', 'acf/slideshow', 'core/image', 'core/gallery'],
  gallery: ['acf/image-grid', 'acf/slideshow', 'core/gallery'],
  table: ['acf/table', 'core/table'],
  accordion: ['acf/accordion', 'core/details'],
  pricing: ['acf/pricing', 'core/table'],
  faq: ['acf/accordion', 'core/details'],

  // Media embeds (YouTube, Vimeo, Twitter, Spotify, etc.)
  embed: ['core/embed'],
  video: ['core/embed', 'acf/slideshow', 'core/video'],

  // Code blocks
  code: ['prismatic/blocks', 'core/code'],

  // Content aliases
  blog: ['acf/insights', 'core/list'],
  articles: ['acf/insights', 'core/list'],
  posts: ['acf/insights', 'core/list'],
  related: ['acf/insights', 'acf/projects', 'core/list'],
};

/**
 * ACF block field mappings.
 * Maps ACF block names to their expected field structure.
 * This helps the planner generate correct ACF data attributes.
 *
 * IMPORTANT: Each field must include its ACF field key for proper block rendering.
 * ACF blocks require underscore-prefixed field key references:
 * - field_name: value
 * - _field_name: field_key
 */
export interface ACFBlockField {
  name: string;
  key: string; // ACF field key (e.g., "field_6389e43456004")
  type: 'text' | 'wysiwyg' | 'image' | 'repeater' | 'group' | 'true_false' | 'select' | 'link' | 'button_group';
  required?: boolean;
  subfields?: ACFBlockField[]; // For repeater and group fields
}

export interface ACFBlockFieldMapping {
  blockName: string;
  fields: ACFBlockField[];
}

export const ACF_BLOCK_FIELD_MAPPINGS: Record<string, ACFBlockFieldMapping> = {
  'acf/hero': {
    blockName: 'acf/hero',
    fields: [
      { name: 'kicker', key: 'field_64ce8bacd92f0', type: 'text' },
      { name: 'heading', key: 'field_64ce8bacd9337', type: 'text' },
      { name: 'dek', key: 'field_64ce8bacd9384', type: 'wysiwyg' },
      { name: 'button', key: 'field_64ce8bacd9416', type: 'link' },
      { name: 'media_type', key: 'field_63b45d8aaeb7c', type: 'button_group' },
      { name: 'image', key: 'field_63b45db7aeb7d', type: 'image' },
    ],
  },
  'acf/cta': {
    blockName: 'acf/cta',
    fields: [
      { name: 'cta_heading', key: 'field_64f13f1d167dd', type: 'text' },
      { name: 'kicker', key: 'field_64ce8bacd92f0', type: 'text' },
      { name: 'heading', key: 'field_64ce8bacd9337', type: 'text' },
      { name: 'dek', key: 'field_64ce8bacd9384', type: 'wysiwyg' },
      { name: 'button', key: 'field_64ce8bacd9416', type: 'link' },
      { name: 'cta_content', key: 'field_64ce8dcc2638f', type: 'group' },
      { name: 'media_type', key: 'field_63b45d8aaeb7c', type: 'button_group' },
      { name: 'image', key: 'field_63b45db7aeb7d', type: 'image' },
      { name: 'cta_media', key: 'field_64ce8dcc263dd', type: 'group' },
      { name: 'left_justified', key: 'field_64d5128d150ce', type: 'true_false' },
    ],
  },
  'acf/text': {
    blockName: 'acf/text',
    fields: [
      { name: 'heading', key: 'field_64fa0865080a2', type: 'text' },
      { name: 'text', key: 'field_64fa0878080a3', type: 'wysiwyg' },
    ],
  },
  'acf/split-media-content': {
    blockName: 'acf/split-media-content',
    fields: [
      { name: 'split_media_content_heading', key: 'field_6389e43456004', type: 'text' },
      {
        name: 'split_media_content_groups',
        key: 'field_64ea060041c26',
        type: 'repeater',
        subfields: [
          { name: 'split_media_content_kicker', key: 'field_638a003eaf0fa', type: 'text' },
          { name: 'split_media_content_content_editor', key: 'field_630d0ee957a91', type: 'wysiwyg' },
          { name: 'media_type', key: 'field_62fe84d62971e_field_63b45d8aaeb7c', type: 'button_group' },
          { name: 'image', key: 'field_62fe84d62971e_field_63b45db7aeb7d', type: 'image' },
          { name: 'media_options', key: 'field_64f4b35426742', type: 'select' },
          { name: 'split_media_content_button', key: 'field_6389e3047a1af', type: 'link' },
        ],
      },
      { name: 'split_media_content_layout', key: 'field_62fba1ffaa893', type: 'select' },
      { name: 'split_media_content_sticky', key: 'field_64e4d4a3508d1', type: 'true_false' },
    ],
  },
  'acf/testimonials': {
    blockName: 'acf/testimonials',
    fields: [
      { name: 'testimonials_heading', key: 'field_testimonials_heading', type: 'text' },
      { name: 'testimonials_items', key: 'field_testimonials_items', type: 'repeater' },
    ],
  },
  'acf/accordion': {
    blockName: 'acf/accordion',
    fields: [
      { name: 'accordion_heading', key: 'field_62f121c2bc110', type: 'text' },
      { name: 'accordion_dek', key: 'field_64e4f2f76678f', type: 'text' },
      {
        name: 'accordion_items',
        key: 'field_62f121c976f34',
        type: 'repeater',
        subfields: [
          { name: 'heading', key: 'field_62f121e376f35', type: 'text' },
          { name: 'body', key: 'field_62f121e876f36', type: 'wysiwyg' },
        ],
      },
      { name: 'is_two_columns', key: 'field_64e035c699e95', type: 'true_false' },
    ],
  },
  'acf/image-grid': {
    blockName: 'acf/image-grid',
    fields: [
      { name: 'heading', key: 'field_64e645c08ced7', type: 'text' },
      { name: 'dek', key: 'field_64e645e46bdda', type: 'wysiwyg' },
      { name: 'images', key: 'field_64e645c08cf21', type: 'gallery' },
    ],
  },
};

// ============================================
// PROJECT TEMPLATE v1
// ============================================

/**
 * Project template section definitions
 */
export interface ProjectTemplateSection {
  id: string;
  heading: string;
  heading_level: 2;
  required: boolean;
  content_type: 'paragraph' | 'list' | 'media' | 'cta';
  fact_source?: keyof ExtractedFacts;
}

export const PROJECT_TEMPLATE_V1: ProjectTemplateSection[] = [
  { id: 'hero', heading: 'Overview', heading_level: 2, required: true, content_type: 'paragraph' },
  { id: 'problem', heading: 'The Challenge', heading_level: 2, required: true, content_type: 'paragraph', fact_source: 'problem' },
  { id: 'approach', heading: 'Our Approach', heading_level: 2, required: true, content_type: 'paragraph', fact_source: 'approach' },
  { id: 'outcomes', heading: 'Results & Outcomes', heading_level: 2, required: true, content_type: 'list', fact_source: 'outcomes' },
  { id: 'artifacts', heading: 'Project Artifacts', heading_level: 2, required: false, content_type: 'media' },
  { id: 'capabilities', heading: 'Capabilities', heading_level: 2, required: false, content_type: 'cta' },
];

// ============================================
// POST (ARTICLE) TEMPLATE v1
// ============================================

/**
 * Article/blog post template sections.
 * Standard structure: intro, body sections, conclusion.
 */
export interface PostTemplateSection {
  id: string;
  heading?: string; // Optional, intro may not have heading
  heading_level?: 2 | 3;
  required: boolean;
  content_type: 'paragraph' | 'list' | 'media' | 'quote' | 'cta';
  is_intro?: boolean;
  is_conclusion?: boolean;
}

export const POST_TEMPLATE_V1: PostTemplateSection[] = [
  { id: 'intro', required: true, content_type: 'paragraph', is_intro: true },
  { id: 'main_content', heading: 'Key Points', heading_level: 2, required: true, content_type: 'paragraph' },
  { id: 'supporting', heading: 'Details', heading_level: 2, required: false, content_type: 'paragraph' },
  { id: 'media_section', required: false, content_type: 'media' },
  { id: 'conclusion', heading: 'Summary', heading_level: 2, required: true, content_type: 'paragraph', is_conclusion: true },
  { id: 'cta', required: false, content_type: 'cta' },
];

/**
 * Intent-specific variations for articles
 */
export const POST_INTENT_HEADINGS: Record<PostIntent, { main: string; supporting: string; conclusion: string }> = {
  how_to: { main: 'Steps', supporting: 'Tips & Best Practices', conclusion: 'Wrapping Up' },
  opinion: { main: 'My Take', supporting: 'Counterpoints', conclusion: 'Final Thoughts' },
  news: { main: 'What Happened', supporting: 'Context', conclusion: 'What\'s Next' },
  tutorial: { main: 'Getting Started', supporting: 'Advanced Topics', conclusion: 'Next Steps' },
  listicle: { main: 'The List', supporting: 'Honorable Mentions', conclusion: 'The Bottom Line' },
};

// ============================================
// PAGE (LANDING) TEMPLATE v1
// ============================================

/**
 * Landing page template sections.
 * Standard structure: hero, benefits, proof, CTA.
 */
export interface PageTemplateSection {
  id: string;
  heading?: string;
  heading_level?: 2 | 3;
  required: boolean;
  content_type: 'paragraph' | 'list' | 'media' | 'testimonial' | 'cta' | 'hero';
  layout?: 'columns' | 'stack';
}

export const PAGE_TEMPLATE_V1: PageTemplateSection[] = [
  { id: 'hero', required: true, content_type: 'hero' },
  { id: 'value_proposition', heading: 'Why Choose Us', heading_level: 2, required: true, content_type: 'paragraph' },
  { id: 'features', heading: 'What We Offer', heading_level: 2, required: false, content_type: 'list', layout: 'columns' },
  { id: 'proof', heading: 'Trusted By', heading_level: 2, required: false, content_type: 'testimonial' },
  { id: 'media_section', required: false, content_type: 'media' },
  { id: 'cta', heading: 'Get Started', heading_level: 2, required: true, content_type: 'cta' },
];

/**
 * Intent-specific variations for pages
 */
export const PAGE_INTENT_HEADINGS: Record<PageIntent, { value: string; features: string; cta: string }> = {
  landing: { value: 'Why Choose Us', features: 'What We Offer', cta: 'Get Started Today' },
  about: { value: 'Our Story', features: 'Our Values', cta: 'Work With Us' },
  contact: { value: 'Get in Touch', features: 'How to Reach Us', cta: 'Send a Message' },
  services: { value: 'Our Expertise', features: 'Services', cta: 'Request a Quote' },
  resources: { value: 'Resources', features: 'Categories', cta: 'Explore More' },
};

/**
 * Template registry mapping post types to templates
 */
export const TEMPLATE_REGISTRY = {
  project: { template: PROJECT_TEMPLATE_V1, template_id: 'project_template_v1' },
  post: { template: POST_TEMPLATE_V1, template_id: 'post_template_v1' },
  page: { template: PAGE_TEMPLATE_V1, template_id: 'page_template_v1' },
} as const;

// ============================================
// CONTENT CREATE FROM PLAN (Milestone 3.5)
// ============================================

/**
 * Result of applying a plan with dry_run=true
 */
export interface PlanDryRunResult {
  would_create: {
    post_type: string;
    title: string;
    status: string;
    block_count: number;
    acf_field_count: number;
  };
  taxonomy_operations: {
    taxonomy: string;
    terms_to_set: string[];
    new_terms_to_create: string[];
  }[];
  media_operations: {
    asset_index: number;
    operation: 'upload' | 'attach' | 'set_featured';
    source: string;
  }[];
  seo_operations?: {
    meta_title: string;
    meta_description: string;
    title_length: number;
    description_length: number;
    has_og_image: boolean;
    warnings: string[];
  };
  validation: PlanValidation;
}

/**
 * Result of applying a plan with dry_run=false
 */
export interface PlanApplyResult {
  success: boolean;
  post_id: number;
  post_type: string;
  status: string;
  wp_admin_edit_url: string;
  public_preview_url?: string;
  created_terms: { taxonomy: string; term_id: number; term_name: string }[];
  attached_media: { asset_index: number; media_id: number }[];
  errors?: string[];
}
