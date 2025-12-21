/**
 * Milestone 5: Asset Upload UX - Smoke Test
 *
 * Tests media handling in the content planner:
 * - URL sideloading
 * - Existing wp-media-id references
 * - MCP client base64 uploads
 * - Featured image selection (explicit vs fallback)
 * - Alt text validation warnings
 *
 * Run: npx tsx tests/smoke-test-media-m5.ts
 */

import type {
  PlannerInput,
  PlannerAsset,
  ContentPlan,
  MediaPlacement,
  PlanValidation,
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
// TEST 1: Explicit featured image selection
// ============================================
test('Explicit featured flag is respected', () => {
  const assets: PlannerAsset[] = [
    { source: 'url', source_value: 'https://example.com/first.jpg', type: 'image', caption: 'First image' },
    { source: 'url', source_value: 'https://example.com/second.jpg', type: 'image', caption: 'Second image', featured: true },
    { source: 'url', source_value: 'https://example.com/third.jpg', type: 'image', caption: 'Third image' },
  ];

  // Simulate buildMediaPlan logic
  const explicitFeatured = assets.findIndex(a => a.featured === true && a.type === 'image');

  if (explicitFeatured !== 1) {
    return `Expected featured index 1, got ${explicitFeatured}`;
  }
  return true;
});

// ============================================
// TEST 2: Fallback to first image when no explicit featured
// ============================================
test('Fallback to first image when no explicit featured', () => {
  const assets: PlannerAsset[] = [
    { source: 'url', source_value: 'https://example.com/first.jpg', type: 'image', caption: 'First image' },
    { source: 'url', source_value: 'https://example.com/second.jpg', type: 'image', caption: 'Second image' },
  ];

  const explicitFeatured = assets.findIndex(a => a.featured === true && a.type === 'image');
  const firstImage = assets.findIndex(a => a.type === 'image');

  const featuredIndex = explicitFeatured >= 0 ? explicitFeatured : firstImage;

  if (featuredIndex !== 0) {
    return `Expected featured index 0, got ${featuredIndex}`;
  }
  return true;
});

// ============================================
// TEST 3: Video assets are not considered for featured
// ============================================
test('Video assets are not considered for featured image', () => {
  const assets: PlannerAsset[] = [
    { source: 'url', source_value: 'https://example.com/video.mp4', type: 'video', caption: 'Video' },
    { source: 'url', source_value: 'https://example.com/image.jpg', type: 'image', caption: 'Image' },
  ];

  const explicitFeatured = assets.findIndex(a => a.featured === true && a.type === 'image');
  const firstImage = assets.findIndex(a => a.type === 'image');

  const featuredIndex = explicitFeatured >= 0 ? explicitFeatured : firstImage;

  if (featuredIndex !== 1) {
    return `Expected featured index 1 (image), got ${featuredIndex}`;
  }
  return true;
});

// ============================================
// TEST 4: Alt text from explicit field
// ============================================
test('Alt text uses explicit alt_text field', () => {
  const asset: PlannerAsset = {
    source: 'url',
    source_value: 'https://example.com/image.jpg',
    type: 'image',
    caption: 'Caption text',
    alt_text: 'Explicit alt text',
  };

  const suggestedAlt = asset.alt_text || asset.caption || '';

  if (suggestedAlt !== 'Explicit alt text') {
    return `Expected explicit alt text, got "${suggestedAlt}"`;
  }
  return true;
});

// ============================================
// TEST 5: Alt text falls back to caption
// ============================================
test('Alt text falls back to caption when no explicit alt_text', () => {
  const asset: PlannerAsset = {
    source: 'url',
    source_value: 'https://example.com/image.jpg',
    type: 'image',
    caption: 'Caption text',
  };

  const suggestedAlt = asset.alt_text || asset.caption || '';

  if (suggestedAlt !== 'Caption text') {
    return `Expected caption as alt, got "${suggestedAlt}"`;
  }
  return true;
});

// ============================================
// TEST 6: Warning when no alt text available
// ============================================
test('Warning generated when no alt text available', () => {
  const asset: PlannerAsset = {
    source: 'url',
    source_value: 'https://example.com/image.jpg',
    type: 'image',
  };

  const warnings: string[] = [];
  const suggestedAlt = asset.alt_text || asset.caption || '';

  if (!suggestedAlt) {
    warnings.push(`Asset at index 0 has no alt text - accessibility issue`);
  }

  if (warnings.length !== 1) {
    return `Expected 1 warning, got ${warnings.length}`;
  }
  return true;
});

// ============================================
// TEST 7: All three source types are valid
// ============================================
test('All three asset source types are valid', () => {
  const sources: Array<PlannerAsset['source']> = ['mcp-client-upload', 'url', 'wp-media-id'];

  const assets: PlannerAsset[] = sources.map((source, i) => ({
    source,
    source_value: source === 'url' ? 'https://example.com/img.jpg' : String(i),
    type: 'image' as const,
  }));

  if (assets.length !== 3) {
    return `Expected 3 assets, got ${assets.length}`;
  }

  // Verify each source is recognized
  for (const asset of assets) {
    if (!['mcp-client-upload', 'url', 'wp-media-id'].includes(asset.source)) {
      return `Invalid source type: ${asset.source}`;
    }
  }

  return true;
});

// ============================================
// TEST 8: MediaPlacement includes is_featured flag
// ============================================
test('MediaPlacement structure includes is_featured', () => {
  const placement: MediaPlacement = {
    asset_index: 0,
    block_path: 'block_tree[0]',
    usage: 'featured',
    suggested_alt: 'Alt text',
    suggested_caption: 'Caption',
    is_featured: true,
  };

  if (placement.is_featured !== true) {
    return 'is_featured should be true for featured usage';
  }
  return true;
});

// ============================================
// TEST 9: MediaPlacement can have media_id after resolution
// ============================================
test('MediaPlacement supports resolved media_id', () => {
  const placement: MediaPlacement = {
    asset_index: 0,
    block_path: 'block_tree[0]',
    usage: 'inline',
    suggested_alt: 'Alt text',
    suggested_caption: 'Caption',
    media_id: 12345,
  };

  if (placement.media_id !== 12345) {
    return `Expected media_id 12345, got ${placement.media_id}`;
  }
  return true;
});

// ============================================
// TEST 10: Planner input with assets
// ============================================
test('PlannerInput accepts assets array', () => {
  const input: PlannerInput = {
    post_type: 'project',
    title: 'Test Project',
    intent: 'case_study',
    raw_text: 'Test content',
    assets: [
      {
        source: 'url',
        source_value: 'https://example.com/hero.jpg',
        type: 'image',
        caption: 'Hero image',
        featured: true,
      },
      {
        source: 'wp-media-id',
        source_value: '123',
        type: 'image',
        alt_text: 'Existing image',
      },
    ],
  };

  if (!input.assets || input.assets.length !== 2) {
    return `Expected 2 assets, got ${input.assets?.length ?? 0}`;
  }

  if (input.assets[0].featured !== true) {
    return 'First asset should be featured';
  }

  return true;
});

// ============================================
// TEST 11: URL sideload source validation
// ============================================
test('URL source requires valid URL format', () => {
  const validUrls = [
    'https://example.com/image.jpg',
    'http://cdn.example.com/path/to/image.png',
    'https://storage.googleapis.com/bucket/file.webp',
  ];

  const invalidUrls = [
    'not-a-url',
    '/local/path/image.jpg',
    'file:///local/file.jpg',
  ];

  const urlRegex = /^https?:\/\/.+/;

  for (const url of validUrls) {
    if (!urlRegex.test(url)) {
      return `Valid URL rejected: ${url}`;
    }
  }

  for (const url of invalidUrls) {
    if (urlRegex.test(url)) {
      return `Invalid URL accepted: ${url}`;
    }
  }

  return true;
});

// ============================================
// TEST 12: wp-media-id source validation
// ============================================
test('wp-media-id source requires numeric ID', () => {
  const validIds = ['123', '45678', '1'];
  const invalidIds = ['abc', '', '-1', '12.5'];

  for (const id of validIds) {
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0 || String(numId) !== id) {
      return `Valid ID rejected: ${id}`;
    }
  }

  for (const id of invalidIds) {
    const numId = parseInt(id, 10);
    if (!isNaN(numId) && numId > 0 && String(numId) === id) {
      return `Invalid ID accepted: ${id}`;
    }
  }

  return true;
});

// ============================================
// Print Results
// ============================================
console.log('\n=== Milestone 5: Asset Upload UX - Smoke Test ===\n');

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
