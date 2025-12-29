/**
 * Block Template Registry Module
 *
 * Provides pre-extracted ACF block templates from working WordPress pages.
 * Use this module to create Gutenberg blocks with correct ACF field keys.
 *
 * Usage:
 * ```typescript
 * import { createBlock, createBlocks, listBlockTemplates } from './block-templates';
 *
 * // Create a single hero block
 * const heroBlock = createBlock('acf/hero', {
 *   heading: 'Welcome to Our Site',
 *   dek: '<p>Your description here</p>',
 *   'button.title': 'Get Started',
 *   'button.url': '/contact/',
 * });
 *
 * // Create multiple blocks
 * const blocks = createBlocks([
 *   { blockName: 'acf/hero', content: { heading: 'Title' } },
 *   { blockName: 'acf/text', content: { heading: 'Section', text: '<p>Content</p>' } },
 *   { blockName: 'acf/cta', content: { heading: 'Ready?', 'button.url': '/contact/' } },
 * ]);
 * ```
 */

export {
  // Registry
  blockTemplateRegistry,
  getBlockTemplate,
  listBlockTemplates,

  // Content injection
  injectContent,
  serializeToGutenberg,
  createBlock,
  createBlocks,

  // Validation
  validateContent,

  // Types
  type BlockTemplate,
  type ContentSlot,
  type BlockContent,
  type InjectedBlock,
  type SerializedGutenbergBlock,
} from './registry.js';

export type { ACFLinkField } from './types.js';
