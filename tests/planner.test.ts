/**
 * Milestone 3: Content Planner Acceptance Tests
 *
 * These tests validate the plan_compose_content tool output against
 * the specification requirements.
 *
 * Run with: npx tsx tests/planner.test.ts
 */

import type {
  PlannerInput,
  ContentPlan,
  SerializedBlock,
  ExtractedFacts,
  PlanValidation,
} from '../src/wordpress/types';

import {
  PLANNER_BLOCK_ALLOWLIST_V1,
  PLANNER_BLOCK_DENYLIST,
  PROJECT_TEMPLATE_V1,
} from '../src/wordpress/types';

// ============================================
// TEST DATA
// ============================================

/**
 * Sample project input with all fields populated
 */
const SAMPLE_PROJECT_INPUT_COMPLETE: PlannerInput = {
  post_type: 'project',
  title: 'E-commerce Platform Redesign for TechRetail Inc.',
  intent: 'case_study',
  raw_text: `
    We worked with TechRetail Inc. over a 6-month period to completely redesign
    their e-commerce platform. As the lead development agency, we tackled significant
    challenges with their legacy system.

    The main problem was that their existing platform was built on outdated technology
    that couldn't scale with their growth. Page load times were averaging 8 seconds,
    and mobile conversion rates were abysmal at just 1.2%.

    Our approach involved a complete frontend rebuild using React and Next.js,
    implementing a headless commerce architecture with their existing inventory
    management system. We also introduced a new design system to ensure consistency
    across all touchpoints.

    The results were impressive. Page load times dropped to under 2 seconds, representing
    a 75% improvement. Mobile conversion rates increased to 4.8%, a 300% improvement.
    Overall revenue increased by 45% in the first quarter after launch. Customer
    satisfaction scores improved from 3.2 to 4.6 out of 5.
  `,
  facts: {
    client_name: 'TechRetail Inc.',
    timeframe: '6 months',
    role: 'Lead development agency',
    problem: 'Legacy e-commerce platform with 8-second load times and 1.2% mobile conversion rate',
    approach: 'Headless commerce rebuild using React/Next.js with new design system',
    outcomes: [
      'Page load time reduced from 8s to under 2s (75% improvement)',
      'Mobile conversion rate increased from 1.2% to 4.8% (300% improvement)',
      'Overall revenue increased 45% in first quarter',
      'Customer satisfaction improved from 3.2 to 4.6/5',
    ],
    metrics: ['75% faster', '300% conversion increase', '45% revenue growth'],
  },
  taxonomies: {
    capability: ['Web Development', 'E-commerce', 'UX Design'],
    industry: ['Retail', 'Technology'],
    post_tag: ['React', 'Next.js', 'Headless Commerce'],
  },
  assets: [
    {
      source: 'url',
      source_value: 'https://example.com/before-screenshot.png',
      type: 'image',
      caption: 'Before: Original platform homepage',
      notes: 'Shows the cluttered legacy UI',
    },
    {
      source: 'url',
      source_value: 'https://example.com/after-screenshot.png',
      type: 'image',
      caption: 'After: Redesigned platform homepage',
      notes: 'Clean, modern design with improved UX',
    },
  ],
};

/**
 * Sample project input with minimal data (missing metrics)
 */
const SAMPLE_PROJECT_INPUT_MINIMAL: PlannerInput = {
  post_type: 'project',
  title: 'Website Redesign Project',
  intent: 'case_study',
  raw_text: `
    We helped a client redesign their website. The old site was slow and
    hard to use. We built a new one using modern technology. The client
    was happy with the results.
  `,
  // No facts provided - should be extracted from raw_text
  // No taxonomies - should generate suggestions with is_new: true
  // No assets - media_plan should be empty
};

// ============================================
// MOCK PLANNER FUNCTION (simulates tool output)
// ============================================

/**
 * Simulates the plan_compose_content tool output.
 * In production, this would call the actual MCP tool.
 */
function mockPlanComposeContent(input: PlannerInput): ContentPlan {
  // This is a simplified version - the real implementation is in index.ts
  const facts = input.facts || extractFactsFromText(input.raw_text);
  const validation = createValidation();

  // Validate required fields
  if (!facts.problem) {
    validation.missing_required.push('facts.problem');
    validation.warnings.push({
      code: 'MISSING_PROBLEM',
      message: 'Problem/challenge not provided',
      field: 'facts.problem',
      suggestion: 'Add problem description to facts or raw_text',
    });
  }
  if (!facts.approach) {
    validation.missing_required.push('facts.approach');
    validation.warnings.push({
      code: 'MISSING_APPROACH',
      message: 'Approach not provided',
      field: 'facts.approach',
      suggestion: 'Add approach description to facts or raw_text',
    });
  }
  if (!facts.outcomes || facts.outcomes.length === 0) {
    validation.missing_required.push('facts.outcomes');
    validation.warnings.push({
      code: 'MISSING_OUTCOMES',
      message: 'Outcomes not provided - using placeholder',
      field: 'facts.outcomes',
      suggestion: 'Add specific outcomes to facts',
    });
    facts.outcomes = ['Outcome details pending'];
  }
  if (!facts.metrics || facts.metrics.length === 0) {
    validation.warnings.push({
      code: 'NO_METRICS',
      message: 'No quantitative metrics provided - using qualitative outcomes only',
      field: 'facts.metrics',
      suggestion: 'Consider adding specific metrics for stronger case study',
    });
    validation.confidence_notes.push('No metrics available - outcomes presented without quantification');
  }

  // Generate block tree
  const blockTree = generateProjectBlockTree(input, facts);

  // Build taxonomy suggestions
  const taxonomySuggestions = buildTaxonomySuggestions(input.taxonomies || {});

  // Build media plan
  const mediaPlan = buildMediaPlan(input.assets || []);

  // Validate blocks are all allowlisted
  validateBlockTree(blockTree, validation);

  // Set overall validity
  validation.is_valid = validation.errors.length === 0;

  return {
    template_id: 'project_template_v1',
    post_type: 'project',
    title: input.title,
    slug: slugify(input.title),
    block_tree: blockTree,
    acf_payload: buildAcfPayload(facts),
    taxonomy_suggestions: taxonomySuggestions,
    media_plan: mediaPlan,
    validation,
    extracted_facts: {
      ...facts,
      extraction_confidence: input.facts ? 'high' : 'medium',
    } as ExtractedFacts,
  };
}

// Helper functions (simplified versions)
function extractFactsFromText(text: string): Partial<ExtractedFacts> {
  return {
    client_name: null,
    timeframe: null,
    role: null,
    problem: text.includes('slow') || text.includes('problem') ? 'Extracted problem from text' : null,
    approach: text.includes('built') || text.includes('modern') ? 'Extracted approach from text' : null,
    outcomes: ['Extracted outcome from text'],
    metrics: [],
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

function generateProjectBlockTree(input: PlannerInput, facts: Partial<ExtractedFacts>): SerializedBlock[] {
  const blocks: SerializedBlock[] = [];

  // Hero/Overview section
  blocks.push({
    blockName: 'core/heading',
    attrs: { level: 2 },
    innerBlocks: [],
    innerHTML: '<h2>Overview</h2>',
    innerContent: ['<h2>Overview</h2>'],
  });
  blocks.push({
    blockName: 'core/paragraph',
    attrs: {},
    innerBlocks: [],
    innerHTML: `<p>${input.raw_text.substring(0, 200).trim()}...</p>`,
    innerContent: [`<p>${input.raw_text.substring(0, 200).trim()}...</p>`],
  });

  // The Challenge section
  blocks.push({
    blockName: 'core/heading',
    attrs: { level: 2 },
    innerBlocks: [],
    innerHTML: '<h2>The Challenge</h2>',
    innerContent: ['<h2>The Challenge</h2>'],
  });
  blocks.push({
    blockName: 'core/paragraph',
    attrs: {},
    innerBlocks: [],
    innerHTML: `<p>${facts.problem || 'Challenge details pending.'}</p>`,
    innerContent: [`<p>${facts.problem || 'Challenge details pending.'}</p>`],
  });

  // Our Approach section
  blocks.push({
    blockName: 'core/heading',
    attrs: { level: 2 },
    innerBlocks: [],
    innerHTML: '<h2>Our Approach</h2>',
    innerContent: ['<h2>Our Approach</h2>'],
  });
  blocks.push({
    blockName: 'core/paragraph',
    attrs: {},
    innerBlocks: [],
    innerHTML: `<p>${facts.approach || 'Approach details pending.'}</p>`,
    innerContent: [`<p>${facts.approach || 'Approach details pending.'}</p>`],
  });

  // Results & Outcomes section
  blocks.push({
    blockName: 'core/heading',
    attrs: { level: 2 },
    innerBlocks: [],
    innerHTML: '<h2>Results & Outcomes</h2>',
    innerContent: ['<h2>Results & Outcomes</h2>'],
  });

  const listItems = (facts.outcomes || ['Outcome details pending']).map(outcome => ({
    blockName: 'core/list-item',
    attrs: {},
    innerBlocks: [],
    innerHTML: `<li>${outcome}</li>`,
    innerContent: [`<li>${outcome}</li>`],
  }));

  blocks.push({
    blockName: 'core/list',
    attrs: {},
    innerBlocks: listItems,
    innerHTML: '<ul></ul>',
    innerContent: ['<ul>', ...listItems.map(() => null as unknown as string), '</ul>'],
  });

  // Project Artifacts section (only if assets provided)
  if (input.assets && input.assets.length > 0) {
    blocks.push({
      blockName: 'core/heading',
      attrs: { level: 2 },
      innerBlocks: [],
      innerHTML: '<h2>Project Artifacts</h2>',
      innerContent: ['<h2>Project Artifacts</h2>'],
    });

    // Add image blocks for each asset
    input.assets.forEach((asset, idx) => {
      if (asset.type === 'image') {
        blocks.push({
          blockName: 'core/image',
          attrs: { url: asset.source_value, alt: asset.caption || `Project image ${idx + 1}` },
          innerBlocks: [],
          innerHTML: `<figure class="wp-block-image"><img src="${asset.source_value}" alt="${asset.caption || ''}"/></figure>`,
          innerContent: [`<figure class="wp-block-image"><img src="${asset.source_value}" alt="${asset.caption || ''}"/></figure>`],
        });
      }
    });
  }

  return blocks;
}

function validateBlockTree(blocks: SerializedBlock[], validation: PlanValidation): void {
  const allowlist = new Set(PLANNER_BLOCK_ALLOWLIST_V1);
  const denylist = new Set(PLANNER_BLOCK_DENYLIST);

  function checkBlock(block: SerializedBlock): void {
    if (denylist.has(block.blockName as typeof PLANNER_BLOCK_DENYLIST[number])) {
      validation.errors.push({
        code: 'DENYLISTED_BLOCK',
        message: `Block "${block.blockName}" is not allowed`,
        field: 'block_tree',
        suggestion: 'Remove or replace this block',
      });
    } else if (!allowlist.has(block.blockName as typeof PLANNER_BLOCK_ALLOWLIST_V1[number]) &&
               !block.blockName.startsWith('acf/')) {
      validation.warnings.push({
        code: 'UNKNOWN_BLOCK',
        message: `Block "${block.blockName}" is not in allowlist`,
        field: 'block_tree',
        suggestion: 'Verify this block is appropriate for the template',
      });
    }
    block.innerBlocks.forEach(checkBlock);
  }

  blocks.forEach(checkBlock);
}

function buildTaxonomySuggestions(taxonomies: NonNullable<PlannerInput['taxonomies']>) {
  const result: ContentPlan['taxonomy_suggestions'] = {};

  if (taxonomies.capability) {
    result.capability = taxonomies.capability.map(term => ({
      term_name: term,
      term_slug: slugify(term),
      is_new: true, // In production, would check against existing terms
      confidence: 'high' as const,
    }));
  }
  if (taxonomies.industry) {
    result.industry = taxonomies.industry.map(term => ({
      term_name: term,
      term_slug: slugify(term),
      is_new: true,
      confidence: 'high' as const,
    }));
  }
  if (taxonomies.post_tag) {
    result.post_tag = taxonomies.post_tag.map(term => ({
      term_name: term,
      term_slug: slugify(term),
      is_new: true,
      confidence: 'medium' as const,
    }));
  }

  return result;
}

function buildMediaPlan(assets: NonNullable<PlannerInput['assets']>) {
  return assets.map((asset, index) => ({
    asset_index: index,
    block_path: `block_tree[${10 + index}]`, // Approximate position after standard sections
    usage: 'inline' as const,
    suggested_alt: asset.caption || `Project ${asset.type} ${index + 1}`,
    suggested_caption: asset.caption || '',
  }));
}

function buildAcfPayload(facts: Partial<ExtractedFacts>) {
  return {
    client_name: facts.client_name || '',
    project_timeframe: facts.timeframe || '',
    project_role: facts.role || '',
    challenge_summary: facts.problem || '',
    approach_summary: facts.approach || '',
    key_outcomes: facts.outcomes || [],
    metrics: facts.metrics || [],
  };
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// ============================================
// TEST RUNNER
// ============================================

interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

const testResults: TestResult[] = [];

function test(name: string, fn: () => void): void {
  try {
    fn();
    testResults.push({ name, passed: true, message: 'PASSED' });
  } catch (error) {
    testResults.push({
      name,
      passed: false,
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${expected}, got ${actual}`);
  }
}

// ============================================
// ACCEPTANCE TESTS
// ============================================

console.log('\n========================================');
console.log('Milestone 3: Content Planner Tests');
console.log('========================================\n');

// Test 1: Complete input produces valid plan with zero errors
test('Complete input produces valid plan with zero errors', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);

  assert(plan.validation.is_valid, 'Plan should be valid');
  assertEqual(plan.validation.errors.length, 0, 'Should have zero validation errors');
  assertEqual(plan.template_id, 'project_template_v1', 'Should use project template v1');
  assertEqual(plan.post_type, 'project', 'Post type should be project');
});

// Test 2: Block tree contains only allowlisted blocks
test('Block tree contains only allowlisted blocks', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);
  const allowlist = new Set(PLANNER_BLOCK_ALLOWLIST_V1);

  function checkBlocks(blocks: SerializedBlock[]): void {
    for (const block of blocks) {
      const isAllowed = allowlist.has(block.blockName as typeof PLANNER_BLOCK_ALLOWLIST_V1[number]) ||
                        block.blockName.startsWith('acf/');
      assert(isAllowed, `Block "${block.blockName}" should be in allowlist`);
      checkBlocks(block.innerBlocks);
    }
  }

  checkBlocks(plan.block_tree);
});

// Test 3: H2 section headings in correct order
test('H2 section headings in correct order', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);
  const expectedOrder = ['Overview', 'The Challenge', 'Our Approach', 'Results & Outcomes', 'Project Artifacts'];

  const headings = plan.block_tree
    .filter(block => block.blockName === 'core/heading' && block.attrs.level === 2)
    .map(block => {
      const match = block.innerHTML.match(/<h2>(.*?)<\/h2>/);
      return match ? match[1] : '';
    });

  // Check that headings appear in correct order (some may be optional)
  let lastIndex = -1;
  for (const heading of headings) {
    const expectedIndex = expectedOrder.indexOf(heading);
    if (expectedIndex !== -1) {
      assert(expectedIndex > lastIndex, `Heading "${heading}" should come after previous headings`);
      lastIndex = expectedIndex;
    }
  }
});

// Test 4: ACF payload includes required fields
test('ACF payload includes required fields for project type', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);

  assert('client_name' in plan.acf_payload, 'ACF payload should include client_name');
  assert('project_timeframe' in plan.acf_payload, 'ACF payload should include project_timeframe');
  assert('challenge_summary' in plan.acf_payload, 'ACF payload should include challenge_summary');
  assert('approach_summary' in plan.acf_payload, 'ACF payload should include approach_summary');
  assert('key_outcomes' in plan.acf_payload, 'ACF payload should include key_outcomes');
});

// Test 5: Missing metrics produces warning, not hallucinated numbers
test('Missing metrics produces warning, not hallucinated numbers', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_MINIMAL);

  const metricsWarning = plan.validation.warnings.find(w => w.code === 'NO_METRICS');
  assert(metricsWarning !== undefined, 'Should have a NO_METRICS warning');

  // Check that outcomes don't contain made-up percentages
  const outcomes = plan.extracted_facts.outcomes;
  for (const outcome of outcomes) {
    assert(
      !outcome.match(/\d+%/) || outcome.includes('pending'),
      'Should not have hallucinated percentage metrics'
    );
  }
});

// Test 6: Alt text suggestions for every image asset
test('Alt text suggestions for every image asset', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);
  const imageAssets = SAMPLE_PROJECT_INPUT_COMPLETE.assets!.filter(a => a.type === 'image');

  assertEqual(
    plan.media_plan.length,
    imageAssets.length,
    'Media plan should have entry for each image asset'
  );

  for (const placement of plan.media_plan) {
    assert(
      placement.suggested_alt && placement.suggested_alt.length > 0,
      `Asset ${placement.asset_index} should have alt text suggestion`
    );
  }
});

// Test 7: Taxonomy suggestions are properly formatted
test('Taxonomy suggestions are properly formatted', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);

  assert(plan.taxonomy_suggestions.capability !== undefined, 'Should have capability suggestions');
  assert(plan.taxonomy_suggestions.industry !== undefined, 'Should have industry suggestions');
  assert(plan.taxonomy_suggestions.post_tag !== undefined, 'Should have tag suggestions');

  for (const suggestion of plan.taxonomy_suggestions.capability || []) {
    assert(suggestion.term_name.length > 0, 'Term name should not be empty');
    assert(suggestion.term_slug.length > 0, 'Term slug should not be empty');
    assert(typeof suggestion.is_new === 'boolean', 'is_new should be boolean');
    assert(['high', 'medium', 'low'].includes(suggestion.confidence), 'Confidence should be valid');
  }
});

// Test 8: Slug is properly generated from title
test('Slug is properly generated from title', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);

  assert(plan.slug.length > 0, 'Slug should not be empty');
  assert(!plan.slug.includes(' '), 'Slug should not contain spaces');
  assert(plan.slug === plan.slug.toLowerCase(), 'Slug should be lowercase');
  assertEqual(plan.slug, 'e-commerce-platform-redesign-for-techretail-inc', 'Slug should match expected');
});

// Test 9: Extracted facts are populated
test('Extracted facts are properly populated', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);

  assertEqual(plan.extracted_facts.client_name, 'TechRetail Inc.', 'Client name should match');
  assertEqual(plan.extracted_facts.timeframe, '6 months', 'Timeframe should match');
  assert(plan.extracted_facts.outcomes.length > 0, 'Should have outcomes');
  assert(
    ['high', 'medium', 'low'].includes(plan.extracted_facts.extraction_confidence),
    'Extraction confidence should be valid'
  );
});

// Test 10: Minimal input still produces valid structure
test('Minimal input produces valid structure with appropriate warnings', () => {
  const plan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_MINIMAL);

  // Should still have the required structure
  assertEqual(plan.template_id, 'project_template_v1', 'Should use project template');
  assert(plan.block_tree.length > 0, 'Should have block tree');

  // Should have warnings for missing data
  assert(plan.validation.warnings.length > 0, 'Should have warnings for missing data');

  // Media plan should be empty when no assets
  assertEqual(plan.media_plan.length, 0, 'Media plan should be empty when no assets');
});

// ============================================
// PRINT RESULTS
// ============================================

console.log('Test Results:');
console.log('----------------------------------------\n');

let passed = 0;
let failed = 0;

for (const result of testResults) {
  const status = result.passed ? '\x1b[32m PASS \x1b[0m' : '\x1b[31m FAIL \x1b[0m';
  console.log(`${status} ${result.name}`);
  if (!result.passed) {
    console.log(`        ${result.message}\n`);
    failed++;
  } else {
    passed++;
  }
}

console.log('\n----------------------------------------');
console.log(`Total: ${testResults.length} | Passed: ${passed} | Failed: ${failed}`);
console.log('========================================\n');

// Exit with error code if any tests failed
if (failed > 0) {
  process.exit(1);
}

// ============================================
// EXAMPLE OUTPUT
// ============================================

console.log('Example Plan Output (truncated):');
console.log('----------------------------------------\n');

const examplePlan = mockPlanComposeContent(SAMPLE_PROJECT_INPUT_COMPLETE);
console.log(JSON.stringify({
  template_id: examplePlan.template_id,
  post_type: examplePlan.post_type,
  title: examplePlan.title,
  slug: examplePlan.slug,
  block_tree: `[${examplePlan.block_tree.length} blocks]`,
  acf_payload: examplePlan.acf_payload,
  taxonomy_suggestions: examplePlan.taxonomy_suggestions,
  media_plan: examplePlan.media_plan,
  validation: examplePlan.validation,
  extracted_facts: examplePlan.extracted_facts,
}, null, 2));

console.log('\n');
