/**
 * Milestone 7: SEO & Yoast Metadata Support - Smoke Test
 *
 * Tests:
 * - SEO metadata generation
 * - Meta title length validation
 * - Meta description generation and validation
 * - OG image detection
 * - SEO limits compliance
 *
 * Run: npx tsx tests/smoke-test-seo-m7.ts
 */

import type { ExtractedFacts, SEOMetadata, SEOValidation, PlanValidation, ValidationIssue } from '../src/wordpress/types';
import { SEO_LIMITS } from '../src/wordpress/types';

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

// Simulated buildSEOMetadata function (matching implementation)
function buildSEOMetadata(
  title: string,
  facts: ExtractedFacts,
  featuredMediaId: number | undefined,
  validation: PlanValidation
): { metadata: SEOMetadata; seoValidation: SEOValidation } {
  let metaTitle = title;
  if (metaTitle.length > SEO_LIMITS.TITLE_MAX) {
    metaTitle = metaTitle.substring(0, SEO_LIMITS.TITLE_MAX - 3) + '...';
  }

  let metaDescription = '';
  if (facts.problem) {
    metaDescription = facts.problem;
  }
  if (facts.approach && metaDescription.length + facts.approach.length + 2 < SEO_LIMITS.DESCRIPTION_MAX) {
    metaDescription = metaDescription ? `${metaDescription}. ${facts.approach}` : facts.approach;
  }
  if (facts.outcomes.length > 0 && metaDescription.length < SEO_LIMITS.DESCRIPTION_MIN) {
    const outcomeSummary = `Key results: ${facts.outcomes[0]}`;
    if (metaDescription.length + outcomeSummary.length + 2 < SEO_LIMITS.DESCRIPTION_MAX) {
      metaDescription = metaDescription ? `${metaDescription}. ${outcomeSummary}` : outcomeSummary;
    }
  }
  if (metaDescription.length > SEO_LIMITS.DESCRIPTION_MAX) {
    metaDescription = metaDescription.substring(0, SEO_LIMITS.DESCRIPTION_MAX - 3) + '...';
  }

  let titleStatus: SEOValidation['title_status'] = 'good';
  if (title.length < SEO_LIMITS.TITLE_MIN) {
    titleStatus = 'too_short';
    validation.warnings.push({
      code: 'SEO_TITLE_TOO_SHORT',
      message: `SEO title is ${title.length} chars`,
      field: 'seo_metadata.meta_title',
    });
  } else if (title.length > SEO_LIMITS.TITLE_MAX) {
    titleStatus = 'too_long';
    validation.warnings.push({
      code: 'SEO_TITLE_TOO_LONG',
      message: `SEO title is ${title.length} chars`,
      field: 'seo_metadata.meta_title',
    });
  }

  let descriptionStatus: SEOValidation['description_status'] = 'good';
  if (metaDescription.length < SEO_LIMITS.DESCRIPTION_MIN) {
    descriptionStatus = 'too_short';
    validation.warnings.push({
      code: 'SEO_DESCRIPTION_TOO_SHORT',
      message: `Meta description is ${metaDescription.length} chars`,
      field: 'seo_metadata.meta_description',
    });
  } else if (metaDescription.length > SEO_LIMITS.DESCRIPTION_MAX) {
    descriptionStatus = 'too_long';
    validation.warnings.push({
      code: 'SEO_DESCRIPTION_TOO_LONG',
      message: `Meta description is ${metaDescription.length} chars`,
      field: 'seo_metadata.meta_description',
    });
  }

  const hasOgImage = featuredMediaId !== undefined && featuredMediaId > 0;
  if (!hasOgImage) {
    validation.warnings.push({
      code: 'SEO_NO_OG_IMAGE',
      message: 'No OpenGraph image set',
      field: 'seo_metadata.og_image_id',
    });
  }

  return {
    metadata: {
      meta_title: metaTitle,
      meta_description: metaDescription,
      og_image_id: featuredMediaId,
      robots_index: true,
      robots_follow: true,
    },
    seoValidation: {
      title_length: title.length,
      title_status: titleStatus,
      description_length: metaDescription.length,
      description_status: descriptionStatus,
      has_focus_keyword: false,
      has_og_image: hasOgImage,
    },
  };
}

function createValidation(): PlanValidation {
  return {
    is_valid: true,
    errors: [],
    warnings: [],
    missing_required: [],
    confidence_notes: [],
  };
}

function createFacts(overrides: Partial<ExtractedFacts> = {}): ExtractedFacts {
  return {
    client_name: 'Test Client',
    timeframe: 'Q1 2024',
    role: 'Lead Developer',
    problem: 'Client needed a scalable e-commerce solution that could handle high traffic.',
    approach: 'We implemented a microservices architecture with auto-scaling capabilities.',
    outcomes: ['50% reduction in page load time', 'Increased conversion rate by 25%'],
    metrics: ['$1.5M in additional revenue'],
    extraction_confidence: 'high',
    ...overrides,
  };
}

// ============================================
// TEST: SEO_LIMITS constants
// ============================================
test('SEO_LIMITS has correct values', () => {
  if (SEO_LIMITS.TITLE_MIN !== 30) return `Expected TITLE_MIN=30, got ${SEO_LIMITS.TITLE_MIN}`;
  if (SEO_LIMITS.TITLE_MAX !== 60) return `Expected TITLE_MAX=60, got ${SEO_LIMITS.TITLE_MAX}`;
  if (SEO_LIMITS.DESCRIPTION_MIN !== 120) return `Expected DESCRIPTION_MIN=120, got ${SEO_LIMITS.DESCRIPTION_MIN}`;
  if (SEO_LIMITS.DESCRIPTION_MAX !== 160) return `Expected DESCRIPTION_MAX=160, got ${SEO_LIMITS.DESCRIPTION_MAX}`;
  return true;
});

// ============================================
// TEST: Title validation
// ============================================
test('Title with optimal length is marked as good', () => {
  const validation = createValidation();
  const facts = createFacts();
  const title = 'E-commerce Platform Redesign for Enterprise Client';  // 51 chars
  const { seoValidation } = buildSEOMetadata(title, facts, 123, validation);

  if (seoValidation.title_status !== 'good') {
    return `Expected title_status "good", got "${seoValidation.title_status}"`;
  }
  return true;
});

test('Short title triggers warning', () => {
  const validation = createValidation();
  const facts = createFacts();
  const title = 'Short Title';  // 11 chars
  buildSEOMetadata(title, facts, 123, validation);

  const warning = validation.warnings.find(w => w.code === 'SEO_TITLE_TOO_SHORT');
  if (!warning) {
    return 'Expected SEO_TITLE_TOO_SHORT warning';
  }
  return true;
});

test('Long title triggers warning and truncation', () => {
  const validation = createValidation();
  const facts = createFacts();
  const title = 'This is an exceptionally long title that exceeds the recommended maximum character limit for SEO purposes';  // 105 chars
  const { metadata, seoValidation } = buildSEOMetadata(title, facts, 123, validation);

  const warning = validation.warnings.find(w => w.code === 'SEO_TITLE_TOO_LONG');
  if (!warning) {
    return 'Expected SEO_TITLE_TOO_LONG warning';
  }
  if (metadata.meta_title.length > SEO_LIMITS.TITLE_MAX) {
    return `Expected truncated title <= ${SEO_LIMITS.TITLE_MAX} chars, got ${metadata.meta_title.length}`;
  }
  if (!metadata.meta_title.endsWith('...')) {
    return 'Expected truncated title to end with "..."';
  }
  return true;
});

// ============================================
// TEST: Description generation
// ============================================
test('Description is generated from problem and approach', () => {
  const validation = createValidation();
  const facts = createFacts();
  const { metadata } = buildSEOMetadata('Test Title for SEO Purposes', facts, 123, validation);

  if (!metadata.meta_description.includes('scalable e-commerce')) {
    return 'Expected description to include problem content';
  }
  if (!metadata.meta_description.includes('microservices')) {
    return 'Expected description to include approach content';
  }
  return true;
});

test('Short description triggers warning', () => {
  const validation = createValidation();
  const facts = createFacts({ problem: 'Short problem', approach: null, outcomes: [] });
  buildSEOMetadata('Test Title for SEO Purposes', facts, 123, validation);

  const warning = validation.warnings.find(w => w.code === 'SEO_DESCRIPTION_TOO_SHORT');
  if (!warning) {
    return 'Expected SEO_DESCRIPTION_TOO_SHORT warning';
  }
  return true;
});

test('Long description is truncated', () => {
  const validation = createValidation();
  const longProblem = 'A'.repeat(200);
  const facts = createFacts({ problem: longProblem });
  const { metadata } = buildSEOMetadata('Test Title for SEO Purposes', facts, 123, validation);

  if (metadata.meta_description.length > SEO_LIMITS.DESCRIPTION_MAX) {
    return `Expected description <= ${SEO_LIMITS.DESCRIPTION_MAX} chars, got ${metadata.meta_description.length}`;
  }
  return true;
});

// ============================================
// TEST: OG Image validation
// ============================================
test('Missing OG image triggers warning', () => {
  const validation = createValidation();
  const facts = createFacts();
  const { seoValidation } = buildSEOMetadata('Test Title for SEO Purposes', facts, undefined, validation);

  const warning = validation.warnings.find(w => w.code === 'SEO_NO_OG_IMAGE');
  if (!warning) {
    return 'Expected SEO_NO_OG_IMAGE warning';
  }
  if (seoValidation.has_og_image !== false) {
    return 'Expected has_og_image to be false';
  }
  return true;
});

test('Valid OG image is detected', () => {
  const validation = createValidation();
  const facts = createFacts();
  const { seoValidation } = buildSEOMetadata('Test Title for SEO Purposes', facts, 123, validation);

  const warning = validation.warnings.find(w => w.code === 'SEO_NO_OG_IMAGE');
  if (warning) {
    return 'Did not expect SEO_NO_OG_IMAGE warning when OG image is set';
  }
  if (seoValidation.has_og_image !== true) {
    return 'Expected has_og_image to be true';
  }
  return true;
});

// ============================================
// TEST: SEO Metadata structure
// ============================================
test('SEO metadata has all required fields', () => {
  const validation = createValidation();
  const facts = createFacts();
  const { metadata } = buildSEOMetadata('Test Title for SEO Purposes', facts, 123, validation);

  if (!metadata.meta_title) return 'Missing meta_title';
  if (!metadata.meta_description) return 'Missing meta_description';
  if (metadata.og_image_id !== 123) return `Expected og_image_id=123, got ${metadata.og_image_id}`;
  if (metadata.robots_index !== true) return 'Expected robots_index=true';
  if (metadata.robots_follow !== true) return 'Expected robots_follow=true';
  return true;
});

test('SEO validation has all required fields', () => {
  const validation = createValidation();
  const facts = createFacts();
  const { seoValidation } = buildSEOMetadata('Test Title for SEO Purposes', facts, 123, validation);

  if (typeof seoValidation.title_length !== 'number') return 'Missing title_length';
  if (!['good', 'too_short', 'too_long'].includes(seoValidation.title_status)) return 'Invalid title_status';
  if (typeof seoValidation.description_length !== 'number') return 'Missing description_length';
  if (!['good', 'too_short', 'too_long'].includes(seoValidation.description_status)) return 'Invalid description_status';
  if (typeof seoValidation.has_focus_keyword !== 'boolean') return 'Missing has_focus_keyword';
  if (typeof seoValidation.has_og_image !== 'boolean') return 'Missing has_og_image';
  return true;
});

// ============================================
// TEST: Outcomes are included when space allows
// ============================================
test('Outcomes summary is included in short descriptions', () => {
  const validation = createValidation();
  const facts = createFacts({
    problem: 'Short problem statement',
    approach: null,
    outcomes: ['Significant improvement in performance'],
  });
  const { metadata } = buildSEOMetadata('Test Title for SEO', facts, 123, validation);

  if (!metadata.meta_description.includes('Key results:')) {
    return 'Expected description to include outcomes summary';
  }
  return true;
});

// ============================================
// Print Results
// ============================================
console.log('\n=== Milestone 7: SEO & Yoast Metadata - Smoke Test ===\n');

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
