/**
 * Content-Driven Planner Types
 *
 * This module defines the interfaces for the content-driven block selection system.
 * Instead of hardcoded templates, the planner analyzes content characteristics and
 * uses pattern data from existing posts to dynamically select and configure blocks.
 */

/**
 * A segment of text with analysis metadata
 */
export interface TextSegment {
  content: string;
  wordCount: number;
  hasQuote: boolean;
  hasMetric: boolean;
  hasList: boolean;
  hasCode: boolean;
  headingLevel?: number; // 1-6 if this segment starts with a heading
  isIntro?: boolean; // First substantive paragraph
  isConclusion?: boolean; // Last substantive paragraph
}

/**
 * A media item with dimensional analysis
 */
export interface MediaItem {
  source: 'url' | 'wp-media-id' | 'mcp-client-upload';
  sourceValue: string;
  type: 'image' | 'video' | 'lottie';
  width?: number;
  height?: number;
  aspectRatio?: AspectRatioCategory;
  caption?: string;
  altText?: string;
  featured?: boolean;
}

/**
 * Categorized aspect ratios for layout decisions
 */
export type AspectRatioCategory =
  | 'ultrawide' // 21:9 or wider
  | 'wide' // 16:9
  | 'standard' // 4:3
  | 'square' // 1:1
  | 'portrait' // 3:4
  | 'tall' // 9:16
  | 'ultratall'; // taller than 9:16 (full page screenshots)

/**
 * Semantic content chunk - a logical section of content
 */
export interface ContentChunk {
  id: string;
  type: ChunkType;
  confidence: number; // 0-1, how confident we are in the type classification
  textContent: string;
  wordCount: number;
  associatedMedia: MediaItem[];
  suggestedBlocks: string[]; // Preliminary block suggestions before scoring
  position: 'opening' | 'body' | 'closing';
  metadata: ChunkMetadata;
}

export type ChunkType =
  | 'intro'
  | 'problem'
  | 'approach'
  | 'solution'
  | 'outcome'
  | 'metrics'
  | 'testimonial'
  | 'media_showcase'
  | 'feature_list'
  | 'comparison'
  | 'timeline'
  | 'cta'
  | 'generic';

export interface ChunkMetadata {
  hasHeading?: boolean;
  headingText?: string;
  bulletPoints?: string[];
  metrics?: string[];
  quote?: string;
  attribution?: string;
}

/**
 * Complete content profile from analysis
 */
export interface ContentProfile {
  // Text analysis
  textSegments: TextSegment[];
  totalWordCount: number;
  averageSegmentLength: 'short' | 'medium' | 'long';

  // Media analysis
  mediaItems: MediaItem[];
  dominantAspectRatio: AspectRatioCategory | null;
  mediaCount: number;
  hasMultipleImages: boolean;

  // Content indicators
  hasTestimonial: boolean;
  testimonialData?: {
    quote: string;
    attribution: string | null;
  };
  hasMetrics: boolean;
  metricsList: string[];
  hasBulletLists: boolean;
  hasCodeBlocks: boolean;

  // Semantic chunks (derived from text structure)
  chunks: ContentChunk[];

  // Overall content characteristics
  contentDensity: 'light' | 'medium' | 'dense';
  visualEmphasis: 'text-heavy' | 'balanced' | 'media-heavy';
}

/**
 * Pattern data from existing posts (from schema_analyze_patterns)
 */
export interface PatternData {
  postType: string;
  postsAnalyzed: number;
  blockUsage: BlockUsageEntry[];
  patterns: {
    commonPairs: Record<string, number>; // "block1->block2": count
    openingSequences: Record<string, number>;
    closingSequences: Record<string, number>;
  };
  recommendations: {
    introBlock?: string;
    closingBlock?: string;
    mostUsedBlocks?: string[];
    blockPreference?: 'ACF-heavy' | 'Core-heavy';
    acfUsagePercentage?: number;
  };
}

export interface BlockUsageEntry {
  blockName: string;
  count: number;
  percentage: number;
  positionBias: 'intro' | 'body' | 'closing';
  positions: {
    first: number;
    middle: number;
    last: number;
  };
}

/**
 * Scored block candidate
 */
export interface ScoredBlock {
  blockName: string;
  score: number;
  scoreBreakdown: {
    patternWeight: number; // From usage frequency
    contentMatch: number; // From content type matching
    mediaCompatibility: number; // From media requirements
    positionFit: number; // From position appropriateness
  };
  forChunk: string; // ContentChunk.id
  variationHints: VariationHints;
}

/**
 * Hints for block variation configuration
 */
export interface VariationHints {
  // For split-media-content
  suggestSticky?: boolean;
  suggestLayout?: 'media_left' | 'media_right';
  suggestMediaOptions?: 'Standard Media' | 'Multiple Images' | 'Freeform Media';
  suggestMultipleGroups?: boolean;
  groupCount?: number;

  // For general blocks
  suggestAlignment?: 'left' | 'center' | 'right' | 'wide' | 'full';
  suggestHeadingLevel?: number;

  // For cta blocks
  suggestButtonStyle?: 'primary' | 'secondary' | 'outline';
}

/**
 * Fully configured block ready for serialization
 */
export interface ConfiguredBlock {
  blockName: string;
  content: Record<string, unknown>; // ACF field values or attributes
  innerHTML?: string;
  confidence: number;
  sourceChunkId: string;
  variations: AppliedVariations;
}

/**
 * Applied variation settings
 */
export interface AppliedVariations {
  // split-media-content specific
  sticky?: boolean;
  layout?: 'media_left' | 'media_right';
  mediaOptions?: 'Standard Media' | 'Multiple Images' | 'Freeform Media';
  groupCount?: number;

  // General
  alignment?: string;
  className?: string;

  // Applied based on hints
  [key: string]: unknown;
}

/**
 * Block selection context for scoring
 */
export interface BlockSelectionContext {
  postType: 'project' | 'post' | 'page';
  intent: string;
  contentProfile: ContentProfile;
  patternData: PatternData | null;
  allowlist: string[];
  position: 'opening' | 'body' | 'closing';
  previousBlock?: string;
  nextChunkType?: ChunkType;
}

/**
 * Result of the content-driven planning process
 */
export interface ContentDrivenPlan {
  blocks: ConfiguredBlock[];
  confidenceScore: number; // Overall plan confidence
  patternAlignment: number; // How well plan matches existing patterns
  warnings: string[];
  suggestions: string[];
}
