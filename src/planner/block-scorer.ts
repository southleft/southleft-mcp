/**
 * Block Scorer
 *
 * Scores block candidates for each content chunk using a multi-factor
 * scoring algorithm. Combines pattern data, content matching, media
 * compatibility, and position appropriateness.
 */

import type {
  ContentChunk,
  ContentProfile,
  PatternData,
  ScoredBlock,
  VariationHints,
  BlockSelectionContext,
  ChunkType,
  AspectRatioCategory,
} from './types.js';
import {
  getWeightedPreferences,
  getPositionAppropriateBlocks,
  getCommonFollowers,
  getBlockTypePreference,
} from './pattern-service.js';

/**
 * Content type to block mapping scores
 * Higher score = better match for that content type
 */
const CONTENT_BLOCK_SCORES: Record<ChunkType, Record<string, number>> = {
  intro: {
    'acf/hero': 10,
    'core/cover': 8,
    'core/paragraph': 5,
    'acf/text': 4,
  },
  problem: {
    'acf/split-media-content': 9,
    'acf/text': 7,
    'core/paragraph': 5,
    'core/columns': 4,
  },
  approach: {
    'acf/split-media-content': 9,
    'acf/text': 7,
    'core/paragraph': 5,
    'core/list': 4,
  },
  solution: {
    'acf/split-media-content': 9,
    'acf/text': 7,
    'core/paragraph': 5,
  },
  outcome: {
    'acf/text': 8,
    'core/list': 7,
    'core/paragraph': 5,
    'acf/split-media-content': 4,
  },
  metrics: {
    'core/list': 8,
    'acf/text': 7,
    'core/paragraph': 5,
    'core/table': 4,
  },
  testimonial: {
    'acf/testimonial': 10,
    'core/quote': 8,
    'core/paragraph': 3,
  },
  media_showcase: {
    'acf/image-grid': 10,
    'acf/slideshow': 9,
    'core/gallery': 8,
    'acf/split-media-content': 6,
    'core/image': 4,
  },
  feature_list: {
    'core/list': 9,
    'acf/text': 7,
    'core/columns': 5,
    'core/paragraph': 4,
  },
  comparison: {
    'acf/split-media-content': 9,
    'core/columns': 7,
    'core/table': 5,
  },
  timeline: {
    'acf/split-media-content': 8,
    'acf/text': 6,
    'core/list': 5,
  },
  cta: {
    'acf/cta': 10,
    'core/buttons': 8,
    'core/paragraph': 3,
  },
  generic: {
    'core/paragraph': 5,
    'acf/text': 5,
  },
};

/**
 * Media compatibility scores
 * Scores blocks based on how well they handle different media configurations
 */
const MEDIA_COMPATIBILITY: Record<string, {
  multipleImages: number;
  tallImage: number;
  video: number;
  noMedia: number;
}> = {
  'acf/split-media-content': { multipleImages: 6, tallImage: 10, video: 8, noMedia: 2 },
  'acf/image-grid': { multipleImages: 10, tallImage: 3, video: 2, noMedia: 0 },
  'acf/slideshow': { multipleImages: 9, tallImage: 5, video: 4, noMedia: 0 },
  'core/gallery': { multipleImages: 8, tallImage: 4, video: 2, noMedia: 0 },
  'core/image': { multipleImages: 2, tallImage: 6, video: 0, noMedia: 0 },
  'core/video': { multipleImages: 0, tallImage: 0, video: 10, noMedia: 0 },
  'core/cover': { multipleImages: 3, tallImage: 7, video: 6, noMedia: 4 },
  'acf/text': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 8 },
  'core/paragraph': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 7 },
  'core/list': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 8 },
  'acf/cta': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 9 },
  'core/buttons': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 8 },
  'acf/hero': { multipleImages: 3, tallImage: 6, video: 5, noMedia: 6 },
  'acf/testimonial': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 9 },
  'core/quote': { multipleImages: 0, tallImage: 0, video: 0, noMedia: 8 },
};

/**
 * Position scores for blocks
 */
const POSITION_SCORES: Record<string, {
  opening: number;
  body: number;
  closing: number;
}> = {
  'acf/hero': { opening: 10, body: 2, closing: 1 },
  'core/cover': { opening: 8, body: 4, closing: 2 },
  'acf/cta': { opening: 1, body: 3, closing: 10 },
  'core/buttons': { opening: 2, body: 4, closing: 8 },
  'acf/split-media-content': { opening: 4, body: 9, closing: 4 },
  'acf/text': { opening: 5, body: 8, closing: 5 },
  'core/paragraph': { opening: 6, body: 7, closing: 5 },
  'acf/image-grid': { opening: 2, body: 8, closing: 3 },
  'acf/testimonial': { opening: 1, body: 6, closing: 7 },
  'core/quote': { opening: 2, body: 6, closing: 6 },
  'core/list': { opening: 3, body: 8, closing: 4 },
};

/**
 * Score all candidate blocks for a content chunk
 */
export function scoreBlocksForChunk(
  chunk: ContentChunk,
  context: BlockSelectionContext
): ScoredBlock[] {
  const { patternData, allowlist, position, previousBlock } = context;

  // Get candidate blocks from multiple sources
  const candidates = new Set<string>();

  // 1. Chunk's suggested blocks
  for (const block of chunk.suggestedBlocks) {
    if (allowlist.includes(block)) {
      candidates.add(block);
    }
  }

  // 2. Pattern-weighted preferences for the chunk type
  const weightedPrefs = getWeightedPreferences(chunk.type, patternData, allowlist);
  for (const block of weightedPrefs.slice(0, 5)) {
    candidates.add(block);
  }

  // 3. Position-appropriate blocks
  const positionBlocks = getPositionAppropriateBlocks(position, patternData, allowlist);
  for (const block of positionBlocks.slice(0, 3)) {
    candidates.add(block);
  }

  // 4. Common followers of previous block
  if (previousBlock) {
    const followers = getCommonFollowers(previousBlock, patternData, allowlist);
    for (const block of followers.slice(0, 2)) {
      candidates.add(block);
    }
  }

  // Score each candidate
  const scored: ScoredBlock[] = [];

  for (const blockName of candidates) {
    const score = calculateBlockScore(blockName, chunk, context);
    scored.push(score);
  }

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  return scored;
}

/**
 * Calculate comprehensive score for a single block
 */
function calculateBlockScore(
  blockName: string,
  chunk: ContentChunk,
  context: BlockSelectionContext
): ScoredBlock {
  const { contentProfile, patternData, position, previousBlock } = context;

  // 1. Pattern weight (0-10)
  const patternWeight = calculatePatternWeight(blockName, patternData);

  // 2. Content match (0-10)
  const contentMatch = calculateContentMatch(blockName, chunk);

  // 3. Media compatibility (0-10)
  const mediaCompatibility = calculateMediaCompatibility(
    blockName,
    chunk.associatedMedia,
    contentProfile
  );

  // 4. Position fit (0-10)
  const positionFit = calculatePositionFit(blockName, position, previousBlock, patternData);

  // Weighted combination
  // Weights can be adjusted based on priority
  const weights = {
    pattern: 0.25, // 25% weight to pattern alignment
    content: 0.30, // 30% weight to content match
    media: 0.25, // 25% weight to media compatibility
    position: 0.20, // 20% weight to position fit
  };

  const score =
    patternWeight * weights.pattern +
    contentMatch * weights.content +
    mediaCompatibility * weights.media +
    positionFit * weights.position;

  // Generate variation hints based on content analysis
  const variationHints = generateVariationHints(blockName, chunk, contentProfile);

  return {
    blockName,
    score,
    scoreBreakdown: {
      patternWeight,
      contentMatch,
      mediaCompatibility,
      positionFit,
    },
    forChunk: chunk.id,
    variationHints,
  };
}

/**
 * Calculate pattern-based weight for a block
 */
function calculatePatternWeight(blockName: string, patternData: PatternData | null): number {
  if (!patternData) return 5; // Neutral score if no pattern data

  const usage = patternData.blockUsage.find((u) => u.blockName === blockName);
  if (!usage) return 2; // Low score for blocks not in patterns

  // Normalize percentage to 0-10 scale
  // A block used 50% of the time gets score 10
  return Math.min(usage.percentage / 5, 10);
}

/**
 * Calculate content type match score
 */
function calculateContentMatch(blockName: string, chunk: ContentChunk): number {
  const typeScores = CONTENT_BLOCK_SCORES[chunk.type] || CONTENT_BLOCK_SCORES.generic;
  const baseScore = typeScores[blockName] || 3;

  // Bonus for high confidence chunk classification
  const confidenceBonus = chunk.confidence * 2;

  return Math.min(baseScore + confidenceBonus, 10);
}

/**
 * Calculate media compatibility score
 */
function calculateMediaCompatibility(
  blockName: string,
  chunkMedia: Array<{ type: string; aspectRatio?: AspectRatioCategory }>,
  contentProfile: ContentProfile
): number {
  const compat = MEDIA_COMPATIBILITY[blockName];
  if (!compat) return 5; // Neutral for unknown blocks

  // Determine media situation
  const hasVideo = chunkMedia.some((m) => m.type === 'video');
  const hasTallImage = chunkMedia.some(
    (m) => m.aspectRatio === 'tall' || m.aspectRatio === 'ultratall'
  );
  const hasMultipleImages = chunkMedia.filter((m) => m.type === 'image').length > 1;
  const hasNoMedia = chunkMedia.length === 0;

  // Calculate score based on media situation
  if (hasNoMedia) return compat.noMedia;
  if (hasVideo) return compat.video;
  if (hasMultipleImages) return compat.multipleImages;
  if (hasTallImage) return compat.tallImage;

  // Single image, standard aspect ratio
  return (compat.multipleImages + compat.tallImage) / 2;
}

/**
 * Calculate position fit score
 */
function calculatePositionFit(
  blockName: string,
  position: 'opening' | 'body' | 'closing',
  previousBlock: string | undefined,
  patternData: PatternData | null
): number {
  // Start with static position scores
  const posScores = POSITION_SCORES[blockName];
  let score = posScores ? posScores[position] : 5;

  // Bonus for matching pattern data position bias
  if (patternData) {
    const usage = patternData.blockUsage.find((u) => u.blockName === blockName);
    if (usage && usage.positionBias === position) {
      score += 2;
    }

    // Bonus for common pair with previous block
    if (previousBlock) {
      const pairKey = `${previousBlock}->${blockName}`;
      if (patternData.patterns.commonPairs[pairKey]) {
        score += 2;
      }
    }
  }

  return Math.min(score, 10);
}

/**
 * Generate variation hints based on content analysis
 */
function generateVariationHints(
  blockName: string,
  chunk: ContentChunk,
  contentProfile: ContentProfile
): VariationHints {
  const hints: VariationHints = {};

  // Split-media-content specific hints
  if (blockName === 'acf/split-media-content') {
    // Check for tall images -> suggest sticky
    const hasTallImage = chunk.associatedMedia.some(
      (m) => m.aspectRatio === 'tall' || m.aspectRatio === 'ultratall'
    );
    if (hasTallImage) {
      hints.suggestSticky = true;
    }

    // Check for multiple images -> suggest multiple images option
    const imageCount = chunk.associatedMedia.filter((m) => m.type === 'image').length;
    if (imageCount > 1) {
      hints.suggestMediaOptions = 'Multiple Images';
    }

    // Check for multiple content sections -> suggest multiple groups
    // This is a heuristic based on word count and structure
    if (chunk.wordCount > 200 && contentProfile.hasBulletLists) {
      hints.suggestMultipleGroups = true;
      hints.groupCount = Math.min(Math.ceil(chunk.wordCount / 150), 4);
    }

    // Alternate layout based on chunk position
    if (chunk.position === 'opening') {
      hints.suggestLayout = 'media_right';
    } else {
      // Alternate for visual variety
      hints.suggestLayout = chunk.id.endsWith('2') || chunk.id.endsWith('4')
        ? 'media_left'
        : 'media_right';
    }
  }

  // Heading level hints
  if (blockName === 'core/heading' || chunk.metadata.hasHeading) {
    hints.suggestHeadingLevel = chunk.position === 'opening' ? 1 : 2;
  }

  // CTA button style hints
  if (blockName === 'acf/cta' || blockName === 'core/buttons') {
    hints.suggestButtonStyle = chunk.position === 'closing' ? 'primary' : 'secondary';
  }

  // Alignment hints based on content
  if (contentProfile.visualEmphasis === 'media-heavy') {
    hints.suggestAlignment = 'wide';
  }

  return hints;
}

/**
 * Select the best block for a chunk from scored candidates
 */
export function selectBestBlock(scoredBlocks: ScoredBlock[]): ScoredBlock | null {
  if (scoredBlocks.length === 0) return null;

  // The first block is already the highest scored
  return scoredBlocks[0];
}

/**
 * Score and select blocks for all chunks in a content profile
 */
export function scoreAllChunks(
  contentProfile: ContentProfile,
  patternData: PatternData | null,
  allowlist: string[],
  postType: 'project' | 'post' | 'page',
  intent: string
): ScoredBlock[] {
  const selectedBlocks: ScoredBlock[] = [];
  let previousBlock: string | undefined;

  for (const chunk of contentProfile.chunks) {
    const context: BlockSelectionContext = {
      postType,
      intent,
      contentProfile,
      patternData,
      allowlist,
      position: chunk.position,
      previousBlock,
      nextChunkType: undefined, // Could be set from next chunk
    };

    const scored = scoreBlocksForChunk(chunk, context);
    const best = selectBestBlock(scored);

    if (best) {
      selectedBlocks.push(best);
      previousBlock = best.blockName;
    }
  }

  return selectedBlocks;
}

export default {
  scoreBlocksForChunk,
  selectBestBlock,
  scoreAllChunks,
};
