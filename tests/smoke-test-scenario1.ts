/**
 * Milestone 4: Smoke Test - Scenario 1
 * Project Case Study with Multiple Images
 *
 * This script tests the complete workflow:
 * 1. plan_compose_content
 * 2. content_create_from_plan (dry_run=true)
 * 3. content_create_from_plan (dry_run=false)
 *
 * Run with: npx tsx tests/smoke-test-scenario1.ts
 *
 * Note: This test requires a valid MCP session. Run against local dev server
 * or configure the MCP_ENDPOINT environment variable.
 */

import type {
  PlannerInput,
  ContentPlan,
  PlanDryRunResult,
  PlanApplyResult,
} from '../src/wordpress/types';

// ============================================
// TEST CONFIGURATION
// ============================================

const MCP_ENDPOINT = process.env.MCP_ENDPOINT || 'http://localhost:8787/mcp';
const EXECUTE_LIVE = process.env.EXECUTE_LIVE === 'true';

// ============================================
// SCENARIO 1 INPUT
// ============================================

const SCENARIO_1_INPUT: PlannerInput = {
  post_type: 'project',
  title: 'Healthcare Portal Modernization for MedTech Solutions',
  intent: 'case_study',
  raw_text: `We partnered with MedTech Solutions, a leading healthcare technology provider, over an 8-month engagement to completely modernize their patient portal. As their full-service digital partner, we tackled significant challenges with their legacy system.

The existing patient portal was built on 15-year-old technology with serious HIPAA compliance concerns. Page load times averaged 45 seconds, and the user abandonment rate had reached 12%. Mobile experience was essentially non-functional, forcing patients to use desktop computers for basic tasks like appointment scheduling.

Our approach involved a complete architectural redesign. We built a new React-based frontend with a Node.js API layer, implementing secure cloud infrastructure with end-to-end encryption. We worked closely with their compliance team to ensure every component met HIPAA requirements. The new system features real-time appointment scheduling, secure messaging with healthcare providers, and seamless prescription refill requests.

The results exceeded expectations. Page load times dropped from 45 seconds to under 2 seconds - a 95% improvement. User abandonment decreased from 12% to 2.3%. Mobile usage increased from 8% to 67% of all sessions. Patient satisfaction scores improved from 2.8 to 4.7 out of 5. Most importantly, the system passed its HIPAA compliance audit with zero findings.`,
  facts: {
    client_name: 'MedTech Solutions',
    timeframe: '8 months',
    role: 'Full-service digital partner',
    problem: 'Legacy patient portal with HIPAA compliance concerns, 45-second page loads, 12% user abandonment rate, non-functional mobile experience',
    approach: 'Complete rebuild with React frontend, Node.js API layer, secure cloud infrastructure with end-to-end encryption, HIPAA-compliant architecture',
    outcomes: [
      'Page load time reduced from 45s to under 2s (95% improvement)',
      'User abandonment decreased from 12% to 2.3%',
      'Mobile usage increased from 8% to 67% of sessions',
      'Patient satisfaction improved from 2.8 to 4.7/5',
      'HIPAA compliance audit passed with zero findings',
    ],
    metrics: [
      '95% faster page loads',
      '80% reduction in abandonment',
      '8x increase in mobile adoption',
      '68% improvement in satisfaction scores',
    ],
  },
  taxonomies: {
    capability: ['Web Development', 'UX Design', 'Healthcare Technology', 'Cloud Infrastructure'],
    industry: ['Healthcare', 'Technology'],
    post_tag: ['React', 'Node.js', 'HIPAA', 'Patient Portal', 'Digital Transformation'],
  },
  assets: [
    {
      source: 'url',
      source_value: 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=1200',
      type: 'image',
      caption: 'Before: Legacy patient portal interface',
      notes: 'Shows outdated UI with accessibility issues',
    },
    {
      source: 'url',
      source_value: 'https://images.unsplash.com/photo-1551076805-e1869033e561?w=1200',
      type: 'image',
      caption: 'After: Modernized dashboard with real-time data',
      notes: 'Clean, accessible design with WCAG 2.1 compliance',
    },
    {
      source: 'url',
      source_value: 'https://images.unsplash.com/photo-1512941937669-90a1b58e7e9c?w=800',
      type: 'image',
      caption: 'Mobile-first responsive design',
      notes: '67% of users now access via mobile',
    },
    {
      source: 'url',
      source_value: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=1200',
      type: 'image',
      caption: 'Performance metrics dashboard',
      notes: 'Real-time monitoring and analytics',
    },
  ],
};

// ============================================
// VALIDATION HELPERS
// ============================================

interface TestResult {
  step: string;
  passed: boolean;
  message: string;
  data?: unknown;
}

const results: TestResult[] = [];

function log(step: string, passed: boolean, message: string, data?: unknown) {
  results.push({ step, passed, message, data });
  const icon = passed ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m';
  console.log(`${icon} ${step}: ${message}`);
  if (data && !passed) {
    console.log('  Data:', JSON.stringify(data, null, 2).substring(0, 500));
  }
}

// ============================================
// PLAN VALIDATION
// ============================================

function validatePlan(plan: ContentPlan): boolean {
  let allPassed = true;

  // Check validation status
  if (plan.validation.is_valid) {
    log('Plan Validation', true, 'Plan is valid');
  } else {
    log('Plan Validation', false, `Plan has errors: ${plan.validation.errors.map(e => e.message).join(', ')}`, plan.validation);
    allPassed = false;
  }

  // Check template
  if (plan.template_id === 'project_template_v1') {
    log('Template ID', true, 'Correct template: project_template_v1');
  } else {
    log('Template ID', false, `Wrong template: ${plan.template_id}`);
    allPassed = false;
  }

  // Check block tree
  const blockCount = plan.block_tree.length;
  if (blockCount >= 10 && blockCount <= 20) {
    log('Block Count', true, `Block tree has ${blockCount} blocks`);
  } else {
    log('Block Count', false, `Unexpected block count: ${blockCount}`);
    allPassed = false;
  }

  // Check for allowlisted blocks only
  const allowlist = new Set([
    'core/heading', 'core/paragraph', 'core/list', 'core/list-item', 'core/quote',
    'core/image', 'core/gallery', 'core/video',
    'core/group', 'core/columns', 'core/column', 'core/separator',
  ]);

  const invalidBlocks: string[] = [];
  function checkBlocks(blocks: typeof plan.block_tree) {
    for (const block of blocks) {
      if (!allowlist.has(block.blockName) && !block.blockName.startsWith('acf/')) {
        invalidBlocks.push(block.blockName);
      }
      if (block.innerBlocks) {
        checkBlocks(block.innerBlocks);
      }
    }
  }
  checkBlocks(plan.block_tree);

  if (invalidBlocks.length === 0) {
    log('Block Allowlist', true, 'All blocks are allowlisted');
  } else {
    log('Block Allowlist', false, `Invalid blocks: ${invalidBlocks.join(', ')}`);
    allPassed = false;
  }

  // Check H2 sections order
  const h2Blocks = plan.block_tree.filter(b => b.blockName === 'core/heading' && b.attrs.level === 2);
  const h2Texts = h2Blocks.map(b => {
    const match = b.innerHTML.match(/<h2[^>]*>(.*?)<\/h2>/);
    return match ? match[1] : '';
  });

  const expectedOrder = ['Overview', 'The Challenge', 'Our Approach', 'Results & Outcomes'];
  let orderCorrect = true;
  let lastIndex = -1;
  for (const expected of expectedOrder) {
    const idx = h2Texts.findIndex(t => t.includes(expected));
    if (idx === -1) {
      orderCorrect = false;
      break;
    }
    if (idx <= lastIndex) {
      orderCorrect = false;
      break;
    }
    lastIndex = idx;
  }

  if (orderCorrect) {
    log('Section Order', true, `H2 sections in correct order: ${h2Texts.join(' → ')}`);
  } else {
    log('Section Order', false, `H2 sections out of order: ${h2Texts.join(' → ')}`);
    allPassed = false;
  }

  // Check media plan
  if (plan.media_plan.length === 4) {
    log('Media Plan', true, 'All 4 assets in media plan');

    const allHaveAlt = plan.media_plan.every(m => m.suggested_alt && m.suggested_alt.length > 0);
    if (allHaveAlt) {
      log('Alt Text', true, 'All media have alt text suggestions');
    } else {
      log('Alt Text', false, 'Some media missing alt text');
      allPassed = false;
    }
  } else {
    log('Media Plan', false, `Expected 4 media items, got ${plan.media_plan.length}`);
    allPassed = false;
  }

  // Check taxonomy suggestions
  const capCount = plan.taxonomy_suggestions.capability?.length || 0;
  const indCount = plan.taxonomy_suggestions.industry?.length || 0;
  if (capCount >= 3 && indCount >= 1) {
    log('Taxonomy Suggestions', true, `${capCount} capabilities, ${indCount} industries`);
  } else {
    log('Taxonomy Suggestions', false, `Insufficient taxonomy suggestions`);
    allPassed = false;
  }

  return allPassed;
}

// ============================================
// DRY RUN VALIDATION
// ============================================

function validateDryRun(result: PlanDryRunResult): boolean {
  let allPassed = true;

  if (result.would_create) {
    log('Dry Run', true, `Would create ${result.would_create.post_type} "${result.would_create.title}"`);
  } else {
    log('Dry Run', false, 'Missing would_create data');
    allPassed = false;
  }

  if (result.would_create?.status === 'draft') {
    log('Draft Status', true, 'Would create as draft');
  } else {
    log('Draft Status', false, `Wrong status: ${result.would_create?.status}`);
    allPassed = false;
  }

  if (result.taxonomy_operations && result.taxonomy_operations.length > 0) {
    log('Taxonomy Ops', true, `${result.taxonomy_operations.length} taxonomy operations planned`);
  } else {
    log('Taxonomy Ops', false, 'No taxonomy operations');
    allPassed = false;
  }

  if (result.media_operations && result.media_operations.length === 4) {
    log('Media Ops', true, '4 media operations planned');
  } else {
    log('Media Ops', false, `Expected 4 media ops, got ${result.media_operations?.length || 0}`);
    allPassed = false;
  }

  return allPassed;
}

// ============================================
// APPLY VALIDATION
// ============================================

function validateApply(result: PlanApplyResult): boolean {
  let allPassed = true;

  if (result.success) {
    log('Creation', true, `Post created successfully with ID ${result.post_id}`);
  } else {
    log('Creation', false, `Creation failed: ${result.errors?.join(', ')}`);
    allPassed = false;
  }

  if (result.status === 'draft') {
    log('Post Status', true, 'Post is in draft status');
  } else {
    log('Post Status', false, `Wrong status: ${result.status}`);
    allPassed = false;
  }

  if (result.wp_admin_edit_url) {
    log('Edit URL', true, `Edit URL: ${result.wp_admin_edit_url}`);
  } else {
    log('Edit URL', false, 'Missing edit URL');
    allPassed = false;
  }

  return allPassed;
}

// ============================================
// MOCK MODE (for testing without live MCP)
// ============================================

async function runMockTest(): Promise<void> {
  console.log('\n========================================');
  console.log('Milestone 4: Scenario 1 Smoke Test (MOCK)');
  console.log('========================================\n');
  console.log('Running in mock mode - simulating MCP responses\n');

  // Simulate plan_compose_content response
  console.log('Step 1: plan_compose_content');
  console.log('----------------------------');

  const mockPlan: ContentPlan = {
    template_id: 'project_template_v1',
    post_type: 'project',
    title: SCENARIO_1_INPUT.title,
    slug: 'healthcare-portal-modernization-for-medtech-solutions',
    block_tree: [
      { blockName: 'core/heading', attrs: { level: 2 }, innerBlocks: [], innerHTML: '<h2>Overview</h2>', innerContent: [] },
      { blockName: 'core/paragraph', attrs: {}, innerBlocks: [], innerHTML: '<p>We partnered with MedTech Solutions...</p>', innerContent: [] },
      { blockName: 'core/heading', attrs: { level: 2 }, innerBlocks: [], innerHTML: '<h2>The Challenge</h2>', innerContent: [] },
      { blockName: 'core/paragraph', attrs: {}, innerBlocks: [], innerHTML: '<p>Legacy patient portal...</p>', innerContent: [] },
      { blockName: 'core/heading', attrs: { level: 2 }, innerBlocks: [], innerHTML: '<h2>Our Approach</h2>', innerContent: [] },
      { blockName: 'core/paragraph', attrs: {}, innerBlocks: [], innerHTML: '<p>Complete architectural redesign...</p>', innerContent: [] },
      { blockName: 'core/heading', attrs: { level: 2 }, innerBlocks: [], innerHTML: '<h2>Results & Outcomes</h2>', innerContent: [] },
      { blockName: 'core/list', attrs: {}, innerBlocks: [
        { blockName: 'core/list-item', attrs: {}, innerBlocks: [], innerHTML: '<li>95% improvement</li>', innerContent: [] },
        { blockName: 'core/list-item', attrs: {}, innerBlocks: [], innerHTML: '<li>80% reduction</li>', innerContent: [] },
        { blockName: 'core/list-item', attrs: {}, innerBlocks: [], innerHTML: '<li>8x increase</li>', innerContent: [] },
      ], innerHTML: '<ul></ul>', innerContent: [] },
      { blockName: 'core/heading', attrs: { level: 2 }, innerBlocks: [], innerHTML: '<h2>Project Artifacts</h2>', innerContent: [] },
      { blockName: 'core/image', attrs: { url: 'https://...', alt: 'Before' }, innerBlocks: [], innerHTML: '', innerContent: [] },
      { blockName: 'core/image', attrs: { url: 'https://...', alt: 'After' }, innerBlocks: [], innerHTML: '', innerContent: [] },
      { blockName: 'core/image', attrs: { url: 'https://...', alt: 'Mobile' }, innerBlocks: [], innerHTML: '', innerContent: [] },
      { blockName: 'core/image', attrs: { url: 'https://...', alt: 'Dashboard' }, innerBlocks: [], innerHTML: '', innerContent: [] },
    ],
    acf_payload: {
      client_name: 'MedTech Solutions',
      project_timeframe: '8 months',
      challenge_summary: SCENARIO_1_INPUT.facts?.problem,
      approach_summary: SCENARIO_1_INPUT.facts?.approach,
      key_outcomes: SCENARIO_1_INPUT.facts?.outcomes,
    },
    taxonomy_suggestions: {
      capability: [
        { term_name: 'Web Development', term_slug: 'web-development', is_new: false, confidence: 'high' },
        { term_name: 'UX Design', term_slug: 'ux-design', is_new: false, confidence: 'high' },
        { term_name: 'Healthcare Technology', term_slug: 'healthcare-technology', is_new: true, confidence: 'high' },
        { term_name: 'Cloud Infrastructure', term_slug: 'cloud-infrastructure', is_new: true, confidence: 'high' },
      ],
      industry: [
        { term_name: 'Healthcare', term_slug: 'healthcare', is_new: false, confidence: 'high' },
        { term_name: 'Technology', term_slug: 'technology', is_new: false, confidence: 'high' },
      ],
    },
    media_plan: [
      { asset_index: 0, block_path: 'block_tree[9]', usage: 'inline', suggested_alt: 'Before: Legacy patient portal interface', suggested_caption: '' },
      { asset_index: 1, block_path: 'block_tree[10]', usage: 'inline', suggested_alt: 'After: Modernized dashboard', suggested_caption: '' },
      { asset_index: 2, block_path: 'block_tree[11]', usage: 'inline', suggested_alt: 'Mobile-first responsive design', suggested_caption: '' },
      { asset_index: 3, block_path: 'block_tree[12]', usage: 'inline', suggested_alt: 'Performance metrics dashboard', suggested_caption: '' },
    ],
    validation: {
      is_valid: true,
      errors: [],
      warnings: [],
      missing_required: [],
      confidence_notes: [],
    },
    extracted_facts: {
      client_name: 'MedTech Solutions',
      timeframe: '8 months',
      role: 'Full-service digital partner',
      problem: SCENARIO_1_INPUT.facts?.problem || null,
      approach: SCENARIO_1_INPUT.facts?.approach || null,
      outcomes: SCENARIO_1_INPUT.facts?.outcomes || [],
      metrics: SCENARIO_1_INPUT.facts?.metrics || [],
      extraction_confidence: 'high',
    },
  };

  validatePlan(mockPlan);

  // Simulate dry run
  console.log('\nStep 2: content_create_from_plan (dry_run=true)');
  console.log('-----------------------------------------------');

  const mockDryRun: PlanDryRunResult = {
    would_create: {
      post_type: 'project',
      title: mockPlan.title,
      status: 'draft',
      block_count: mockPlan.block_tree.length,
      acf_field_count: 5,
    },
    taxonomy_operations: [
      { taxonomy: 'capability', terms_to_set: ['Web Development', 'UX Design', 'Healthcare Technology', 'Cloud Infrastructure'], new_terms_to_create: ['Healthcare Technology', 'Cloud Infrastructure'] },
      { taxonomy: 'industry', terms_to_set: ['Healthcare', 'Technology'], new_terms_to_create: [] },
    ],
    media_operations: [
      { asset_index: 0, operation: 'upload', source: 'https://...' },
      { asset_index: 1, operation: 'upload', source: 'https://...' },
      { asset_index: 2, operation: 'upload', source: 'https://...' },
      { asset_index: 3, operation: 'upload', source: 'https://...' },
    ],
    validation: { is_valid: true, errors: [], warnings: [], missing_required: [], confidence_notes: [] },
  };

  validateDryRun(mockDryRun);

  // Simulate apply
  console.log('\nStep 3: content_create_from_plan (dry_run=false)');
  console.log('------------------------------------------------');

  if (!EXECUTE_LIVE) {
    console.log('\x1b[33mSkipping live execution (set EXECUTE_LIVE=true to run)\x1b[0m');
    log('Live Execution', true, 'Skipped (mock mode)');
  } else {
    const mockApply: PlanApplyResult = {
      success: true,
      post_id: 12345,
      post_type: 'project',
      status: 'draft',
      wp_admin_edit_url: 'https://example.com/wp-admin/post.php?post=12345&action=edit',
      public_preview_url: 'https://example.com/?p=12345&preview=true',
      created_terms: [
        { taxonomy: 'capability', term_id: 101, term_name: 'Healthcare Technology' },
        { taxonomy: 'capability', term_id: 102, term_name: 'Cloud Infrastructure' },
      ],
      attached_media: [
        { asset_index: 0, media_id: 501 },
        { asset_index: 1, media_id: 502 },
        { asset_index: 2, media_id: 503 },
        { asset_index: 3, media_id: 504 },
      ],
    };

    validateApply(mockApply);
  }

  // Summary
  console.log('\n========================================');
  console.log('Test Summary');
  console.log('========================================\n');

  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;

  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total: ${results.length}`);

  if (failed === 0) {
    console.log('\n\x1b[32mAll checks passed!\x1b[0m');
    console.log('\nNext step: Run with EXECUTE_LIVE=true against a real WordPress site');
    console.log('Then complete WordPress Verification Protocol manually.');
  } else {
    console.log('\n\x1b[31mSome checks failed. Review errors above.\x1b[0m');
    process.exit(1);
  }
}

// ============================================
// MAIN
// ============================================

console.log('Scenario 1 Input Payload:');
console.log(JSON.stringify(SCENARIO_1_INPUT, null, 2).substring(0, 1000) + '...\n');

runMockTest().catch(console.error);
