/**
 * Block Template Registry Types
 *
 * Types for the ACF block template system that uses extracted
 * real block structures from working pages.
 */

/**
 * Content slot definition - describes a replaceable field in a template
 */
export interface ContentSlot {
  /** Dot-notation path to the field (e.g., "heading", "button.url") */
  path: string;
  /** Field type for validation */
  type: 'text' | 'wysiwyg' | 'image' | 'link' | 'number' | 'boolean' | 'array';
  /** Human-readable description */
  description?: string;
  /** Whether this field is required */
  required?: boolean;
}

/**
 * A block template extracted from a working page
 */
export interface BlockTemplate {
  /** ACF block name (e.g., "acf/hero", "acf/cta") */
  blockName: string;
  /** Version for cache invalidation */
  version: string;
  /** Complete data object with all field keys intact */
  template: Record<string, unknown>;
  /** Fields that can be replaced with user content */
  contentSlots: ContentSlot[];
  /** Notes about structure (repeaters, dependencies, etc.) */
  structuralNotes?: string;
  /** Source page this template was extracted from */
  sourcePageId?: number;
}

/**
 * Link field structure (ACF link field)
 */
export interface ACFLinkField {
  title: string;
  url: string;
  target: '' | '_blank';
}

/**
 * Content to inject into a template
 */
export interface BlockContent {
  [key: string]: string | number | boolean | ACFLinkField | string[] | undefined;
}

/**
 * Result of template injection
 */
export interface InjectedBlock {
  /** The block name */
  blockName: string;
  /** Complete data object ready for WordPress */
  data: Record<string, unknown>;
  /** The block mode (usually "edit") */
  mode: string;
}

/**
 * Serialized Gutenberg block format
 */
export interface SerializedGutenbergBlock {
  blockName: string;
  attrs: Record<string, unknown>;
  innerBlocks: SerializedGutenbergBlock[];
  innerHTML: string;
  innerContent: string[];
}
