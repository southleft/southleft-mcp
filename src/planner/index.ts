/**
 * Content-Driven Planner Orchestrator
 *
 * This module provides the main entry point for the content-driven planning system.
 * It coordinates the ContentAnalyzer, PatternService, BlockScorer, and
 * VariationConfigurator to produce dynamic, pattern-aware block layouts.
 *
 * Usage:
 * ```typescript
 * import { createContentDrivenPlan } from './planner';
 *
 * const plan = await createContentDrivenPlan({
 *   rawText: 'Your content here...',
 *   assets: [{ source: 'url', source_value: 'https://...', type: 'image' }],
 *   postType: 'project',
 *   intent: 'case_study',
 *   allowlist: ['acf/hero', 'acf/split-media-content', ...],
 *   patternData: cachedPatternData,  // optional
 * });
 * ```
 */

import { analyzeContent } from './content-analyzer.js';
import {
  parsePatternResponse,
  cachePatternData,
  getCachedPatternData,
  calculatePatternAlignment,
} from './pattern-service.js';
import { scoreAllChunks } from './block-scorer.js';
import { configureBlocks } from './variation-configurator.js';
import type {
  ContentProfile,
  PatternData,
  ContentDrivenPlan,
  ConfiguredBlock,
  ScoredBlock,
} from './types.js';

// Re-export types and utilities
export * from './types.js';
export { analyzeContent } from './content-analyzer.js';
export {
  parsePatternResponse,
  cachePatternData,
  getCachedPatternData,
  getWeightedPreferences,
  getPositionAppropriateBlocks,
  clearPatternCache,
} from './pattern-service.js';
export { scoreBlocksForChunk, scoreAllChunks, selectBestBlock } from './block-scorer.js';
export { configureBlocks } from './variation-configurator.js';

/**
 * Input for content-driven planning
 */
export interface ContentDrivenPlanInput {
  rawText: string;
  assets?: Array<{
    source: string;
    source_value: string;
    type: 'image' | 'video';
    caption?: string;
    alt_text?: string;
    featured?: boolean;
    width?: number;
    height?: number;
  }>;
  postType: 'project' | 'post' | 'page';
  intent: string;
  allowlist: string[];
  patternData?: PatternData | null;
  patternResponse?: Record<string, unknown>; // Raw response from schema_analyze_patterns
}

/**
 * Create a content-driven plan
 *
 * This is the main entry point for the new planning system. It analyzes content,
 * scores blocks based on patterns and content characteristics, and configures
 * block variations for optimal presentation.
 */
export async function createContentDrivenPlan(
  input: ContentDrivenPlanInput
): Promise<ContentDrivenPlan> {
  const { rawText, assets = [], postType, intent, allowlist } = input;

  const warnings: string[] = [];
  const suggestions: string[] = [];

  // 1. Analyze content
  const contentProfile = analyzeContent(rawText, assets);

  if (contentProfile.chunks.length === 0) {
    warnings.push('No content chunks detected. Adding default intro chunk.');
    // Add a default chunk for empty content
    contentProfile.chunks.push({
      id: 'chunk-1',
      type: 'intro',
      confidence: 0.5,
      textContent: rawText || 'Welcome',
      wordCount: rawText.split(/\s+/).length,
      associatedMedia: [],
      suggestedBlocks: ['core/paragraph'],
      position: 'opening',
      metadata: {},
    });
  }

  // 2. Get or parse pattern data
  let patternData = input.patternData || null;

  if (!patternData && input.patternResponse) {
    patternData = parsePatternResponse(input.patternResponse);
    // Cache for future use
    cachePatternData(postType, patternData);
  } else if (!patternData) {
    // Try to get cached pattern data
    patternData = getCachedPatternData(postType);
  }

  if (!patternData) {
    suggestions.push(
      `No pattern data available for ${postType}. Consider calling schema_analyze_patterns first for better block selection.`
    );
  }

  // 3. Score and select blocks for all chunks
  const scoredBlocks = scoreAllChunks(
    contentProfile,
    patternData,
    allowlist,
    postType,
    intent
  );

  if (scoredBlocks.length === 0) {
    warnings.push('No blocks could be scored. Using fallback blocks.');
    // Add fallback blocks based on position
    const fallbackBlocks: ScoredBlock[] = [];

    for (const chunk of contentProfile.chunks) {
      let fallbackBlock: string;
      switch (chunk.position) {
        case 'opening':
          fallbackBlock = allowlist.includes('acf/hero') ? 'acf/hero' : 'core/paragraph';
          break;
        case 'closing':
          fallbackBlock = allowlist.includes('acf/cta') ? 'acf/cta' : 'core/paragraph';
          break;
        default:
          fallbackBlock = allowlist.includes('acf/text') ? 'acf/text' : 'core/paragraph';
      }

      fallbackBlocks.push({
        blockName: fallbackBlock,
        score: 5,
        scoreBreakdown: {
          patternWeight: 5,
          contentMatch: 5,
          mediaCompatibility: 5,
          positionFit: 5,
        },
        forChunk: chunk.id,
        variationHints: {},
      });
    }

    scoredBlocks.push(...fallbackBlocks);
  }

  // 4. Configure block variations
  const configuredBlocks = configureBlocks(scoredBlocks, contentProfile);

  // 5. Calculate overall metrics
  const avgConfidence =
    configuredBlocks.reduce((sum, b) => sum + b.confidence, 0) / configuredBlocks.length;

  const blockNames = configuredBlocks.map((b) => b.blockName);
  const patternAlignment = calculatePatternAlignment(blockNames, patternData);

  // 6. Generate suggestions based on analysis
  if (contentProfile.hasTestimonial && !blockNames.includes('acf/testimonial')) {
    suggestions.push(
      'Testimonial detected in content but no testimonial block selected. Consider adding one manually.'
    );
  }

  if (contentProfile.hasMultipleImages && !blockNames.includes('acf/image-grid')) {
    suggestions.push(
      'Multiple images detected. Consider using acf/image-grid for better presentation.'
    );
  }

  if (contentProfile.contentDensity === 'dense' && contentProfile.chunks.length < 3) {
    suggestions.push(
      'Dense content detected. Consider breaking into more sections for better readability.'
    );
  }

  if (patternAlignment < 0.3 && patternData) {
    warnings.push(
      `Plan alignment with existing patterns is low (${(patternAlignment * 100).toFixed(0)}%). This may look inconsistent with other ${postType} posts.`
    );
  }

  return {
    blocks: configuredBlocks,
    confidenceScore: avgConfidence,
    patternAlignment,
    warnings,
    suggestions,
  };
}

/**
 * Convert configured blocks to the serialized format expected by createBlocks()
 *
 * This bridges the new content-driven system with the existing block template registry.
 */
export function toBlockTreeFormat(
  configuredBlocks: ConfiguredBlock[]
): Array<{ blockName: string; content: Record<string, unknown> }> {
  return configuredBlocks.map((block) => ({
    blockName: block.blockName,
    content: {
      ...block.content,
      // Include variation settings in content for ACF blocks
      ...(block.blockName.startsWith('acf/') ? block.variations : {}),
    },
  }));
}

/**
 * Get a summary of the content analysis for debugging or display
 */
export function getAnalysisSummary(profile: ContentProfile): string {
  const lines: string[] = [];

  lines.push(`Content Analysis Summary:`);
  lines.push(`- Total words: ${profile.totalWordCount}`);
  lines.push(`- Segments: ${profile.textSegments.length}`);
  lines.push(`- Media items: ${profile.mediaCount}`);
  lines.push(`- Content density: ${profile.contentDensity}`);
  lines.push(`- Visual emphasis: ${profile.visualEmphasis}`);

  if (profile.hasTestimonial) {
    lines.push(`- Testimonial detected: "${profile.testimonialData?.quote.slice(0, 50)}..."`);
  }

  if (profile.hasMetrics) {
    lines.push(`- Metrics detected: ${profile.metricsList.slice(0, 3).join(', ')}`);
  }

  lines.push(`\nChunks (${profile.chunks.length}):`);
  for (const chunk of profile.chunks) {
    lines.push(
      `  - [${chunk.position}] ${chunk.type} (${(chunk.confidence * 100).toFixed(0)}% confidence, ${chunk.wordCount} words)`
    );
  }

  return lines.join('\n');
}

/**
 * Validate that a plan can be executed
 */
export function validatePlan(plan: ContentDrivenPlan, allowlist: string[]): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  for (const block of plan.blocks) {
    if (!allowlist.includes(block.blockName)) {
      errors.push(`Block "${block.blockName}" is not in the allowlist.`);
    }

    if (block.confidence < 0.2) {
      errors.push(
        `Block "${block.blockName}" has very low confidence (${(block.confidence * 100).toFixed(0)}%).`
      );
    }
  }

  if (plan.blocks.length === 0) {
    errors.push('Plan contains no blocks.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export default {
  createContentDrivenPlan,
  toBlockTreeFormat,
  getAnalysisSummary,
  validatePlan,
};
