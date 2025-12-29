/**
 * Variation Configurator
 *
 * Configures block variations based on content characteristics. For blocks like
 * split-media-content, this determines sticky behavior, layout direction,
 * media options, and repeater group count.
 *
 * Uses insights from Agent 2's analysis of split-media-content variations:
 * - Variation 1: Simple left/right split (single image, short content)
 * - Variation 2: Media gallery with scrollable captions (multiple images, sticky)
 * - Variation 3: Design system showcase (freeform media)
 * - Variation 4: Lottie animation + content
 * - Variation 5: Multi-group with sticky text (multiple phases, tall images)
 */

import type {
  ScoredBlock,
  ConfiguredBlock,
  AppliedVariations,
  ContentProfile,
  ContentChunk,
  MediaItem,
  VariationHints,
  AspectRatioCategory,
} from './types.js';

/**
 * Aspect ratio thresholds for sticky recommendations
 */
const TALL_IMAGE_THRESHOLD = 0.7; // 9:16 = 0.56, 3:4 = 0.75

/**
 * Word count thresholds for content decisions
 */
const CONTENT_LENGTH = {
  SHORT: 75, // Below this, keep content compact
  MEDIUM: 200, // Below this, single group is fine
  LONG: 400, // Above this, consider multiple groups
};

/**
 * Configure all scored blocks into ready-to-serialize blocks
 */
export function configureBlocks(
  scoredBlocks: ScoredBlock[],
  contentProfile: ContentProfile
): ConfiguredBlock[] {
  const configured: ConfiguredBlock[] = [];
  let alternateLayout = false; // Track layout alternation

  for (const scored of scoredBlocks) {
    const chunk = contentProfile.chunks.find((c) => c.id === scored.forChunk);
    if (!chunk) continue;

    const variations = configureVariations(
      scored.blockName,
      scored.variationHints,
      chunk,
      contentProfile,
      alternateLayout
    );

    // Generate content for the block
    const content = generateBlockContent(
      scored.blockName,
      chunk,
      variations,
      contentProfile
    );

    configured.push({
      blockName: scored.blockName,
      content,
      confidence: scored.score / 10, // Normalize to 0-1
      sourceChunkId: scored.forChunk,
      variations,
    });

    // Alternate layout for visual variety
    if (scored.blockName === 'acf/split-media-content') {
      alternateLayout = !alternateLayout;
    }
  }

  return configured;
}

/**
 * Configure variations for a specific block
 */
function configureVariations(
  blockName: string,
  hints: VariationHints,
  chunk: ContentChunk,
  contentProfile: ContentProfile,
  alternateLayout: boolean
): AppliedVariations {
  const variations: AppliedVariations = {};

  switch (blockName) {
    case 'acf/split-media-content':
      configureSplitMediaContent(variations, hints, chunk, contentProfile, alternateLayout);
      break;

    case 'acf/hero':
      configureHero(variations, hints, chunk, contentProfile);
      break;

    case 'acf/cta':
      configureCta(variations, hints, chunk);
      break;

    case 'acf/image-grid':
      configureImageGrid(variations, hints, chunk);
      break;

    case 'core/heading':
      configureHeading(variations, hints, chunk);
      break;

    default:
      // Apply generic variations from hints
      if (hints.suggestAlignment) {
        variations.alignment = hints.suggestAlignment;
      }
      break;
  }

  return variations;
}

/**
 * Configure split-media-content block variations
 *
 * Decision matrix from Agent 2 analysis:
 * - Single image, short content → standard layout, no sticky
 * - Tall image (9:16, full page) → enable sticky
 * - Multiple related images → Multiple Images option with gallery grid
 * - Multiple content phases → multiple groups with sticky
 * - Custom HTML/SVG → Freeform Media option
 */
function configureSplitMediaContent(
  variations: AppliedVariations,
  hints: VariationHints,
  chunk: ContentChunk,
  contentProfile: ContentProfile,
  alternateLayout: boolean
): void {
  const media = chunk.associatedMedia;
  const wordCount = chunk.wordCount;

  // 1. Determine layout direction
  if (hints.suggestLayout) {
    variations.layout = hints.suggestLayout;
  } else {
    // Alternate layouts for visual variety, defaulting to media_right
    variations.layout = alternateLayout ? 'media_left' : 'media_right';
  }

  // 2. Determine sticky behavior
  const hasTallImage = media.some((m) => isTallImage(m));
  const hasLongContent = wordCount > CONTENT_LENGTH.MEDIUM;

  if (hints.suggestSticky !== undefined) {
    variations.sticky = hints.suggestSticky;
  } else if (hasTallImage || (hasLongContent && media.length > 0)) {
    // Enable sticky for tall images or long content with media
    variations.sticky = true;
  } else {
    variations.sticky = false;
  }

  // 3. Determine media options
  const imageCount = media.filter((m) => m.type === 'image').length;

  if (hints.suggestMediaOptions) {
    variations.mediaOptions = hints.suggestMediaOptions;
  } else if (imageCount > 3) {
    // 4+ images → use Multiple Images grid
    variations.mediaOptions = 'Multiple Images';
  } else {
    variations.mediaOptions = 'Standard Media';
  }

  // 4. Determine group count for multi-section content
  if (hints.suggestMultipleGroups || wordCount > CONTENT_LENGTH.LONG) {
    // Calculate group count based on content structure
    if (hints.groupCount) {
      variations.groupCount = hints.groupCount;
    } else if (chunk.metadata.bulletPoints && chunk.metadata.bulletPoints.length > 2) {
      // If there are bullet points, each could be a group
      variations.groupCount = Math.min(chunk.metadata.bulletPoints.length, 4);
    } else {
      // Default to 2-3 groups for long content
      variations.groupCount = wordCount > CONTENT_LENGTH.LONG * 1.5 ? 3 : 2;
    }

    // Enable sticky for multi-group layouts
    variations.sticky = true;
  } else {
    variations.groupCount = 1;
  }

  // 5. Add CSS class based on configuration
  const classes: string[] = [];
  if (variations.sticky) {
    classes.push('has-sticky-content');
  }
  if (variations.groupCount && variations.groupCount > 1) {
    classes.push('has-multiple-groups');
  }
  if (classes.length > 0) {
    variations.className = classes.join(' ');
  }
}

/**
 * Configure hero block variations
 */
function configureHero(
  variations: AppliedVariations,
  hints: VariationHints,
  chunk: ContentChunk,
  contentProfile: ContentProfile
): void {
  // Hero alignment based on content
  if (contentProfile.visualEmphasis === 'media-heavy') {
    variations.alignment = 'full';
  } else {
    variations.alignment = 'wide';
  }

  // If there's a CTA in the intro, note it
  if (chunk.type === 'intro' && chunk.metadata.bulletPoints) {
    variations.className = 'has-feature-list';
  }
}

/**
 * Configure CTA block variations
 */
function configureCta(
  variations: AppliedVariations,
  hints: VariationHints,
  chunk: ContentChunk
): void {
  // Button style based on position and hints
  if (hints.suggestButtonStyle) {
    variations.className = `button-style-${hints.suggestButtonStyle}`;
  } else if (chunk.position === 'closing') {
    variations.className = 'button-style-primary';
  }

  // Alignment
  variations.alignment = 'center';
}

/**
 * Configure image grid block variations
 */
function configureImageGrid(
  variations: AppliedVariations,
  hints: VariationHints,
  chunk: ContentChunk
): void {
  const imageCount = chunk.associatedMedia.filter((m) => m.type === 'image').length;

  // Grid columns based on image count
  if (imageCount <= 2) {
    variations.className = 'columns-2';
  } else if (imageCount <= 4) {
    variations.className = 'columns-4';
  } else {
    variations.className = 'columns-3'; // 3 columns for 5+ images
  }

  variations.alignment = 'wide';
}

/**
 * Configure heading block variations
 */
function configureHeading(
  variations: AppliedVariations,
  hints: VariationHints,
  chunk: ContentChunk
): void {
  // Level based on hints or position
  if (hints.suggestHeadingLevel) {
    // Heading level is set in content, not variations
  }

  // Alignment
  if (chunk.position === 'opening') {
    variations.alignment = 'center';
  }
}

/**
 * Check if a media item is considered "tall"
 */
function isTallImage(media: MediaItem): boolean {
  if (media.aspectRatio === 'tall' || media.aspectRatio === 'ultratall') {
    return true;
  }

  if (media.width && media.height) {
    const ratio = media.width / media.height;
    return ratio < TALL_IMAGE_THRESHOLD;
  }

  return false;
}

/**
 * Generate block content based on chunk and variations
 * This creates the actual field values or innerHTML for the block
 */
function generateBlockContent(
  blockName: string,
  chunk: ContentChunk,
  variations: AppliedVariations,
  contentProfile: ContentProfile
): Record<string, unknown> {
  const content: Record<string, unknown> = {};

  switch (blockName) {
    case 'acf/split-media-content':
      generateSplitMediaContent(content, chunk, variations);
      break;

    case 'acf/hero':
      generateHeroContent(content, chunk, variations);
      break;

    case 'acf/cta':
      generateCtaContent(content, chunk, variations);
      break;

    case 'acf/text':
      generateTextContent(content, chunk, variations);
      break;

    case 'acf/testimonial':
      generateTestimonialContent(content, chunk, contentProfile);
      break;

    case 'core/paragraph':
    case 'core/heading':
    case 'core/list':
    case 'core/quote':
      // Core blocks use innerHTML
      content.innerHTML = formatChunkAsHtml(chunk, blockName);
      break;

    default:
      // Generic content passthrough
      content.text = chunk.textContent;
      break;
  }

  return content;
}

/**
 * Generate split-media-content block content
 */
function generateSplitMediaContent(
  content: Record<string, unknown>,
  chunk: ContentChunk,
  variations: AppliedVariations
): void {
  // Heading (optional, from chunk metadata)
  if (chunk.metadata.headingText) {
    content['split_media_content_heading'] = chunk.metadata.headingText;
  }

  // Layout and sticky settings
  content['split_media_content_layout'] = variations.layout || 'media_right';
  content['split_media_content_sticky'] = variations.sticky ? '1' : '0';

  // Groups
  const groupCount = variations.groupCount || 1;
  content['split_media_content_groups'] = groupCount;

  // First group content
  content['split_media_content_groups_0_split_media_content_kicker'] =
    chunk.metadata.hasHeading ? '' : (chunk.type.charAt(0).toUpperCase() + chunk.type.slice(1));
  content['split_media_content_groups_0_split_media_content_content_editor'] =
    formatContentForEditor(chunk.textContent);

  // Media for first group
  if (chunk.associatedMedia.length > 0) {
    const firstMedia = chunk.associatedMedia[0];
    content['split_media_content_groups_0_media_type'] = firstMedia.type === 'video' ? 'video' : 'image';

    if (firstMedia.type === 'image') {
      // Image would be set by media upload, placeholder for now
      content['split_media_content_groups_0_image'] = firstMedia.sourceValue;
    }
  }

  // Media options
  content['split_media_content_groups_0_media_options'] =
    variations.mediaOptions === 'Multiple Images'
      ? 'Multiple Images'
      : variations.mediaOptions === 'Freeform Media'
        ? 'Freeform Media'
        : '';

  // If multiple groups, add placeholder for additional groups
  if (groupCount > 1 && chunk.metadata.bulletPoints) {
    for (let i = 1; i < groupCount && i < chunk.metadata.bulletPoints.length; i++) {
      content[`split_media_content_groups_${i}_split_media_content_kicker`] = '';
      content[`split_media_content_groups_${i}_split_media_content_content_editor`] =
        `<p>${chunk.metadata.bulletPoints[i]}</p>`;
    }
  }
}

/**
 * Generate hero block content
 */
function generateHeroContent(
  content: Record<string, unknown>,
  chunk: ContentChunk,
  variations: AppliedVariations
): void {
  // Extract heading from chunk
  const heading = chunk.metadata.headingText || extractFirstHeading(chunk.textContent);
  content['heading'] = heading;

  // Dek (subheading) from remaining content
  const dek = removeFirstHeading(chunk.textContent);
  content['dek'] = formatContentForEditor(dek);

  // Image from associated media
  if (chunk.associatedMedia.length > 0) {
    content['image'] = chunk.associatedMedia[0].sourceValue;
  }
}

/**
 * Generate CTA block content
 */
function generateCtaContent(
  content: Record<string, unknown>,
  chunk: ContentChunk,
  variations: AppliedVariations
): void {
  // Heading
  content['heading'] = chunk.metadata.headingText || 'Ready to Get Started?';

  // Dek
  content['dek'] = formatContentForEditor(chunk.textContent);

  // Button (placeholder - actual URL would come from user input)
  content['button.title'] = 'Contact Us';
  content['button.url'] = '/contact/';
}

/**
 * Generate text block content
 */
function generateTextContent(
  content: Record<string, unknown>,
  chunk: ContentChunk,
  variations: AppliedVariations
): void {
  if (chunk.metadata.headingText) {
    content['heading'] = chunk.metadata.headingText;
  }
  content['text'] = formatContentForEditor(chunk.textContent);
}

/**
 * Generate testimonial block content
 */
function generateTestimonialContent(
  content: Record<string, unknown>,
  chunk: ContentChunk,
  contentProfile: ContentProfile
): void {
  if (contentProfile.testimonialData) {
    content['quote'] = contentProfile.testimonialData.quote;
    content['attribution'] = contentProfile.testimonialData.attribution || '';
  } else if (chunk.metadata.quote) {
    content['quote'] = chunk.metadata.quote;
    content['attribution'] = chunk.metadata.attribution || '';
  }
}

/**
 * Format chunk content for WYSIWYG editor
 */
function formatContentForEditor(text: string): string {
  // Split into paragraphs and wrap in <p> tags
  const paragraphs = text.split(/\n\n+/).filter((p) => p.trim());

  return paragraphs
    .map((p) => {
      const trimmed = p.trim();
      // Check if already wrapped in block-level HTML
      if (/^<(?:p|h[1-6]|ul|ol|blockquote|div)/.test(trimmed)) {
        return trimmed;
      }
      // Handle lists
      if (/^[-*•]\s/.test(trimmed)) {
        const items = trimmed.split(/\n/).map((line) => {
          const match = line.match(/^[-*•]\s+(.+)/);
          return match ? `<li>${match[1]}</li>` : '';
        });
        return `<ul>${items.join('')}</ul>`;
      }
      // Handle numbered lists
      if (/^\d+\.\s/.test(trimmed)) {
        const items = trimmed.split(/\n/).map((line) => {
          const match = line.match(/^\d+\.\s+(.+)/);
          return match ? `<li>${match[1]}</li>` : '';
        });
        return `<ol>${items.join('')}</ol>`;
      }
      // Wrap in paragraph
      return `<p>${trimmed}</p>`;
    })
    .join('\n');
}

/**
 * Format chunk as HTML for core blocks
 */
function formatChunkAsHtml(chunk: ContentChunk, blockName: string): string {
  switch (blockName) {
    case 'core/heading':
      const level = chunk.metadata.hasHeading ? 2 : 2;
      const headingText = chunk.metadata.headingText || chunk.textContent.slice(0, 100);
      return `<h${level}>${escapeHtml(headingText)}</h${level}>`;

    case 'core/list':
      if (chunk.metadata.bulletPoints) {
        const items = chunk.metadata.bulletPoints.map((bp) => `<li>${escapeHtml(bp)}</li>`);
        return `<ul>${items.join('')}</ul>`;
      }
      return `<ul><li>${escapeHtml(chunk.textContent)}</li></ul>`;

    case 'core/quote':
      const quote = chunk.metadata.quote || chunk.textContent;
      const cite = chunk.metadata.attribution
        ? `<cite>${escapeHtml(chunk.metadata.attribution)}</cite>`
        : '';
      return `<blockquote class="wp-block-quote"><p>${escapeHtml(quote)}</p>${cite}</blockquote>`;

    case 'core/paragraph':
    default:
      return `<p>${escapeHtml(chunk.textContent)}</p>`;
  }
}

/**
 * Extract first heading from text
 */
function extractFirstHeading(text: string): string {
  const match = text.match(/^#\s+(.+)$/m) || text.match(/^(.{1,100}?)[\.\!\?]?\s*$/m);
  return match ? match[1].trim() : text.slice(0, 50);
}

/**
 * Remove first heading from text
 */
function removeFirstHeading(text: string): string {
  return text.replace(/^#\s+.+$/m, '').trim();
}

/**
 * Escape HTML entities
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export default {
  configureBlocks,
};
