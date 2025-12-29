/**
 * Pattern Service
 *
 * Manages pattern data from existing WordPress posts. Caches pattern analysis
 * results and provides weighted block preferences based on actual usage.
 */

import type { PatternData, BlockUsageEntry } from './types.js';
import { BLOCK_PREFERENCES } from '../wordpress/types.js';

/**
 * Cache for pattern data by post type
 * In production, this could be backed by a database or Redis
 */
const patternCache: Map<string, { data: PatternData; timestamp: number }> = new Map();

/**
 * Cache TTL in milliseconds (5 minutes)
 */
const CACHE_TTL = 5 * 60 * 1000;

/**
 * Parse raw pattern response from schema_analyze_patterns into PatternData
 */
export function parsePatternResponse(response: Record<string, unknown>): PatternData {
  // Handle the response format from schema_analyze_patterns
  const blockUsage: BlockUsageEntry[] = [];

  if (Array.isArray(response.block_usage)) {
    for (const entry of response.block_usage) {
      blockUsage.push({
        blockName: String(entry.block_name || ''),
        count: Number(entry.count || 0),
        percentage: Number(entry.percentage || 0),
        positionBias: (entry.position_bias as 'intro' | 'body' | 'closing') || 'body',
        positions: {
          first: Number(entry.positions?.first || 0),
          middle: Number(entry.positions?.middle || 0),
          last: Number(entry.positions?.last || 0),
        },
      });
    }
  }

  const patterns = response.patterns as Record<string, unknown> | undefined;
  const recommendations = response.recommendations as Record<string, unknown> | undefined;

  return {
    postType: String(response.post_type || ''),
    postsAnalyzed: Number(response.posts_analyzed || 0),
    blockUsage,
    patterns: {
      commonPairs: (patterns?.common_pairs as Record<string, number>) || {},
      openingSequences: (patterns?.opening_sequences as Record<string, number>) || {},
      closingSequences: (patterns?.closing_sequences as Record<string, number>) || {},
    },
    recommendations: {
      introBlock: recommendations?.intro_block as string | undefined,
      closingBlock: recommendations?.closing_block as string | undefined,
      mostUsedBlocks: recommendations?.most_used_blocks as string[] | undefined,
      blockPreference: recommendations?.block_preference as 'ACF-heavy' | 'Core-heavy' | undefined,
      acfUsagePercentage: recommendations?.acf_usage_percentage as number | undefined,
    },
  };
}

/**
 * Cache pattern data for a post type
 */
export function cachePatternData(postType: string, data: PatternData): void {
  patternCache.set(postType, {
    data,
    timestamp: Date.now(),
  });
}

/**
 * Get cached pattern data if still valid
 */
export function getCachedPatternData(postType: string): PatternData | null {
  const cached = patternCache.get(postType);
  if (!cached) return null;

  // Check if cache is still valid
  if (Date.now() - cached.timestamp > CACHE_TTL) {
    patternCache.delete(postType);
    return null;
  }

  return cached.data;
}

/**
 * Clear pattern cache (for testing or manual refresh)
 */
export function clearPatternCache(): void {
  patternCache.clear();
}

/**
 * Get weighted block preferences combining static preferences with pattern data
 *
 * This is the key function that makes block selection dynamic. It takes the
 * static BLOCK_PREFERENCES and adjusts the order based on actual usage patterns.
 */
export function getWeightedPreferences(
  contentType: string,
  patternData: PatternData | null,
  allowlist: string[]
): string[] {
  // Start with static preferences
  const staticPrefs = BLOCK_PREFERENCES[contentType] || [];

  // If no pattern data, fall back to static preferences
  if (!patternData || patternData.blockUsage.length === 0) {
    return staticPrefs.filter((block) => allowlist.includes(block));
  }

  // Create a map of block -> usage percentage
  const usageMap = new Map<string, number>();
  for (const entry of patternData.blockUsage) {
    usageMap.set(entry.blockName, entry.percentage);
  }

  // Score each static preference by usage
  const scored: Array<{ block: string; score: number }> = [];

  for (const block of staticPrefs) {
    if (!allowlist.includes(block)) continue;

    // Base score from position in static list (higher = earlier)
    const positionScore = (staticPrefs.length - staticPrefs.indexOf(block)) / staticPrefs.length;

    // Usage score (0-1 range, based on percentage)
    const usageScore = (usageMap.get(block) || 0) / 100;

    // Combined score: 40% position, 60% usage
    const score = positionScore * 0.4 + usageScore * 0.6;

    scored.push({ block, score });
  }

  // Also include blocks that are heavily used but not in static preferences
  for (const entry of patternData.blockUsage) {
    const block = entry.blockName;
    if (!allowlist.includes(block)) continue;
    if (scored.some((s) => s.block === block)) continue;

    // Only include if usage is significant (>10%)
    if (entry.percentage >= 10) {
      scored.push({
        block,
        score: entry.percentage / 100 * 0.5, // Weight less than static prefs
      });
    }
  }

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  return scored.map((s) => s.block);
}

/**
 * Get position-appropriate blocks based on pattern data
 *
 * Uses position_bias and opening/closing sequences to determine
 * which blocks work best at each position.
 */
export function getPositionAppropriateBlocks(
  position: 'opening' | 'body' | 'closing',
  patternData: PatternData | null,
  allowlist: string[]
): string[] {
  if (!patternData) {
    // Default position-based preferences
    switch (position) {
      case 'opening':
        return ['acf/hero', 'core/paragraph', 'acf/text'].filter((b) => allowlist.includes(b));
      case 'closing':
        return ['acf/cta', 'core/buttons', 'core/paragraph'].filter((b) => allowlist.includes(b));
      default:
        return allowlist;
    }
  }

  // Filter blocks by position bias
  const positionBlocks: Array<{ block: string; score: number }> = [];

  for (const entry of patternData.blockUsage) {
    if (!allowlist.includes(entry.blockName)) continue;

    // Check if this block's position bias matches
    let score = 0;

    if (entry.positionBias === position) {
      score += 0.5;
    }

    // Position-specific scoring
    switch (position) {
      case 'opening':
        score += entry.positions.first / Math.max(entry.count, 1);
        break;
      case 'closing':
        score += entry.positions.last / Math.max(entry.count, 1);
        break;
      default:
        score += entry.positions.middle / Math.max(entry.count, 1);
    }

    // Add base usage score
    score += entry.percentage / 200; // Half weight for general usage

    if (score > 0.1) {
      positionBlocks.push({ block: entry.blockName, score });
    }
  }

  // Use recommendations for opening/closing
  if (position === 'opening' && patternData.recommendations.introBlock) {
    const introBlock = patternData.recommendations.introBlock;
    if (allowlist.includes(introBlock)) {
      const existing = positionBlocks.find((b) => b.block === introBlock);
      if (existing) {
        existing.score += 0.3;
      } else {
        positionBlocks.push({ block: introBlock, score: 0.5 });
      }
    }
  }

  if (position === 'closing' && patternData.recommendations.closingBlock) {
    const closingBlock = patternData.recommendations.closingBlock;
    if (allowlist.includes(closingBlock)) {
      const existing = positionBlocks.find((b) => b.block === closingBlock);
      if (existing) {
        existing.score += 0.3;
      } else {
        positionBlocks.push({ block: closingBlock, score: 0.5 });
      }
    }
  }

  // Sort and return
  positionBlocks.sort((a, b) => b.score - a.score);
  return positionBlocks.map((b) => b.block);
}

/**
 * Get common block pairs from pattern data
 *
 * Returns blocks that commonly follow a given block.
 */
export function getCommonFollowers(
  precedingBlock: string,
  patternData: PatternData | null,
  allowlist: string[]
): string[] {
  if (!patternData) return [];

  const followers: Array<{ block: string; count: number }> = [];

  for (const [pair, count] of Object.entries(patternData.patterns.commonPairs)) {
    const [from, to] = pair.split('->');
    if (from === precedingBlock && allowlist.includes(to)) {
      followers.push({ block: to, count });
    }
  }

  followers.sort((a, b) => b.count - a.count);
  return followers.map((f) => f.block);
}

/**
 * Calculate how well a proposed block sequence aligns with existing patterns
 *
 * Returns a score from 0-1 indicating pattern alignment.
 */
export function calculatePatternAlignment(
  proposedBlocks: string[],
  patternData: PatternData | null
): number {
  if (!patternData || proposedBlocks.length < 2) return 0.5;

  let matchCount = 0;
  let totalPairs = 0;

  // Check each consecutive pair
  for (let i = 0; i < proposedBlocks.length - 1; i++) {
    const pair = `${proposedBlocks[i]}->${proposedBlocks[i + 1]}`;
    if (patternData.patterns.commonPairs[pair]) {
      matchCount += patternData.patterns.commonPairs[pair];
    }
    totalPairs++;
  }

  // Check opening sequence
  if (proposedBlocks.length >= 2) {
    const openingSeq = `${proposedBlocks[0]}->${proposedBlocks[1]}`;
    if (patternData.patterns.openingSequences[openingSeq]) {
      matchCount += 2; // Bonus for matching opening
    }
  }

  // Check closing sequence
  if (proposedBlocks.length >= 2) {
    const lastIdx = proposedBlocks.length - 1;
    const closingSeq = `${proposedBlocks[lastIdx - 1]}->${proposedBlocks[lastIdx]}`;
    if (patternData.patterns.closingSequences[closingSeq]) {
      matchCount += 2; // Bonus for matching closing
    }
  }

  // Normalize to 0-1 range
  const maxPossible = totalPairs + 4; // pairs + potential opening/closing bonuses
  return Math.min(matchCount / maxPossible, 1.0);
}

/**
 * Get block preference based on pattern data (ACF vs Core)
 */
export function getBlockTypePreference(patternData: PatternData | null): 'acf' | 'core' | 'balanced' {
  if (!patternData?.recommendations.blockPreference) {
    return 'balanced';
  }

  if (patternData.recommendations.blockPreference === 'ACF-heavy') {
    return 'acf';
  }

  return 'core';
}

export default {
  parsePatternResponse,
  cachePatternData,
  getCachedPatternData,
  clearPatternCache,
  getWeightedPreferences,
  getPositionAppropriateBlocks,
  getCommonFollowers,
  calculatePatternAlignment,
  getBlockTypePreference,
};
