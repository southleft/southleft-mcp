/**
 * Content Analyzer
 *
 * Analyzes raw text and assets to produce a ContentProfile that drives
 * intelligent block selection. Instead of using hardcoded templates,
 * this module extracts content characteristics that inform dynamic layout.
 */

import type {
  ContentProfile,
  TextSegment,
  MediaItem,
  ContentChunk,
  ChunkType,
  ChunkMetadata,
  AspectRatioCategory,
} from './types.js';

// Word count thresholds for segment classification
const SEGMENT_LENGTH = {
  SHORT: 50,
  MEDIUM: 150,
};

// Content density thresholds (words per chunk)
const DENSITY = {
  LIGHT: 100,
  MEDIUM: 250,
};

/**
 * Quote detection patterns
 */
const QUOTE_PATTERNS = [
  // "Quote text" - Name, Title (attribution is Name + optional ", Title" on same line)
  /"([^"]{20,})"[\s\-–—]+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:,\s*[A-Za-z ]+)?)/,
  // "Quote text" said/says Name
  /"([^"]{20,})"\s+(?:said|says)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:,\s*[A-Za-z ]+)?)/,
  // Name said "Quote"
  /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+(?:said|says)[:\s]+"([^"]{20,})"/,
  // Block quote style (line starting with > in markdown)
  /^>\s*"?([^"\n]{20,})"?\s*$/m,
];

/**
 * Metric detection patterns
 */
const METRIC_PATTERNS = [
  // Percentage: 50%, 100%
  /\b(\d+(?:\.\d+)?)\s*%/g,
  // Dollar amounts: $1M, $500K, $1.5 million
  /\$[\d,.]+\s*(?:K|M|B|million|billion|thousand)?/gi,
  // Multipliers: 3x, 10x
  /\b(\d+(?:\.\d+)?)\s*[xX]\b/g,
  // Time reductions: reduced by 40%, cut in half
  /(?:reduced|decreased|cut|saved)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*%/gi,
  // Growth: grew 200%, increased 50%
  /(?:grew|increased|improved|boosted)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*%/gi,
  // Specific numbers with units: 500 users, 10,000 customers
  /\b(\d{1,3}(?:,\d{3})+|\d+)\s+(?:users|customers|clients|leads|conversions|downloads|signups)/gi,
];

/**
 * Heading patterns for chunk detection
 */
const HEADING_PATTERNS = [
  // Markdown headings
  /^(#{1,6})\s+(.+)$/gm,
  // ALL CAPS headings (at least 3 words)
  /^([A-Z][A-Z\s]{10,})$/gm,
  // Title Case lines followed by newline (potential headings)
  /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,6})\s*$/gm,
];

/**
 * Chunk type indicators (keywords that suggest content type)
 */
const CHUNK_INDICATORS: Record<ChunkType, RegExp[]> = {
  intro: [/^(?:welcome|introducing|meet|discover)/i, /^(?:we\s+(?:are|help|create|build))/i],
  problem: [
    /(?:challenge|problem|issue|struggle|pain\s+point)/i,
    /(?:facing|encountered|dealing\s+with)/i,
  ],
  approach: [
    /(?:approach|strategy|method|process|how\s+we)/i,
    /(?:solution|our\s+(?:plan|approach))/i,
  ],
  solution: [/(?:solution|answer|resolution|fix)/i, /(?:we\s+(?:built|created|developed))/i],
  outcome: [/(?:result|outcome|impact|achievement)/i, /(?:delivered|achieved|accomplished)/i],
  metrics: [
    /(?:\d+%|\$\d|increased|decreased|reduced|grew)/i,
    /(?:ROI|revenue|conversion|engagement)/i,
  ],
  testimonial: [
    /(?:said|says|according\s+to|testimonial)/i,
    /"[^"]{20,}"[\s\-–—]+[A-Z]/,
  ],
  media_showcase: [
    /(?:gallery|portfolio|screenshots?|designs?|visuals?)/i,
    /(?:see\s+(?:the|our)|view\s+(?:the|our))/i,
  ],
  feature_list: [/(?:features?|capabilities|benefits|includes?)/i, /(?:^[\-\*•]\s+)/m],
  comparison: [
    /(?:before\s+(?:and\s+)?after|versus|vs\.?|compared\s+to)/i,
    /(?:difference|improvement)/i,
  ],
  timeline: [
    /(?:phase\s+\d|step\s+\d|week\s+\d|month\s+\d)/i,
    /(?:first|then|next|finally|afterward)/i,
  ],
  cta: [
    /(?:get\s+started|contact\s+us|learn\s+more|schedule|book)/i,
    /(?:ready\s+to|let's\s+(?:talk|chat|connect))/i,
  ],
  generic: [], // Fallback, no specific indicators
};

/**
 * Analyzes raw text content to produce a ContentProfile
 */
export function analyzeContent(
  rawText: string,
  assets: Array<{
    source: string;
    source_value: string;
    type: 'image' | 'video';
    caption?: string;
    alt_text?: string;
    featured?: boolean;
    width?: number;
    height?: number;
  }> = []
): ContentProfile {
  // Parse text into segments
  const textSegments = parseTextSegments(rawText);

  // Analyze media items
  const mediaItems = analyzeMediaItems(assets);

  // Detect testimonials
  const testimonialData = detectTestimonial(rawText);

  // Extract metrics
  const metricsList = extractMetrics(rawText);

  // Detect lists and code
  const hasBulletLists = /^[\-\*•]\s+/m.test(rawText) || /^\d+\.\s+/m.test(rawText);
  const hasCodeBlocks = /```[\s\S]*?```/.test(rawText) || /`[^`]+`/.test(rawText);

  // Calculate word counts
  const totalWordCount = textSegments.reduce((sum, seg) => sum + seg.wordCount, 0);
  const avgWords =
    textSegments.length > 0 ? totalWordCount / textSegments.length : 0;
  const averageSegmentLength: 'short' | 'medium' | 'long' =
    avgWords < SEGMENT_LENGTH.SHORT
      ? 'short'
      : avgWords < SEGMENT_LENGTH.MEDIUM
        ? 'medium'
        : 'long';

  // Determine content density
  const contentDensity: 'light' | 'medium' | 'dense' =
    totalWordCount < DENSITY.LIGHT
      ? 'light'
      : totalWordCount < DENSITY.MEDIUM
        ? 'medium'
        : 'dense';

  // Determine visual emphasis
  const mediaRatio = mediaItems.length / Math.max(textSegments.length, 1);
  const visualEmphasis: 'text-heavy' | 'balanced' | 'media-heavy' =
    mediaRatio < 0.3 ? 'text-heavy' : mediaRatio > 0.7 ? 'media-heavy' : 'balanced';

  // Find dominant aspect ratio
  const dominantAspectRatio = findDominantAspectRatio(mediaItems);

  // Generate semantic chunks
  const chunks = generateChunks(rawText, textSegments, mediaItems);

  return {
    textSegments,
    totalWordCount,
    averageSegmentLength,
    mediaItems,
    dominantAspectRatio,
    mediaCount: mediaItems.length,
    hasMultipleImages: mediaItems.filter((m) => m.type === 'image').length > 1,
    hasTestimonial: testimonialData !== null,
    testimonialData: testimonialData || undefined,
    hasMetrics: metricsList.length > 0,
    metricsList,
    hasBulletLists,
    hasCodeBlocks,
    chunks,
    contentDensity,
    visualEmphasis,
  };
}

/**
 * Parse raw text into analyzed segments
 */
function parseTextSegments(rawText: string): TextSegment[] {
  // Split on double newlines (paragraphs) or heading markers
  const paragraphs = rawText
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const segments: TextSegment[] = [];
  let isFirst = true;

  for (let i = 0; i < paragraphs.length; i++) {
    const para = paragraphs[i];
    const wordCount = para.split(/\s+/).filter((w) => w.length > 0).length;

    // Check for heading
    const headingMatch = para.match(/^(#{1,6})\s+(.+)$/);
    const headingLevel = headingMatch ? headingMatch[1].length : undefined;

    // Check for quote
    const hasQuote = QUOTE_PATTERNS.some((pattern) => pattern.test(para));

    // Check for metric
    const hasMetric = METRIC_PATTERNS.some((pattern) => pattern.test(para));

    // Check for list
    const hasList = /^[\-\*•]\s+/m.test(para) || /^\d+\.\s+/m.test(para);

    // Check for code
    const hasCode = /```/.test(para) || /`[^`]+`/.test(para);

    segments.push({
      content: para,
      wordCount,
      hasQuote,
      hasMetric,
      hasList,
      hasCode,
      headingLevel,
      isIntro: isFirst && !headingLevel,
      isConclusion: i === paragraphs.length - 1,
    });

    if (!headingLevel && wordCount > 10) {
      isFirst = false;
    }
  }

  return segments;
}

/**
 * Analyze media items and calculate aspect ratios
 */
function analyzeMediaItems(
  assets: Array<{
    source: string;
    source_value: string;
    type: 'image' | 'video';
    caption?: string;
    alt_text?: string;
    featured?: boolean;
    width?: number;
    height?: number;
  }>
): MediaItem[] {
  return assets.map((asset) => {
    let aspectRatio: AspectRatioCategory | undefined;

    if (asset.width && asset.height) {
      aspectRatio = categorizeAspectRatio(asset.width, asset.height);
    }

    return {
      source: asset.source as 'url' | 'wp-media-id' | 'mcp-client-upload',
      sourceValue: asset.source_value,
      type: asset.type,
      width: asset.width,
      height: asset.height,
      aspectRatio,
      caption: asset.caption,
      altText: asset.alt_text,
      featured: asset.featured,
    };
  });
}

/**
 * Categorize aspect ratio from dimensions
 */
function categorizeAspectRatio(width: number, height: number): AspectRatioCategory {
  const ratio = width / height;

  if (ratio >= 2.3) return 'ultrawide'; // 21:9 = 2.33
  if (ratio >= 1.6) return 'wide'; // 16:9 = 1.78
  if (ratio >= 1.2) return 'standard'; // 4:3 = 1.33
  if (ratio >= 0.9) return 'square'; // 1:1 = 1.0
  if (ratio >= 0.7) return 'portrait'; // 3:4 = 0.75
  if (ratio >= 0.5) return 'tall'; // 9:16 = 0.56
  return 'ultratall'; // Taller than 9:16
}

/**
 * Find the dominant aspect ratio among media items
 */
function findDominantAspectRatio(mediaItems: MediaItem[]): AspectRatioCategory | null {
  const withRatio = mediaItems.filter((m) => m.aspectRatio);
  if (withRatio.length === 0) return null;

  // Count occurrences
  const counts: Record<AspectRatioCategory, number> = {
    ultrawide: 0,
    wide: 0,
    standard: 0,
    square: 0,
    portrait: 0,
    tall: 0,
    ultratall: 0,
  };

  for (const item of withRatio) {
    if (item.aspectRatio) {
      counts[item.aspectRatio]++;
    }
  }

  // Find max
  let max: AspectRatioCategory = 'standard';
  let maxCount = 0;
  for (const [ratio, count] of Object.entries(counts)) {
    if (count > maxCount) {
      maxCount = count;
      max = ratio as AspectRatioCategory;
    }
  }

  return max;
}

/**
 * Detect testimonial quotes in text
 */
function detectTestimonial(
  rawText: string
): { quote: string; attribution: string | null } | null {
  for (const pattern of QUOTE_PATTERNS) {
    const match = rawText.match(pattern);
    if (match) {
      // Different patterns have different group orders
      if (pattern.source.startsWith('([A-Z]')) {
        // Name first pattern
        return { quote: match[2], attribution: match[1] };
      } else {
        // Quote first pattern
        return { quote: match[1], attribution: match[2] || null };
      }
    }
  }
  return null;
}

/**
 * Extract metrics from text
 */
function extractMetrics(rawText: string): string[] {
  const metrics: string[] = [];
  const seen = new Set<string>();

  for (const pattern of METRIC_PATTERNS) {
    // Reset lastIndex for global patterns
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(rawText)) !== null) {
      const metric = match[0].trim();
      const normalized = metric.toLowerCase();
      if (!seen.has(normalized) && metric.length > 2) {
        seen.add(normalized);
        metrics.push(metric);
      }
    }
  }

  return metrics;
}

/**
 * Generate semantic content chunks from analyzed text
 */
function generateChunks(
  rawText: string,
  segments: TextSegment[],
  mediaItems: MediaItem[]
): ContentChunk[] {
  const chunks: ContentChunk[] = [];
  let currentChunk: Partial<ContentChunk> | null = null;
  let chunkId = 0;

  // Distribute media across chunks (simple round-robin for now)
  const mediaPerChunk = Math.ceil(mediaItems.length / Math.max(segments.length, 1));

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];

    // Determine position
    const position: 'opening' | 'body' | 'closing' =
      i === 0 ? 'opening' : i === segments.length - 1 ? 'closing' : 'body';

    // Classify chunk type
    const { type, confidence } = classifyChunkType(segment.content, position);

    // Build metadata
    const metadata: ChunkMetadata = {};
    if (segment.headingLevel) {
      metadata.hasHeading = true;
      const headingMatch = segment.content.match(/^#{1,6}\s+(.+)$/);
      metadata.headingText = headingMatch ? headingMatch[1] : undefined;
    }
    if (segment.hasQuote) {
      const testimonial = detectTestimonial(segment.content);
      if (testimonial) {
        metadata.quote = testimonial.quote;
        metadata.attribution = testimonial.attribution || undefined;
      }
    }
    if (segment.hasList) {
      metadata.bulletPoints = extractBulletPoints(segment.content);
    }
    if (segment.hasMetric) {
      metadata.metrics = extractMetrics(segment.content);
    }

    // Assign media to this chunk
    const startMedia = i * mediaPerChunk;
    const associatedMedia = mediaItems.slice(startMedia, startMedia + mediaPerChunk);

    chunks.push({
      id: `chunk-${++chunkId}`,
      type,
      confidence,
      textContent: segment.content,
      wordCount: segment.wordCount,
      associatedMedia,
      suggestedBlocks: getSuggestedBlocks(type, segment, associatedMedia),
      position,
      metadata,
    });
  }

  return chunks;
}

/**
 * Classify the type of a content chunk
 */
function classifyChunkType(
  content: string,
  position: 'opening' | 'body' | 'closing'
): { type: ChunkType; confidence: number } {
  let bestType: ChunkType = 'generic';
  let bestScore = 0;

  for (const [type, patterns] of Object.entries(CHUNK_INDICATORS)) {
    if (type === 'generic') continue;

    let score = 0;
    for (const pattern of patterns) {
      if (pattern.test(content)) {
        score += 1;
      }
    }

    // Position bonuses
    if (type === 'intro' && position === 'opening') score += 0.5;
    if (type === 'cta' && position === 'closing') score += 0.5;
    if (type === 'outcome' && position === 'closing') score += 0.3;

    if (score > bestScore) {
      bestScore = score;
      bestType = type as ChunkType;
    }
  }

  // Calculate confidence (max 1.0)
  const confidence = Math.min(bestScore / 2, 1.0);

  // Default to position-based type if no strong match
  if (confidence < 0.3) {
    if (position === 'opening') return { type: 'intro', confidence: 0.4 };
    if (position === 'closing') return { type: 'cta', confidence: 0.3 };
    return { type: 'generic', confidence: 0.2 };
  }

  return { type: bestType, confidence };
}

/**
 * Extract bullet points from text
 */
function extractBulletPoints(content: string): string[] {
  const bullets: string[] = [];
  const lines = content.split('\n');

  for (const line of lines) {
    const match = line.match(/^[\-\*•]\s+(.+)$/) || line.match(/^\d+\.\s+(.+)$/);
    if (match) {
      bullets.push(match[1].trim());
    }
  }

  return bullets;
}

/**
 * Get preliminary block suggestions based on chunk type
 */
function getSuggestedBlocks(
  type: ChunkType,
  segment: TextSegment,
  media: MediaItem[]
): string[] {
  const suggestions: string[] = [];

  // Type-based suggestions
  switch (type) {
    case 'intro':
      suggestions.push('acf/hero', 'core/paragraph');
      break;
    case 'problem':
    case 'approach':
    case 'solution':
      if (media.length > 0) {
        suggestions.push('acf/split-media-content');
      }
      suggestions.push('acf/text', 'core/paragraph');
      break;
    case 'outcome':
    case 'metrics':
      suggestions.push('acf/text', 'core/list');
      break;
    case 'testimonial':
      suggestions.push('acf/testimonial', 'core/quote');
      break;
    case 'media_showcase':
      if (media.length > 1) {
        suggestions.push('acf/image-grid', 'acf/slideshow', 'core/gallery');
      } else {
        suggestions.push('acf/split-media-content', 'core/image');
      }
      break;
    case 'feature_list':
      suggestions.push('core/list', 'acf/text');
      break;
    case 'comparison':
      suggestions.push('acf/split-media-content', 'core/columns');
      break;
    case 'timeline':
      suggestions.push('acf/split-media-content', 'acf/text');
      break;
    case 'cta':
      suggestions.push('acf/cta', 'core/buttons');
      break;
    default:
      suggestions.push('core/paragraph', 'acf/text');
  }

  // Media-based adjustments
  if (media.length > 3) {
    // Prefer grid/gallery for multiple images
    if (!suggestions.includes('acf/image-grid')) {
      suggestions.unshift('acf/image-grid');
    }
  }

  // Tall image adjustment - prefer sticky split-media
  const hasTallImage = media.some(
    (m) => m.aspectRatio === 'tall' || m.aspectRatio === 'ultratall'
  );
  if (hasTallImage && !suggestions.includes('acf/split-media-content')) {
    suggestions.unshift('acf/split-media-content');
  }

  return suggestions;
}

export default {
  analyzeContent,
  categorizeAspectRatio,
};
