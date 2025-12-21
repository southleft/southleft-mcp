/**
 * Milestone 6: Taxonomy & Term Matching Hardening - Smoke Test
 *
 * Tests:
 * - Case-insensitive matching
 * - Slug-based matching
 * - Fuzzy/similarity matching
 * - Near-duplicate detection
 * - Ambiguous match handling
 * - Taxonomy-specific rules
 *
 * Run: npx tsx tests/smoke-test-taxonomy-m6.ts
 */

import type { WPTerm } from '../src/wordpress/types';
import {
  normalizeTermName,
  slugify,
  calculateSimilarity,
  findBestMatch,
  matchTerm,
  matchTerms,
  getTaxonomyRules,
  collectTermWarnings,
} from '../src/wordpress/term-matcher';

interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

const results: TestResult[] = [];

function test(name: string, fn: () => boolean | string): void {
  try {
    const result = fn();
    if (result === true) {
      results.push({ name, passed: true, message: 'OK' });
    } else {
      results.push({ name, passed: false, message: typeof result === 'string' ? result : 'Failed' });
    }
  } catch (err) {
    results.push({ name, passed: false, message: `Error: ${err}` });
  }
}

// Mock WPTerm data
const mockTerms: WPTerm[] = [
  { id: 1, count: 5, description: '', link: '', name: 'Web Development', slug: 'web-development', taxonomy: 'capability' },
  { id: 2, count: 3, description: '', link: '', name: 'UI/UX Design', slug: 'ui-ux-design', taxonomy: 'capability' },
  { id: 3, count: 2, description: '', link: '', name: 'DevOps', slug: 'devops', taxonomy: 'capability' },
  { id: 4, count: 1, description: '', link: '', name: 'Healthcare', slug: 'healthcare', taxonomy: 'industry' },
  { id: 5, count: 4, description: '', link: '', name: 'Technology', slug: 'technology', taxonomy: 'industry' },
  { id: 6, count: 0, description: '', link: '', name: 'E-commerce', slug: 'e-commerce', taxonomy: 'industry' },
];

// ============================================
// TEST: normalizeTermName
// ============================================
test('normalizeTermName lowercases and trims', () => {
  const result = normalizeTermName('  Web Development  ');
  if (result !== 'web development') {
    return `Expected "web development", got "${result}"`;
  }
  return true;
});

test('normalizeTermName normalizes internal whitespace', () => {
  const result = normalizeTermName('Web   Development');
  if (result !== 'web development') {
    return `Expected "web development", got "${result}"`;
  }
  return true;
});

// ============================================
// TEST: slugify
// ============================================
test('slugify creates valid slug', () => {
  const result = slugify('Web Development');
  if (result !== 'web-development') {
    return `Expected "web-development", got "${result}"`;
  }
  return true;
});

test('slugify removes special characters', () => {
  const result = slugify('UI/UX Design!');
  if (result !== 'uiux-design') {
    return `Expected "uiux-design", got "${result}"`;
  }
  return true;
});

test('slugify handles multiple hyphens', () => {
  const result = slugify('Web  --  Development');
  if (result !== 'web-development') {
    return `Expected "web-development", got "${result}"`;
  }
  return true;
});

// ============================================
// TEST: calculateSimilarity
// ============================================
test('calculateSimilarity returns 1 for identical strings', () => {
  const result = calculateSimilarity('Web Development', 'Web Development');
  if (result !== 1) {
    return `Expected 1, got ${result}`;
  }
  return true;
});

test('calculateSimilarity is case-insensitive', () => {
  const result = calculateSimilarity('Web Development', 'WEB DEVELOPMENT');
  if (result !== 1) {
    return `Expected 1, got ${result}`;
  }
  return true;
});

test('calculateSimilarity detects similar strings', () => {
  // Test with strings that are actually similar
  const result = calculateSimilarity('Web Development', 'Web Developement'); // typo
  // Should be very similar (one character difference)
  if (result < 0.9) {
    return `Expected similarity > 0.9 for typo, got ${result}`;
  }
  return true;
});

test('calculateSimilarity returns 0 for empty strings', () => {
  const result = calculateSimilarity('', 'test');
  if (result !== 0) {
    return `Expected 0, got ${result}`;
  }
  return true;
});

// ============================================
// TEST: findBestMatch
// ============================================
test('findBestMatch finds exact match', () => {
  const result = findBestMatch('Web Development', mockTerms);
  if (!result.matchedTerm) {
    return 'Expected to find a match';
  }
  if (result.matchedTerm.id !== 1) {
    return `Expected term id 1, got ${result.matchedTerm.id}`;
  }
  if (result.matchType !== 'exact') {
    return `Expected match type "exact", got "${result.matchType}"`;
  }
  if (result.confidence !== 'high') {
    return `Expected confidence "high", got "${result.confidence}"`;
  }
  return true;
});

test('findBestMatch finds case-insensitive match', () => {
  const result = findBestMatch('WEB DEVELOPMENT', mockTerms);
  if (!result.matchedTerm) {
    return 'Expected to find a match';
  }
  if (result.matchedTerm.id !== 1) {
    return `Expected term id 1, got ${result.matchedTerm.id}`;
  }
  if (result.matchType !== 'exact') {
    return `Expected match type "exact", got "${result.matchType}"`;
  }
  return true;
});

test('findBestMatch finds slug match', () => {
  const result = findBestMatch('web-development', mockTerms);
  if (!result.matchedTerm) {
    return 'Expected to find a match';
  }
  if (result.matchedTerm.id !== 1) {
    return `Expected term id 1, got ${result.matchedTerm.id}`;
  }
  if (result.matchType !== 'slug') {
    return `Expected match type "slug", got "${result.matchType}"`;
  }
  return true;
});

test('findBestMatch returns none for no match', () => {
  const result = findBestMatch('Completely Unrelated Term', mockTerms);
  if (result.matchedTerm !== null) {
    return 'Expected no match';
  }
  if (result.matchType !== 'none') {
    return `Expected match type "none", got "${result.matchType}"`;
  }
  return true;
});

test('findBestMatch detects fuzzy match', () => {
  const result = findBestMatch('Web Developement', mockTerms); // typo
  if (!result.matchedTerm) {
    return 'Expected to find a fuzzy match';
  }
  if (result.matchedTerm.id !== 1) {
    return `Expected term id 1, got ${result.matchedTerm.id}`;
  }
  // Could be fuzzy or exact depending on similarity threshold
  if (result.matchType !== 'fuzzy' && result.matchType !== 'exact') {
    return `Expected match type "fuzzy" or "exact", got "${result.matchType}"`;
  }
  return true;
});

// ============================================
// TEST: matchTerm
// ============================================
test('matchTerm returns existing term with high confidence', () => {
  const result = matchTerm('Web Development', mockTerms, 'capability');
  if (result.is_new) {
    return 'Expected existing term, got new';
  }
  if (result.term_id !== 1) {
    return `Expected term_id 1, got ${result.term_id}`;
  }
  if (result.confidence !== 'high') {
    return `Expected confidence "high", got "${result.confidence}"`;
  }
  return true;
});

test('matchTerm returns new term when no match', () => {
  const result = matchTerm('Blockchain', mockTerms, 'capability');
  if (!result.is_new) {
    return 'Expected new term, got existing';
  }
  if (result.term_slug !== 'blockchain') {
    return `Expected slug "blockchain", got "${result.term_slug}"`;
  }
  return true;
});

test('matchTerm warns on new term for strict taxonomy', () => {
  const result = matchTerm('New Capability', mockTerms, 'capability');
  if (!result.is_new) {
    return 'Expected new term';
  }
  const newTermWarning = result.warnings.find(w => w.code === 'NEW_TERM_CREATION');
  if (!newTermWarning) {
    return 'Expected NEW_TERM_CREATION warning for capability taxonomy';
  }
  return true;
});

test('matchTerm does not warn on new term for permissive taxonomy', () => {
  const result = matchTerm('New Tag', mockTerms, 'post_tag');
  if (!result.is_new) {
    return 'Expected new term';
  }
  const newTermWarning = result.warnings.find(w => w.code === 'NEW_TERM_CREATION');
  if (newTermWarning) {
    return 'Did not expect NEW_TERM_CREATION warning for post_tag taxonomy';
  }
  return true;
});

test('matchTerm detects near-duplicates', () => {
  // Use a term with high similarity but not exact match
  const result = matchTerm('Web Developement', mockTerms, 'capability'); // typo
  // Should match "Web Development" via fuzzy match, not create new
  if (result.is_new) {
    // If it's new, it should warn about near-duplicates
    const nearDuplicateWarning = result.warnings.find(w => w.code === 'NEAR_DUPLICATE_TERM');
    if (!nearDuplicateWarning) {
      return 'Expected NEAR_DUPLICATE_TERM warning for similar term';
    }
    if (!nearDuplicateWarning.message.includes('Web Development')) {
      return 'Expected warning to mention "Web Development"';
    }
  } else {
    // If it matched, should be the right term
    if (result.term_id !== 1) {
      return `Expected to match term id 1 (Web Development), got ${result.term_id}`;
    }
  }
  return true;
});

// ============================================
// TEST: matchTerms
// ============================================
test('matchTerms processes multiple terms', () => {
  const results = matchTerms(['Web Development', 'Healthcare', 'New Term'], mockTerms, 'capability');
  if (results.length !== 3) {
    return `Expected 3 results, got ${results.length}`;
  }
  if (results[0].is_new) {
    return 'Expected first term to be existing';
  }
  if (results[1].is_new) {
    return 'Expected second term to be existing';
  }
  if (!results[2].is_new) {
    return 'Expected third term to be new';
  }
  return true;
});

// ============================================
// TEST: getTaxonomyRules
// ============================================
test('getTaxonomyRules returns strict rules for capability', () => {
  const rules = getTaxonomyRules('capability');
  if (!rules.warnOnNew) {
    return 'Expected warnOnNew=true for capability';
  }
  if (rules.autoAcceptFuzzy) {
    return 'Expected autoAcceptFuzzy=false for capability';
  }
  return true;
});

test('getTaxonomyRules returns permissive rules for post_tag', () => {
  const rules = getTaxonomyRules('post_tag');
  if (rules.warnOnNew) {
    return 'Expected warnOnNew=false for post_tag';
  }
  if (!rules.autoAcceptFuzzy) {
    return 'Expected autoAcceptFuzzy=true for post_tag';
  }
  return true;
});

test('getTaxonomyRules returns defaults for unknown taxonomy', () => {
  const rules = getTaxonomyRules('unknown_taxonomy');
  if (!rules.allowNewTerms) {
    return 'Expected allowNewTerms=true for unknown taxonomy';
  }
  return true;
});

// ============================================
// TEST: collectTermWarnings
// ============================================
test('collectTermWarnings aggregates warnings from multiple taxonomies', () => {
  const term1 = matchTerm('New Capability', mockTerms, 'capability');
  const term2 = matchTerm('Web Dev', mockTerms, 'capability');

  const allWarnings = collectTermWarnings({
    capability: [term1, term2],
  });

  if (allWarnings.length === 0) {
    return 'Expected at least one warning';
  }
  return true;
});

// ============================================
// Print Results
// ============================================
console.log('\n=== Milestone 6: Taxonomy & Term Matching - Smoke Test ===\n');

let passed = 0;
let failed = 0;

for (const result of results) {
  const status = result.passed ? '✅' : '❌';
  console.log(`${status} ${result.name}`);
  if (!result.passed) {
    console.log(`   ${result.message}`);
    failed++;
  } else {
    passed++;
  }
}

console.log(`\n=== Results: ${passed}/${results.length} passed ===\n`);

if (failed > 0) {
  process.exit(1);
}
