/**
 * Term Matching Utilities for Taxonomy Hardening (Milestone 6)
 *
 * Provides:
 * - Case-insensitive matching
 * - Slug-based matching
 * - Fuzzy/similarity matching (Levenshtein distance)
 * - Near-duplicate detection
 * - Ambiguous match handling
 */

import type { WPTerm, TaxonomySuggestion, ValidationIssue } from './types';

/**
 * Similarity threshold for near-duplicate detection.
 * Terms with similarity >= this value are flagged as potential duplicates.
 */
const SIMILARITY_THRESHOLD = 0.7;

/**
 * High confidence threshold for automatic matching.
 */
const HIGH_CONFIDENCE_THRESHOLD = 0.9;

/**
 * Normalize a term name for comparison.
 * Lowercases, trims whitespace, and normalizes internal whitespace.
 */
export function normalizeTermName(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Create a slug from a term name.
 * Lowercases, replaces spaces with hyphens, removes special characters.
 */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Calculate Levenshtein distance between two strings.
 */
function levenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];

  // Initialize first row and column
  for (let i = 0; i <= a.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= b.length; j++) {
    matrix[0][j] = j;
  }

  // Fill in the rest of the matrix
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,      // deletion
        matrix[i][j - 1] + 1,      // insertion
        matrix[i - 1][j - 1] + cost // substitution
      );
    }
  }

  return matrix[a.length][b.length];
}

/**
 * Calculate similarity score between two strings (0-1).
 * 1 = identical, 0 = completely different.
 */
export function calculateSimilarity(a: string, b: string): number {
  const normA = normalizeTermName(a);
  const normB = normalizeTermName(b);

  if (normA === normB) return 1;
  if (normA.length === 0 || normB.length === 0) return 0;

  const distance = levenshteinDistance(normA, normB);
  const maxLength = Math.max(normA.length, normB.length);

  return 1 - distance / maxLength;
}

/**
 * Result of finding the best match for a term.
 */
export interface TermMatchResult {
  /** The matched existing term, if found */
  matchedTerm: WPTerm | null;
  /** Confidence level of the match */
  confidence: 'high' | 'medium' | 'low';
  /** Match type: exact name, slug match, or fuzzy match */
  matchType: 'exact' | 'slug' | 'fuzzy' | 'none';
  /** Similarity score (0-1) if matched */
  similarity: number;
  /** Alternative terms that are similar (potential ambiguous matches) */
  alternatives: Array<{ term: WPTerm; similarity: number }>;
}

/**
 * Find the best matching term from a list of existing terms.
 */
export function findBestMatch(input: string, existingTerms: WPTerm[]): TermMatchResult {
  const normalizedInput = normalizeTermName(input);
  const inputSlug = slugify(input);

  let bestMatch: WPTerm | null = null;
  let bestSimilarity = 0;
  let matchType: TermMatchResult['matchType'] = 'none';
  const alternatives: Array<{ term: WPTerm; similarity: number }> = [];

  for (const term of existingTerms) {
    const normalizedName = normalizeTermName(term.name);

    // Exact name match (case-insensitive)
    if (normalizedName === normalizedInput) {
      return {
        matchedTerm: term,
        confidence: 'high',
        matchType: 'exact',
        similarity: 1,
        alternatives: [],
      };
    }

    // Slug match
    if (term.slug === inputSlug) {
      // Slug match is high confidence but not as definitive as name match
      if (!bestMatch || matchType !== 'slug') {
        bestMatch = term;
        bestSimilarity = 0.95; // Treat slug match as very high similarity
        matchType = 'slug';
      }
    }

    // Similarity check for fuzzy matching
    const similarity = calculateSimilarity(input, term.name);
    if (similarity >= SIMILARITY_THRESHOLD) {
      if (similarity > bestSimilarity && matchType !== 'slug') {
        if (bestMatch) {
          // Previous best becomes an alternative
          alternatives.push({ term: bestMatch, similarity: bestSimilarity });
        }
        bestMatch = term;
        bestSimilarity = similarity;
        if (matchType !== 'slug') {
          matchType = 'fuzzy';
        }
      } else if (bestMatch !== term) {
        // This is an alternative match
        alternatives.push({ term, similarity });
      }
    }
  }

  // Determine confidence based on match quality
  let confidence: TermMatchResult['confidence'] = 'low';
  if (bestMatch) {
    if (matchType === 'slug' || bestSimilarity >= HIGH_CONFIDENCE_THRESHOLD) {
      confidence = 'high';
    } else if (bestSimilarity >= SIMILARITY_THRESHOLD) {
      confidence = 'medium';
    }
  }

  // Sort alternatives by similarity (highest first)
  alternatives.sort((a, b) => b.similarity - a.similarity);

  return {
    matchedTerm: bestMatch,
    confidence,
    matchType,
    similarity: bestSimilarity,
    alternatives: alternatives.slice(0, 3), // Keep top 3 alternatives
  };
}

/**
 * Configuration for taxonomy-specific matching rules.
 */
export interface TaxonomyMatchConfig {
  /** Whether to allow creating new terms */
  allowNewTerms: boolean;
  /** Whether to warn when creating new terms */
  warnOnNew: boolean;
  /** Similarity threshold for near-duplicate warning */
  nearDuplicateThreshold: number;
  /** Whether to auto-accept fuzzy matches above threshold */
  autoAcceptFuzzy: boolean;
}

/**
 * Default taxonomy-specific rules.
 */
export const TAXONOMY_RULES: Record<string, TaxonomyMatchConfig> = {
  // Capabilities are curated - strict matching, warn on new
  capability: {
    allowNewTerms: true,
    warnOnNew: true,
    nearDuplicateThreshold: 0.75,
    autoAcceptFuzzy: false,
  },
  // Industries are curated - strict matching, warn on new
  industry: {
    allowNewTerms: true,
    warnOnNew: true,
    nearDuplicateThreshold: 0.75,
    autoAcceptFuzzy: false,
  },
  // Tags are more permissive
  post_tag: {
    allowNewTerms: true,
    warnOnNew: false,
    nearDuplicateThreshold: 0.8,
    autoAcceptFuzzy: true,
  },
  // Categories are curated
  category: {
    allowNewTerms: true,
    warnOnNew: true,
    nearDuplicateThreshold: 0.75,
    autoAcceptFuzzy: false,
  },
};

/**
 * Get taxonomy rules, with fallback to permissive defaults.
 */
export function getTaxonomyRules(taxonomy: string): TaxonomyMatchConfig {
  return TAXONOMY_RULES[taxonomy] || {
    allowNewTerms: true,
    warnOnNew: false,
    nearDuplicateThreshold: 0.7,
    autoAcceptFuzzy: true,
  };
}

/**
 * Result of matching a term against a taxonomy.
 */
export interface EnhancedTermSuggestion extends TaxonomySuggestion {
  /** Warnings related to this term */
  warnings: ValidationIssue[];
  /** Whether this term has ambiguous matches */
  hasAmbiguousMatch: boolean;
  /** Alternative terms that could match */
  alternativeTerms: string[];
}

/**
 * Match a single term name against existing terms with enhanced logic.
 */
export function matchTerm(
  termName: string,
  existingTerms: WPTerm[],
  taxonomy: string
): EnhancedTermSuggestion {
  const rules = getTaxonomyRules(taxonomy);
  const matchResult = findBestMatch(termName, existingTerms);
  const warnings: ValidationIssue[] = [];
  const alternativeTerms: string[] = [];

  // Check for ambiguous matches
  const hasAmbiguousMatch = matchResult.alternatives.length > 0 &&
    matchResult.matchType === 'fuzzy' &&
    matchResult.alternatives[0].similarity >= rules.nearDuplicateThreshold;

  if (hasAmbiguousMatch) {
    alternativeTerms.push(...matchResult.alternatives.map(a => a.term.name));
    warnings.push({
      code: 'AMBIGUOUS_TERM_MATCH',
      message: `"${termName}" has multiple potential matches in ${taxonomy}`,
      field: `taxonomy.${taxonomy}`,
      suggestion: `Consider using exact term: "${matchResult.matchedTerm?.name}" or one of: ${alternativeTerms.join(', ')}`,
    });
  }

  // Matched an existing term
  if (matchResult.matchedTerm && matchResult.matchType !== 'none') {
    // Warn if fuzzy match and not auto-accept
    if (matchResult.matchType === 'fuzzy' && !rules.autoAcceptFuzzy) {
      warnings.push({
        code: 'FUZZY_TERM_MATCH',
        message: `"${termName}" fuzzy-matched to "${matchResult.matchedTerm.name}" (${Math.round(matchResult.similarity * 100)}% similar)`,
        field: `taxonomy.${taxonomy}`,
        suggestion: `Confirm this is the intended term or use the exact name`,
      });
    }

    return {
      term_id: matchResult.matchedTerm.id,
      term_name: matchResult.matchedTerm.name,
      term_slug: matchResult.matchedTerm.slug,
      is_new: false,
      confidence: matchResult.confidence,
      warnings,
      hasAmbiguousMatch,
      alternativeTerms,
    };
  }

  // No match - this is a new term
  if (rules.warnOnNew) {
    warnings.push({
      code: 'NEW_TERM_CREATION',
      message: `"${termName}" will create a new term in ${taxonomy}`,
      field: `taxonomy.${taxonomy}`,
      suggestion: `Verify this term doesn't already exist under a different name`,
    });
  }

  // Check for near-duplicates even when creating new
  const nearDuplicates = existingTerms.filter(t => {
    const similarity = calculateSimilarity(termName, t.name);
    return similarity >= rules.nearDuplicateThreshold && similarity < 1;
  });

  if (nearDuplicates.length > 0) {
    warnings.push({
      code: 'NEAR_DUPLICATE_TERM',
      message: `"${termName}" is similar to existing terms: ${nearDuplicates.map(t => t.name).join(', ')}`,
      field: `taxonomy.${taxonomy}`,
      suggestion: `Consider using an existing term instead of creating a new one`,
    });
    alternativeTerms.push(...nearDuplicates.map(t => t.name));
  }

  return {
    term_name: termName,
    term_slug: slugify(termName),
    is_new: true,
    confidence: nearDuplicates.length > 0 ? 'low' : 'medium',
    warnings,
    hasAmbiguousMatch: false,
    alternativeTerms,
  };
}

/**
 * Match multiple terms against a taxonomy.
 */
export function matchTerms(
  termNames: string[],
  existingTerms: WPTerm[],
  taxonomy: string
): EnhancedTermSuggestion[] {
  return termNames.map(name => matchTerm(name, existingTerms, taxonomy));
}

/**
 * Collect all warnings from term suggestions.
 */
export function collectTermWarnings(
  suggestions: Record<string, EnhancedTermSuggestion[] | undefined>
): ValidationIssue[] {
  const warnings: ValidationIssue[] = [];

  for (const [_taxonomy, terms] of Object.entries(suggestions)) {
    if (terms) {
      for (const term of terms) {
        warnings.push(...term.warnings);
      }
    }
  }

  return warnings;
}
