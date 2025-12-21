/**
 * Milestone 8: Multi-Post-Type Templates - Smoke Test
 *
 * Tests:
 * - Template registry has all post types
 * - POST_TEMPLATE_V1 structure
 * - PAGE_TEMPLATE_V1 structure
 * - Intent validation per post type
 * - Intent-specific headings
 *
 * Run: npx tsx tests/smoke-test-templates-m8.ts
 */

import type { ExtractedFacts, PlannerPostType, PlannerIntent, PostIntent, PageIntent } from '../src/wordpress/types';
import {
  PROJECT_TEMPLATE_V1,
  POST_TEMPLATE_V1,
  PAGE_TEMPLATE_V1,
  POST_INTENT_HEADINGS,
  PAGE_INTENT_HEADINGS,
  TEMPLATE_REGISTRY,
} from '../src/wordpress/types';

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

// ============================================
// TEST: TEMPLATE_REGISTRY
// ============================================
test('TEMPLATE_REGISTRY has project entry', () => {
  if (!TEMPLATE_REGISTRY.project) return 'Missing project entry';
  if (TEMPLATE_REGISTRY.project.template_id !== 'project_template_v1') {
    return `Expected template_id "project_template_v1", got "${TEMPLATE_REGISTRY.project.template_id}"`;
  }
  return true;
});

test('TEMPLATE_REGISTRY has post entry', () => {
  if (!TEMPLATE_REGISTRY.post) return 'Missing post entry';
  if (TEMPLATE_REGISTRY.post.template_id !== 'post_template_v1') {
    return `Expected template_id "post_template_v1", got "${TEMPLATE_REGISTRY.post.template_id}"`;
  }
  return true;
});

test('TEMPLATE_REGISTRY has page entry', () => {
  if (!TEMPLATE_REGISTRY.page) return 'Missing page entry';
  if (TEMPLATE_REGISTRY.page.template_id !== 'page_template_v1') {
    return `Expected template_id "page_template_v1", got "${TEMPLATE_REGISTRY.page.template_id}"`;
  }
  return true;
});

// ============================================
// TEST: PROJECT_TEMPLATE_V1
// ============================================
test('PROJECT_TEMPLATE_V1 has required sections', () => {
  const requiredIds = ['hero', 'problem', 'approach', 'outcomes'];
  for (const id of requiredIds) {
    const section = PROJECT_TEMPLATE_V1.find(s => s.id === id);
    if (!section) return `Missing required section: ${id}`;
    if (!section.required) return `Section ${id} should be required`;
  }
  return true;
});

test('PROJECT_TEMPLATE_V1 has correct section count', () => {
  if (PROJECT_TEMPLATE_V1.length !== 6) {
    return `Expected 6 sections, got ${PROJECT_TEMPLATE_V1.length}`;
  }
  return true;
});

// ============================================
// TEST: POST_TEMPLATE_V1
// ============================================
test('POST_TEMPLATE_V1 has intro section', () => {
  const intro = POST_TEMPLATE_V1.find(s => s.id === 'intro');
  if (!intro) return 'Missing intro section';
  if (!intro.is_intro) return 'Intro section should have is_intro=true';
  return true;
});

test('POST_TEMPLATE_V1 has conclusion section', () => {
  const conclusion = POST_TEMPLATE_V1.find(s => s.id === 'conclusion');
  if (!conclusion) return 'Missing conclusion section';
  if (!conclusion.is_conclusion) return 'Conclusion section should have is_conclusion=true';
  return true;
});

test('POST_TEMPLATE_V1 has main_content section', () => {
  const main = POST_TEMPLATE_V1.find(s => s.id === 'main_content');
  if (!main) return 'Missing main_content section';
  if (!main.required) return 'Main content should be required';
  return true;
});

// ============================================
// TEST: PAGE_TEMPLATE_V1
// ============================================
test('PAGE_TEMPLATE_V1 has hero section', () => {
  const hero = PAGE_TEMPLATE_V1.find(s => s.id === 'hero');
  if (!hero) return 'Missing hero section';
  if (hero.content_type !== 'hero') return 'Hero should have content_type "hero"';
  return true;
});

test('PAGE_TEMPLATE_V1 has cta section', () => {
  const cta = PAGE_TEMPLATE_V1.find(s => s.id === 'cta');
  if (!cta) return 'Missing cta section';
  if (!cta.required) return 'CTA should be required';
  return true;
});

test('PAGE_TEMPLATE_V1 has features with columns layout', () => {
  const features = PAGE_TEMPLATE_V1.find(s => s.id === 'features');
  if (!features) return 'Missing features section';
  if (features.layout !== 'columns') return 'Features should have layout "columns"';
  return true;
});

// ============================================
// TEST: POST_INTENT_HEADINGS
// ============================================
test('POST_INTENT_HEADINGS has all intents', () => {
  const intents: PostIntent[] = ['how_to', 'opinion', 'news', 'tutorial', 'listicle'];
  for (const intent of intents) {
    if (!POST_INTENT_HEADINGS[intent]) return `Missing headings for intent: ${intent}`;
    if (!POST_INTENT_HEADINGS[intent].main) return `Missing main heading for ${intent}`;
    if (!POST_INTENT_HEADINGS[intent].supporting) return `Missing supporting heading for ${intent}`;
    if (!POST_INTENT_HEADINGS[intent].conclusion) return `Missing conclusion heading for ${intent}`;
  }
  return true;
});

test('POST_INTENT_HEADINGS how_to has correct headings', () => {
  const headings = POST_INTENT_HEADINGS.how_to;
  if (headings.main !== 'Steps') return `Expected main "Steps", got "${headings.main}"`;
  if (headings.conclusion !== 'Wrapping Up') return `Expected conclusion "Wrapping Up", got "${headings.conclusion}"`;
  return true;
});

// ============================================
// TEST: PAGE_INTENT_HEADINGS
// ============================================
test('PAGE_INTENT_HEADINGS has all intents', () => {
  const intents: PageIntent[] = ['landing', 'about', 'contact', 'services', 'resources'];
  for (const intent of intents) {
    if (!PAGE_INTENT_HEADINGS[intent]) return `Missing headings for intent: ${intent}`;
    if (!PAGE_INTENT_HEADINGS[intent].value) return `Missing value heading for ${intent}`;
    if (!PAGE_INTENT_HEADINGS[intent].features) return `Missing features heading for ${intent}`;
    if (!PAGE_INTENT_HEADINGS[intent].cta) return `Missing cta heading for ${intent}`;
  }
  return true;
});

test('PAGE_INTENT_HEADINGS landing has correct headings', () => {
  const headings = PAGE_INTENT_HEADINGS.landing;
  if (headings.value !== 'Why Choose Us') return `Expected value "Why Choose Us", got "${headings.value}"`;
  if (headings.cta !== 'Get Started Today') return `Expected cta "Get Started Today", got "${headings.cta}"`;
  return true;
});

test('PAGE_INTENT_HEADINGS about has correct value heading', () => {
  const headings = PAGE_INTENT_HEADINGS.about;
  if (headings.value !== 'Our Story') return `Expected value "Our Story", got "${headings.value}"`;
  return true;
});

// ============================================
// TEST: Intent validation helpers
// ============================================
test('Project intents are distinct from post intents', () => {
  const projectIntents = ['case_study', 'announcement', 'thought_leadership'];
  const postIntents = ['how_to', 'opinion', 'news', 'tutorial', 'listicle'];
  for (const intent of projectIntents) {
    if (postIntents.includes(intent)) return `Project intent "${intent}" should not be in post intents`;
  }
  for (const intent of postIntents) {
    if (projectIntents.includes(intent)) return `Post intent "${intent}" should not be in project intents`;
  }
  return true;
});

test('Page intents are distinct from other intents', () => {
  const projectIntents = ['case_study', 'announcement', 'thought_leadership'];
  const postIntents = ['how_to', 'opinion', 'news', 'tutorial', 'listicle'];
  const pageIntents = ['landing', 'about', 'contact', 'services', 'resources'];
  for (const intent of pageIntents) {
    if (projectIntents.includes(intent)) return `Page intent "${intent}" should not be in project intents`;
    if (postIntents.includes(intent)) return `Page intent "${intent}" should not be in post intents`;
  }
  return true;
});

// ============================================
// TEST: Template section consistency
// ============================================
test('All templates have at least 4 sections', () => {
  if (PROJECT_TEMPLATE_V1.length < 4) return `Project template has only ${PROJECT_TEMPLATE_V1.length} sections`;
  if (POST_TEMPLATE_V1.length < 4) return `Post template has only ${POST_TEMPLATE_V1.length} sections`;
  if (PAGE_TEMPLATE_V1.length < 4) return `Page template has only ${PAGE_TEMPLATE_V1.length} sections`;
  return true;
});

test('All templates have unique section IDs', () => {
  const checkUnique = (template: { id: string }[], name: string) => {
    const ids = template.map(s => s.id);
    const unique = new Set(ids);
    if (unique.size !== ids.length) return `${name} has duplicate section IDs`;
    return true;
  };

  let result = checkUnique(PROJECT_TEMPLATE_V1, 'PROJECT_TEMPLATE_V1');
  if (result !== true) return result;

  result = checkUnique(POST_TEMPLATE_V1, 'POST_TEMPLATE_V1');
  if (result !== true) return result;

  result = checkUnique(PAGE_TEMPLATE_V1, 'PAGE_TEMPLATE_V1');
  if (result !== true) return result;

  return true;
});

// ============================================
// Print Results
// ============================================
console.log('\n=== Milestone 8: Multi-Post-Type Templates - Smoke Test ===\n');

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
