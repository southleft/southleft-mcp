/**
 * Block Template Registry
 *
 * Contains pre-extracted ACF block templates from working pages.
 * These templates preserve the exact field key structure required
 * for WordPress/ACF to render blocks correctly.
 *
 * CRITICAL: The underscore-prefixed fields (e.g., _heading) contain
 * ACF field keys that MUST be preserved exactly as-is.
 */

import type {
  BlockTemplate,
  ContentSlot,
  BlockContent,
  InjectedBlock,
  SerializedGutenbergBlock,
  ACFLinkField,
} from './types.js';

/**
 * Deep clone an object to avoid reference issues
 */
function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Set a value at a dot-notation path in an object
 */
function setAtPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let current = obj;

  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (!(part in current) || typeof current[part] !== 'object') {
      current[part] = {};
    }
    current = current[part] as Record<string, unknown>;
  }

  current[parts[parts.length - 1]] = value;
}

/**
 * Block Template Registry
 *
 * Templates are extracted from working production pages.
 * Source: Page ID 3125 (Figma Design Systems)
 */
export const blockTemplateRegistry: Record<string, BlockTemplate> = {
  /**
   * HERO BLOCK
   *
   * Full-width hero section with heading, content, CTA button, and background media.
   * Uses ACF clone fields for content and media groups.
   *
   * CRITICAL: Field keys use clone prefixes:
   * - Content fields: field_64ce8d5d72019_*
   * - Media fields: field_64ce8d9b7201a_*
   */
  'acf/hero': {
    blockName: 'acf/hero',
    version: '1.0.0',
    sourcePageId: 3125,
    template: {
      // Kicker (eyebrow text)
      kicker: '',
      _kicker: 'field_64ce8d5d72019_field_64ce8bacd92f0',

      // Main heading
      heading: 'Hero Heading',
      _heading: 'field_64ce8d5d72019_field_64ce8bacd9337',

      // Dek (description)
      dek: '<p>Hero description text here.</p>',
      _dek: 'field_64ce8d5d72019_field_64ce8bacd9384',

      // CTA button
      button: {
        title: 'Get Started',
        url: '/contact/',
        target: '',
      },
      _button: 'field_64ce8d5d72019_field_64ce8bacd9416',

      // Media type
      media_type: 'image',
      _media_type: 'field_64ce8d9b7201a_field_63b45d8aaeb7c',

      // Image (WordPress Media ID)
      image: '',
      _image: 'field_64ce8d9b7201a_field_63b45db7aeb7d',

      // Video fields (optional)
      video_embed: '',
      _video_embed: 'field_64ce8d9b7201a_field_63b45de8aeb7e',

      video_file: '',
      _video_file: 'field_64ce8d9b7201a_field_63b45e2daeb7f',
    },
    contentSlots: [
      {
        path: 'kicker',
        type: 'text',
        description: 'Optional eyebrow text above heading',
      },
      {
        path: 'heading',
        type: 'text',
        description: 'Main hero heading',
        required: true,
      },
      {
        path: 'dek',
        type: 'wysiwyg',
        description: 'Hero description - supports HTML',
      },
      {
        path: 'button.title',
        type: 'text',
        description: 'CTA button text',
      },
      {
        path: 'button.url',
        type: 'text',
        description: 'CTA button URL',
      },
      {
        path: 'image',
        type: 'image',
        description: 'Background image WordPress Media ID',
      },
    ],
    structuralNotes:
      'Hero block uses ACF clone fields. Content fields use prefix field_64ce8d5d72019_, media fields use prefix field_64ce8d9b7201a_.',
  },

  /**
   * SPLIT MEDIA CONTENT BLOCK
   *
   * Versatile content block with media (image/video) and rich text content.
   * Supports left/right media positioning, optional kicker, heading, WYSIWYG content, and CTA button.
   *
   * Source: Page ID 3125 (4 instances)
   */
  'acf/split-media-content': {
    blockName: 'acf/split-media-content',
    version: '1.0.0',
    sourcePageId: 3125,
    template: {
      // Main heading (optional)
      split_media_content_heading: '',
      _split_media_content_heading: 'field_6389e43456004',

      // Content group (repeater index 0)
      split_media_content_groups_0_split_media_content_kicker: '',
      _split_media_content_groups_0_split_media_content_kicker: 'field_638a003eaf0fa',

      // Main WYSIWYG content
      split_media_content_groups_0_split_media_content_content_editor:
        '<h2>Heading Here</h2>\n<p>Content here...</p>',
      _split_media_content_groups_0_split_media_content_content_editor: 'field_630d0ee957a91',

      // Media type and image
      split_media_content_groups_0_media_type: 'image',
      _split_media_content_groups_0_media_type: 'field_62fe84d62971e_field_63b45d8aaeb7c',

      split_media_content_groups_0_image: '',
      _split_media_content_groups_0_image: 'field_62fe84d62971e_field_63b45db7aeb7d',

      // Multiple images option
      split_media_content_groups_0_media_options: 'Multiple Images',
      _split_media_content_groups_0_media_options: 'field_64f4b35426742',

      split_media_content_groups_0_multiple_images: '',
      _split_media_content_groups_0_multiple_images: 'field_64f4b2a55c246',

      // CTA Button (ACF link field)
      split_media_content_groups_0_split_media_content_button: {
        title: 'Learn More',
        url: '/page-url/',
        target: '',
      },
      _split_media_content_groups_0_split_media_content_button: 'field_6389e3047a1af',

      // Number of repeater rows
      split_media_content_groups: 1,
      _split_media_content_groups: 'field_64ea060041c26',

      // Layout settings
      split_media_content_layout: 'media_right',
      _split_media_content_layout: 'field_62fba1ffaa893',

      split_media_content_sticky: '0',
      _split_media_content_sticky: 'field_64e4d4a3508d1',
    },
    contentSlots: [
      {
        path: 'split_media_content_heading',
        type: 'text',
        description: 'Optional main heading above content groups',
      },
      {
        path: 'split_media_content_groups_0_split_media_content_kicker',
        type: 'text',
        description: 'Optional kicker/eyebrow text above main content',
      },
      {
        path: 'split_media_content_groups_0_split_media_content_content_editor',
        type: 'wysiwyg',
        description: 'Main WYSIWYG content - supports HTML',
        required: true,
      },
      {
        path: 'split_media_content_groups_0_image',
        type: 'image',
        description: 'WordPress Media ID for the image',
      },
      {
        path: 'split_media_content_groups_0_split_media_content_button.title',
        type: 'text',
        description: 'CTA button text',
      },
      {
        path: 'split_media_content_groups_0_split_media_content_button.url',
        type: 'text',
        description: 'CTA button URL',
      },
      {
        path: 'split_media_content_layout',
        type: 'text',
        description: 'Layout variant: "media_left" or "media_right"',
      },
    ],
    structuralNotes:
      'Uses a repeater field. Template shows index 0. For multiple content groups, duplicate _0_ fields with _1_, _2_, etc., and increment split_media_content_groups count.',
  },

  /**
   * TEXT BLOCK
   *
   * Simple content block with optional heading and WYSIWYG text.
   * Used for standalone text sections.
   *
   * Source: Page ID 3125 (2 instances)
   */
  'acf/text': {
    blockName: 'acf/text',
    version: '1.0.0',
    sourcePageId: 3125,
    template: {
      // Section heading
      heading: 'Section Heading',
      _heading: 'field_64fa0865080a2',

      // Main WYSIWYG content
      text: '<h2>Content Heading</h2>\n<p>Content text here...</p>',
      _text: 'field_64fa0878080a3',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above content',
      },
      {
        path: 'text',
        type: 'wysiwyg',
        description: 'Main WYSIWYG content - supports HTML',
        required: true,
      },
    ],
    structuralNotes: 'Simple two-field block. Both fields are optional but typically both are populated.',
  },

  /**
   * PROJECTS BLOCK
   *
   * Displays a grid of selected project cards with optional heading.
   * Projects are selected by post ID.
   *
   * Source: Page ID 3125 (1 instance)
   */
  'acf/projects': {
    blockName: 'acf/projects',
    version: '1.0.0',
    sourcePageId: 3125,
    template: {
      // Section heading
      heading: 'Related Case Studies',
      _heading: 'field_64ce8b83c217c',

      // Array of project post IDs
      projects: ['1324', '601'],
      _projects: 'field_64ce8b83c21a7',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above project grid',
      },
      {
        path: 'projects',
        type: 'array',
        description: 'Array of WordPress post IDs (as strings) for project posts to display',
      },
    ],
    structuralNotes:
      'Projects must be valid post IDs from the "project" custom post type. The block queries and displays these projects in a grid layout.',
  },

  /**
   * CTA (Call to Action) BLOCK
   *
   * Prominent call-to-action section with optional heading, kicker, content, button, and media.
   * Supports left/right alignment variants.
   *
   * Source: Page ID 3125 (1 instance)
   */
  'acf/cta': {
    blockName: 'acf/cta',
    version: '1.0.0',
    sourcePageId: 3125,
    template: {
      // CTA-specific heading (separate from main heading)
      cta_heading: '',
      _cta_heading: 'field_64f13f1d167dd',

      // Kicker text
      kicker: '',
      _kicker: 'field_64ce8bacd92f0',

      // Main heading
      heading: 'Call to Action Heading',
      _heading: 'field_64ce8bacd9337',

      // Dek/description (supports HTML)
      dek: '<p>Supporting text for the CTA...</p>',
      _dek: 'field_64ce8bacd9384',

      // CTA button
      button: {
        title: 'Get Started',
        url: '/contact/',
        target: '',
      },
      _button: 'field_64ce8bacd9416',

      // Additional content (optional)
      cta_content: '',
      _cta_content: 'field_64ce8dcc2638f',

      // Media settings
      media_type: 'image',
      _media_type: 'field_63b45d8aaeb7c',

      image: '',
      _image: 'field_63b45db7aeb7d',

      cta_media: '',
      _cta_media: 'field_64ce8dcc263dd',

      // Layout variant
      left_justified: '0',
      _left_justified: 'field_64d5128d150ce',
    },
    contentSlots: [
      {
        path: 'cta_heading',
        type: 'text',
        description: 'Optional alternate heading',
      },
      {
        path: 'kicker',
        type: 'text',
        description: 'Optional kicker/eyebrow text',
      },
      {
        path: 'heading',
        type: 'text',
        description: 'Main CTA heading',
        required: true,
      },
      {
        path: 'dek',
        type: 'wysiwyg',
        description: 'Supporting description text - supports HTML',
      },
      {
        path: 'button.title',
        type: 'text',
        description: 'CTA button text',
      },
      {
        path: 'button.url',
        type: 'text',
        description: 'CTA button URL',
      },
      {
        path: 'cta_content',
        type: 'wysiwyg',
        description: 'Optional additional content',
      },
      {
        path: 'image',
        type: 'image',
        description: 'Optional WordPress Media ID for background/hero image',
      },
      {
        path: 'left_justified',
        type: 'boolean',
        description: 'Layout alignment: "0" = right-aligned, "1" = left-aligned',
      },
    ],
    structuralNotes:
      'Typically used as a page-closing CTA. Can include background media. The dek field supports inline HTML for custom list styling.',
  },

  /**
   * ACCORDION BLOCK
   *
   * Expandable accordion sections with heading, optional dek, and collapsible items.
   * Each item has a heading and body content. Supports two-column layout.
   *
   * Source: Page ID 41 (About page)
   */
  'acf/accordion': {
    blockName: 'acf/accordion',
    version: '1.0.0',
    sourcePageId: 41,
    template: {
      // Section heading
      accordion_heading: 'Accordion Heading',
      _accordion_heading: 'field_62f121c2bc110',

      // Optional description text
      accordion_dek: '',
      _accordion_dek: 'field_64e4f2f76678f',

      // Accordion items repeater - first item
      accordion_items_0_heading: 'Item 1 Title',
      _accordion_items_0_heading: 'field_62f121e376f35',

      accordion_items_0_body: '<p>Item 1 content here...</p>',
      _accordion_items_0_body: 'field_62f121e876f36',

      // Number of accordion items
      accordion_items: 1,
      _accordion_items: 'field_62f121c976f34',

      // Layout option
      is_two_columns: '0',
      _is_two_columns: 'field_64e035c699e95',
    },
    contentSlots: [
      {
        path: 'accordion_heading',
        type: 'text',
        description: 'Main heading above accordion',
        required: true,
      },
      {
        path: 'accordion_dek',
        type: 'wysiwyg',
        description: 'Optional description below heading',
      },
      {
        path: 'accordion_items_0_heading',
        type: 'text',
        description: 'First accordion item heading',
      },
      {
        path: 'accordion_items_0_body',
        type: 'wysiwyg',
        description: 'First accordion item body content - supports HTML',
      },
      {
        path: 'accordion_items',
        type: 'number',
        description: 'Number of accordion items in repeater',
      },
      {
        path: 'is_two_columns',
        type: 'boolean',
        description: 'Display in two columns: "0" = single column, "1" = two columns',
      },
    ],
    structuralNotes:
      'Uses a repeater field for items. Template shows index 0. For multiple items, duplicate _0_ fields with _1_, _2_, etc., and increment accordion_items count.',
  },

  /**
   * TESTIMONIAL BLOCK
   *
   * Displays selected testimonials with optional heading.
   * Testimonials are selected by post ID from the testimonial post type.
   *
   * Source: Page ID 38 (Home page)
   */
  'acf/testimonial': {
    blockName: 'acf/testimonial',
    version: '1.0.0',
    sourcePageId: 38,
    template: {
      // Section heading
      heading: 'Quotes from Folks',
      _heading: 'field_64cda6341cc60',

      // Array of testimonial post IDs
      testimonials: [],
      _testimonials: 'field_64cda6341cca8',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above testimonials',
      },
      {
        path: 'testimonials',
        type: 'array',
        description: 'Array of WordPress post IDs (as strings) for testimonial posts to display',
      },
    ],
    structuralNotes:
      'Testimonials must be valid post IDs from the "testimonial" custom post type. The block displays these in a carousel/grid layout.',
  },

  /**
   * SERVICES BLOCK
   *
   * Displays selected services with optional heading.
   * Services are selected by post ID from the service post type.
   *
   * Source: Page ID 38 (Home page)
   */
  'acf/services': {
    blockName: 'acf/services',
    version: '1.0.0',
    sourcePageId: 38,
    template: {
      // Section heading
      heading: 'Our Services',
      _heading: 'field_64ce8ae6ab2d0',

      // Array of service post IDs
      services: [],
      _services: 'field_64ce8ae6ab31b',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above services',
      },
      {
        path: 'services',
        type: 'array',
        description: 'Array of WordPress post IDs (as strings) for service posts to display',
      },
    ],
    structuralNotes:
      'Services must be valid post IDs from the "service" custom post type. The block displays these in a grid layout.',
  },

  /**
   * INSIGHTS BLOCK
   *
   * Displays selected blog posts/insights with optional heading.
   * Insights are selected by post ID from the post type.
   *
   * Source: Page ID 38 (Home page)
   */
  'acf/insights': {
    blockName: 'acf/insights',
    version: '1.0.0',
    sourcePageId: 38,
    template: {
      // Section heading
      heading: 'Latest From Insights',
      _heading: 'field_64ce8b542db56',

      // Array of post IDs
      insights: [],
      _insights: 'field_64ce8b542dba2',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above insights',
      },
      {
        path: 'insights',
        type: 'array',
        description: 'Array of WordPress post IDs (as strings) for blog posts to display',
      },
    ],
    structuralNotes:
      'Insights must be valid post IDs from the "post" post type. The block displays these in a grid layout.',
  },

  /**
   * PARTNERS BLOCK
   *
   * Displays partner logos with optional heading and CTA button.
   * Partners are typically pulled from site options.
   *
   * Source: Page ID 38 (Home page)
   */
  'acf/partners': {
    blockName: 'acf/partners',
    version: '1.0.0',
    sourcePageId: 38,
    template: {
      // Optional kicker text
      kicker: '',
      _kicker: 'field_64ce8bacd92f0',

      // Section heading
      heading: 'Brands We\'ve Supported',
      _heading: 'field_64ce8bacd9337',

      // Optional description
      dek: '',
      _dek: 'field_64ce8bacd9384',

      // Optional CTA button
      button: {
        title: '',
        url: '',
        target: '',
      },
      _button: 'field_64ce8bacd9416',

      // Partners relationship (typically empty - pulls from site options)
      partners: '',
      _partners: 'field_64d248b7c1a33',
    },
    contentSlots: [
      {
        path: 'kicker',
        type: 'text',
        description: 'Optional eyebrow text above heading',
      },
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading',
      },
      {
        path: 'dek',
        type: 'wysiwyg',
        description: 'Optional description text - supports HTML',
      },
      {
        path: 'button.title',
        type: 'text',
        description: 'CTA button text',
      },
      {
        path: 'button.url',
        type: 'text',
        description: 'CTA button URL',
      },
    ],
    structuralNotes:
      'Partners are typically pulled from Site Options where logos are managed. The partners field can be left empty to use site-wide partner list.',
  },

  /**
   * IMAGE GRID BLOCK
   *
   * Displays a grid of images with optional heading and description.
   * Uses a gallery field for image selection.
   *
   * Source: Page ID 332 (Services page)
   */
  'acf/image-grid': {
    blockName: 'acf/image-grid',
    version: '1.0.0',
    sourcePageId: 332,
    template: {
      // Section heading
      heading: 'Image Grid Title',
      _heading: 'field_64e645c08ced7',

      // Optional description
      dek: '',
      _dek: 'field_64e645e46bdda',

      // Gallery of images (WordPress Media IDs)
      images: [],
      _images: 'field_64e645c08cf21',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above image grid',
      },
      {
        path: 'dek',
        type: 'wysiwyg',
        description: 'Optional description text - supports HTML',
      },
      {
        path: 'images',
        type: 'array',
        description: 'Array of WordPress Media IDs (as strings) for images to display',
      },
    ],
    structuralNotes: 'Images should be WordPress Media Library IDs. The block displays these in a responsive grid.',
  },

  /**
   * SLIDESHOW BLOCK
   *
   * Displays a slideshow/carousel of images with optional heading.
   * Uses a gallery field for image selection.
   *
   * Source: ACF JSON field definitions
   */
  'acf/slideshow': {
    blockName: 'acf/slideshow',
    version: '1.0.0',
    sourcePageId: undefined,
    template: {
      // Section heading
      heading: 'Slideshow Title',
      _heading: 'field_64e6456ba3f48',

      // Gallery of images (WordPress Media IDs)
      images: [],
      _images: 'field_64e6456ba3f91',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Section heading displayed above slideshow',
      },
      {
        path: 'images',
        type: 'array',
        description: 'Array of WordPress Media IDs (as strings) for slideshow images',
      },
    ],
    structuralNotes: 'Images should be WordPress Media Library IDs. The block displays these as a slideshow/carousel.',
  },

  /**
   * TABLE BLOCK
   *
   * Displays a data table with customizable headers and rows.
   * Supports rating indicators for cells.
   *
   * Source: ACF JSON field definitions
   */
  'acf/table': {
    blockName: 'acf/table',
    version: '1.0.0',
    sourcePageId: undefined,
    template: {
      // Table heading
      table_heading: 'Table Title',
      _table_heading: 'field_66a132aa60c09',

      // Table group structure
      // Headers repeater - first header
      table_headers_0_text: 'Column 1',
      _table_headers_0_text: 'field_66a1186e25e35',

      table_headers: 1,
      _table_headers: 'field_66a1185b25e34',

      // Rows repeater - first row, first cell
      table_rows_0_row_0_text: 'Cell 1',
      _table_rows_0_row_0_text: 'field_66a1191225e38',

      table_rows_0_row_0_has_rating: '0',
      _table_rows_0_row_0_has_rating: 'field_66a3f75ae8066',

      table_rows_0_row: 1,
      _table_rows_0_row: 'field_66a1190225e37',

      table_rows: 1,
      _table_rows: 'field_66a118ee25e36',

      // Table group wrapper
      table: '',
      _table: 'field_66a1183025e33',
    },
    contentSlots: [
      {
        path: 'table_heading',
        type: 'text',
        description: 'Table title/heading',
      },
      {
        path: 'table_headers_0_text',
        type: 'text',
        description: 'First column header text',
      },
      {
        path: 'table_rows_0_row_0_text',
        type: 'text',
        description: 'First row, first cell text',
      },
    ],
    structuralNotes:
      'Complex nested repeater structure. Headers and rows use indexed fields (_0_, _1_, etc.). Each row contains a nested row repeater for cells. Cells can have optional rating indicators.',
  },

  /**
   * AI ESTIMATOR BLOCK
   *
   * Interactive AI-powered project estimator widget with heading and description.
   * The estimator logic is handled by the block template itself.
   *
   * Source: ACF JSON field definitions
   */
  'acf/ai-estimator': {
    blockName: 'acf/ai-estimator',
    version: '1.0.0',
    sourcePageId: undefined,
    template: {
      // Section heading
      heading: 'Project Estimator',
      _heading: 'field_678bd731d5ef6',

      // Description text
      dek: '',
      _dek: 'field_678bd731d63b0',
    },
    contentSlots: [
      {
        path: 'heading',
        type: 'text',
        description: 'Widget heading',
      },
      {
        path: 'dek',
        type: 'text',
        description: 'Description text below heading',
      },
    ],
    structuralNotes:
      'The AI estimator functionality is built into the block template. These fields provide the header content.',
  },

  /**
   * PRICING BLOCK
   *
   * Displays pricing information for Northright packages.
   * This block has no user-configurable content fields - all pricing data is defined in the template.
   *
   * Source: ACF JSON field definitions
   */
  'acf/pricing': {
    blockName: 'acf/pricing',
    version: '1.0.0',
    sourcePageId: undefined,
    template: {
      // No configurable fields - pricing is hard-coded in the template
    },
    contentSlots: [],
    structuralNotes:
      'This block displays Northright pricing packages. All pricing data is defined in the block template - no user-configurable content slots.',
  },
};

/**
 * Get a block template by name
 */
export function getBlockTemplate(blockName: string): BlockTemplate | undefined {
  return blockTemplateRegistry[blockName];
}

/**
 * List all available block templates
 */
export function listBlockTemplates(): string[] {
  return Object.keys(blockTemplateRegistry);
}

/**
 * Inject content into a block template
 *
 * This function clones a template and replaces values at the specified
 * content slot paths while preserving all ACF field keys.
 *
 * @param blockName - The ACF block name (e.g., "acf/hero")
 * @param content - Object mapping slot paths to new values
 * @returns InjectedBlock ready for WordPress, or null if template not found
 */
export function injectContent(blockName: string, content: BlockContent): InjectedBlock | null {
  const template = getBlockTemplate(blockName);
  if (!template) {
    return null;
  }

  // Deep clone the template data to avoid mutations
  const data = deepClone(template.template);

  // Inject content at each specified path
  for (const [path, value] of Object.entries(content)) {
    if (value !== undefined) {
      setAtPath(data, path, value);
    }
  }

  return {
    blockName: template.blockName,
    data,
    mode: 'edit',
  };
}

/**
 * Serialize an injected block to Gutenberg block format
 */
export function serializeToGutenberg(injectedBlock: InjectedBlock): SerializedGutenbergBlock {
  return {
    blockName: injectedBlock.blockName,
    attrs: {
      name: injectedBlock.blockName,
      data: injectedBlock.data,
      mode: injectedBlock.mode,
    },
    innerBlocks: [],
    innerHTML: '',
    innerContent: [],
  };
}

/**
 * Create a complete Gutenberg block from template and content
 *
 * Convenience function that combines template lookup, content injection,
 * and Gutenberg serialization.
 */
export function createBlock(
  blockName: string,
  content: BlockContent
): SerializedGutenbergBlock | null {
  const injected = injectContent(blockName, content);
  if (!injected) {
    return null;
  }
  return serializeToGutenberg(injected);
}

/**
 * Create multiple blocks from a list of specifications
 */
export function createBlocks(
  specs: Array<{ blockName: string; content: BlockContent }>
): SerializedGutenbergBlock[] {
  const blocks: SerializedGutenbergBlock[] = [];

  for (const spec of specs) {
    const block = createBlock(spec.blockName, spec.content);
    if (block) {
      blocks.push(block);
    }
  }

  return blocks;
}

/**
 * Validate content against a template's content slots
 *
 * Returns an array of validation errors, or empty array if valid.
 */
export function validateContent(
  blockName: string,
  content: BlockContent
): string[] {
  const template = getBlockTemplate(blockName);
  if (!template) {
    return [`Unknown block template: ${blockName}`];
  }

  const errors: string[] = [];
  const contentKeys = Object.keys(content);

  // Check required fields
  for (const slot of template.contentSlots) {
    if (slot.required && !contentKeys.includes(slot.path)) {
      errors.push(`Missing required field: ${slot.path}`);
    }
  }

  // Warn about unknown fields (not in content slots)
  const validPaths = template.contentSlots.map((s) => s.path);
  for (const key of contentKeys) {
    if (!validPaths.includes(key)) {
      errors.push(`Unknown content slot: ${key}`);
    }
  }

  return errors;
}

// Re-export types
export type { BlockTemplate, ContentSlot, BlockContent, InjectedBlock, SerializedGutenbergBlock };
