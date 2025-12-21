# Milestone 4: Real-World Smoke Test Workflows

> **Purpose**: Prove end-to-end usability with realistic inputs
> **Status**: In Progress
> **Last Updated**: 2024-12-20

## Overview

This document contains executable test scenarios that validate the complete content creation workflow:

1. `plan_compose_content` - Generate structured content plan
2. `content_create_from_plan` (dry_run=true) - Preview what would be created
3. `content_create_from_plan` (dry_run=false) - Create draft post
4. WordPress Editor Verification - Confirm blocks render correctly

## Prerequisites

- MCP server deployed and accessible
- WordPress site connected with valid credentials
- User has `edit_posts` capability
- ACF Pro active (for project post type fields)

---

## Scenario 1: Project Case Study with Multiple Images

**Status**: Ready for Testing
**Post Type**: `project`
**Complexity**: Full (all features exercised)

### Input Payload

```json
{
  "post_type": "project",
  "title": "Healthcare Portal Modernization for MedTech Solutions",
  "intent": "case_study",
  "raw_text": "We partnered with MedTech Solutions, a leading healthcare technology provider, over an 8-month engagement to completely modernize their patient portal. As their full-service digital partner, we tackled significant challenges with their legacy system.\n\nThe existing patient portal was built on 15-year-old technology with serious HIPAA compliance concerns. Page load times averaged 45 seconds, and the user abandonment rate had reached 12%. Mobile experience was essentially non-functional, forcing patients to use desktop computers for basic tasks like appointment scheduling.\n\nOur approach involved a complete architectural redesign. We built a new React-based frontend with a Node.js API layer, implementing secure cloud infrastructure with end-to-end encryption. We worked closely with their compliance team to ensure every component met HIPAA requirements. The new system features real-time appointment scheduling, secure messaging with healthcare providers, and seamless prescription refill requests.\n\nThe results exceeded expectations. Page load times dropped from 45 seconds to under 2 seconds - a 95% improvement. User abandonment decreased from 12% to 2.3%. Mobile usage increased from 8% to 67% of all sessions. Patient satisfaction scores improved from 2.8 to 4.7 out of 5. Most importantly, the system passed its HIPAA compliance audit with zero findings.",
  "facts": {
    "client_name": "MedTech Solutions",
    "timeframe": "8 months",
    "role": "Full-service digital partner",
    "problem": "Legacy patient portal with HIPAA compliance concerns, 45-second page loads, 12% user abandonment rate, non-functional mobile experience",
    "approach": "Complete rebuild with React frontend, Node.js API layer, secure cloud infrastructure with end-to-end encryption, HIPAA-compliant architecture",
    "outcomes": [
      "Page load time reduced from 45s to under 2s (95% improvement)",
      "User abandonment decreased from 12% to 2.3%",
      "Mobile usage increased from 8% to 67% of sessions",
      "Patient satisfaction improved from 2.8 to 4.7/5",
      "HIPAA compliance audit passed with zero findings"
    ],
    "metrics": [
      "95% faster page loads",
      "80% reduction in abandonment",
      "8x increase in mobile adoption",
      "68% improvement in satisfaction scores"
    ]
  },
  "taxonomies": {
    "capability": ["Web Development", "UX Design", "Healthcare Technology", "Cloud Infrastructure"],
    "industry": ["Healthcare", "Technology"],
    "post_tag": ["React", "Node.js", "HIPAA", "Patient Portal", "Digital Transformation"]
  },
  "assets": [
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=1200",
      "type": "image",
      "caption": "Before: Legacy patient portal interface",
      "notes": "Shows outdated UI with accessibility issues"
    },
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1551076805-e1869033e561?w=1200",
      "type": "image",
      "caption": "After: Modernized dashboard with real-time data",
      "notes": "Clean, accessible design with WCAG 2.1 compliance"
    },
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1512941937669-90a1b58e7e9c?w=800",
      "type": "image",
      "caption": "Mobile-first responsive design",
      "notes": "67% of users now access via mobile"
    },
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=1200",
      "type": "image",
      "caption": "Performance metrics dashboard",
      "notes": "Real-time monitoring and analytics"
    }
  ]
}
```

### Step 1: Generate Content Plan

**Tool**: `plan_compose_content`
**Input**: Payload above

**Expected Output Structure**:
```json
{
  "template_id": "project_template_v1",
  "post_type": "project",
  "title": "Healthcare Portal Modernization for MedTech Solutions",
  "slug": "healthcare-portal-modernization-for-medtech-solutions",
  "block_tree": [
    "// 12-15 blocks expected:",
    "// - core/heading (Overview)",
    "// - core/paragraph (intro)",
    "// - core/heading (The Challenge)",
    "// - core/paragraph (problem)",
    "// - core/heading (Our Approach)",
    "// - core/paragraph (approach)",
    "// - core/heading (Results & Outcomes)",
    "// - core/list with 5 list-items",
    "// - core/heading (Project Artifacts)",
    "// - core/image x4"
  ],
  "acf_payload": {
    "client_name": "MedTech Solutions",
    "project_timeframe": "8 months",
    "challenge_summary": "...",
    "approach_summary": "...",
    "key_outcomes": ["..."]
  },
  "taxonomy_suggestions": {
    "capability": [
      { "term_name": "Web Development", "is_new": false },
      { "term_name": "UX Design", "is_new": false },
      { "term_name": "Healthcare Technology", "is_new": true },
      { "term_name": "Cloud Infrastructure", "is_new": true }
    ],
    "industry": [
      { "term_name": "Healthcare", "is_new": false },
      { "term_name": "Technology", "is_new": false }
    ]
  },
  "media_plan": [
    { "asset_index": 0, "usage": "inline", "suggested_alt": "Before: Legacy patient portal interface" },
    { "asset_index": 1, "usage": "inline", "suggested_alt": "After: Modernized dashboard with real-time data" },
    { "asset_index": 2, "usage": "inline", "suggested_alt": "Mobile-first responsive design" },
    { "asset_index": 3, "usage": "inline", "suggested_alt": "Performance metrics dashboard" }
  ],
  "validation": {
    "is_valid": true,
    "errors": [],
    "warnings": [],
    "missing_required": []
  }
}
```

**Pass Criteria**:
- [ ] `validation.is_valid === true`
- [ ] `validation.errors.length === 0`
- [ ] `block_tree` contains only allowlisted blocks
- [ ] All 4 assets in `media_plan` with alt text
- [ ] H2 sections in correct order: Overview, The Challenge, Our Approach, Results & Outcomes, Project Artifacts

### Step 2: Dry Run Preview

**Tool**: `content_create_from_plan`
**Input**:
```json
{
  "plan": "<output from step 1>",
  "dry_run": true
}
```

**Expected Output**:
```json
{
  "would_create": {
    "post_type": "project",
    "title": "Healthcare Portal Modernization for MedTech Solutions",
    "status": "draft",
    "block_count": 12,
    "acf_field_count": 5
  },
  "taxonomy_operations": [
    { "taxonomy": "capability", "terms_to_set": ["Web Development", "UX Design", "Healthcare Technology", "Cloud Infrastructure"], "new_terms_to_create": ["Healthcare Technology", "Cloud Infrastructure"] },
    { "taxonomy": "industry", "terms_to_set": ["Healthcare", "Technology"], "new_terms_to_create": [] }
  ],
  "media_operations": [
    { "asset_index": 0, "operation": "upload", "source": "https://..." },
    { "asset_index": 1, "operation": "upload", "source": "https://..." },
    { "asset_index": 2, "operation": "upload", "source": "https://..." },
    { "asset_index": 3, "operation": "upload", "source": "https://..." }
  ],
  "validation": {
    "is_valid": true
  }
}
```

**Pass Criteria**:
- [ ] Shows correct post type and title
- [ ] Lists taxonomy operations with new term creation flagged
- [ ] Lists all media upload operations
- [ ] `validation.is_valid === true`

### Step 3: Create Draft

**Tool**: `content_create_from_plan`
**Input**:
```json
{
  "plan": "<output from step 1>",
  "dry_run": false
}
```

**Expected Output**:
```json
{
  "success": true,
  "post_id": 12345,
  "post_type": "project",
  "status": "draft",
  "wp_admin_edit_url": "https://example.com/wp-admin/post.php?post=12345&action=edit",
  "public_preview_url": "https://example.com/?p=12345&preview=true",
  "created_terms": [
    { "taxonomy": "capability", "term_id": 101, "term_name": "Healthcare Technology" },
    { "taxonomy": "capability", "term_id": 102, "term_name": "Cloud Infrastructure" }
  ],
  "attached_media": [
    { "asset_index": 0, "media_id": 501 },
    { "asset_index": 1, "media_id": 502 },
    { "asset_index": 2, "media_id": 503 },
    { "asset_index": 3, "media_id": 504 }
  ]
}
```

**Pass Criteria**:
- [ ] `success === true`
- [ ] Valid `post_id` returned
- [ ] `status === "draft"` (NOT published)
- [ ] `wp_admin_edit_url` is valid and accessible
- [ ] New terms created with IDs
- [ ] All 4 media items attached with IDs

### Step 4: WordPress Verification

Use the [WordPress Verification Protocol](#wordpress-verification-protocol) below.

**Verification Checklist for Scenario 1**:
- [ ] Block Integrity: All blocks render without warnings
- [ ] Content Structure: 5 H2 sections in correct order
- [ ] Media: 4 images visible with alt text and captions
- [ ] Taxonomy: Capabilities and Industries assigned correctly
- [ ] ACF: Fields populated in sidebar
- [ ] Status: Post is DRAFT

### Results

| Check | Expected | Actual | Pass/Fail |
|-------|----------|--------|-----------|
| Plan validation | `is_valid: true` | | |
| Block count | 12-15 blocks | | |
| Dry run preview | Shows all operations | | |
| Post created | `success: true` | | |
| Post status | draft | | |
| WP blocks render | No warnings | | |
| Media attached | 4 images | | |
| Taxonomies set | 6 terms | | |

---

## Scenario 2: Blog Article with Hero Image

**Status**: Pending Milestone 8 (Multi-Post-Type Templates)
**Post Type**: `post`
**Complexity**: Medium

> **Note**: This scenario requires the `post` template which will be implemented in Milestone 8. The input payload and expected outputs are documented here for future execution.

### Input Payload (Future)

```json
{
  "post_type": "post",
  "title": "5 Lessons We Learned Building HIPAA-Compliant Healthcare Applications",
  "intent": "thought_leadership",
  "raw_text": "After years of building healthcare applications, we've learned some hard lessons about HIPAA compliance. Here are the five most important things every development team should know before starting a healthcare project.\n\n1. Encryption isn't optional - it's the foundation. Every piece of data, at rest and in transit, must be encrypted. This includes database fields, API communications, file storage, and even logs.\n\n2. Access control is more complex than you think. Role-based access isn't enough. You need attribute-based access control, audit logging, and automatic session timeouts.\n\n3. Third-party vendors are your responsibility. Every service you integrate must be HIPAA-compliant. That cloud storage? The email service? The analytics platform? All need BAAs.\n\n4. Testing must include security testing. Penetration testing, vulnerability scanning, and compliance audits should be part of every release cycle, not annual events.\n\n5. Documentation is not optional. Every system, process, and procedure must be documented. Auditors want paper trails, and so do you when something goes wrong.",
  "facts": {
    "problem": "Healthcare development teams often underestimate HIPAA compliance requirements",
    "approach": "Share practical lessons from real-world healthcare application development",
    "outcomes": [
      "Readers understand encryption requirements",
      "Teams can plan for proper access control",
      "Organizations evaluate vendor compliance",
      "Development includes security testing",
      "Documentation practices improve"
    ]
  },
  "taxonomies": {
    "category": ["Engineering", "Healthcare"],
    "post_tag": ["HIPAA", "Security", "Healthcare Technology", "Compliance", "Best Practices"]
  },
  "assets": [
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1576091160550-2173dba999ef?w=1600",
      "type": "image",
      "caption": "Building secure healthcare applications requires careful planning",
      "notes": "Hero image for article"
    }
  ]
}
```

### Expected Template Structure (Post Template v1)

```
- Header/Title
- Hero Image
- Introduction paragraph
- Section 1: Encryption
- Section 2: Access Control
- Section 3: Third-Party Vendors
- Section 4: Security Testing
- Section 5: Documentation
- Conclusion/CTA
```

### Pass Criteria (Future)
- [ ] Article template applied correctly
- [ ] Hero image set as featured image
- [ ] 5 numbered sections with H3 headings
- [ ] Categories and tags assigned
- [ ] SEO metadata generated (if M7 complete)

---

## Scenario 3: Landing Page with CTA and Proof Section

**Status**: Pending Milestone 8 (Multi-Post-Type Templates)
**Post Type**: `page`
**Complexity**: High (layout blocks)

> **Note**: This scenario requires the `page` template which will be implemented in Milestone 8. The input payload and expected outputs are documented here for future execution.

### Input Payload (Future)

```json
{
  "post_type": "page",
  "title": "Enterprise Healthcare Solutions",
  "intent": "landing",
  "raw_text": "Transform your healthcare organization with modern, secure, HIPAA-compliant digital solutions. We help healthcare providers, payers, and life sciences companies build the technology infrastructure they need to deliver better patient outcomes.\n\nOur clients include regional health systems, specialty clinics, pharmaceutical companies, and health insurance providers. We've helped them reduce operational costs by an average of 35%, improve patient satisfaction scores by 40%, and achieve 100% HIPAA compliance audit pass rates.\n\nReady to modernize your healthcare technology? Schedule a consultation with our healthcare technology experts to discuss your specific needs and challenges.",
  "facts": {
    "problem": "Healthcare organizations need modern, compliant technology solutions",
    "approach": "Full-service digital transformation with healthcare expertise",
    "outcomes": [
      "35% average reduction in operational costs",
      "40% improvement in patient satisfaction",
      "100% HIPAA compliance audit pass rate"
    ]
  },
  "taxonomies": {
    "page_category": ["Services", "Healthcare"]
  },
  "assets": [
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=1600",
      "type": "image",
      "caption": "Modern healthcare technology solutions",
      "notes": "Hero section background"
    },
    {
      "source": "url",
      "source_value": "https://images.unsplash.com/photo-1551076805-e1869033e561?w=400",
      "type": "image",
      "caption": "Client success story",
      "notes": "Proof section testimonial"
    }
  ]
}
```

### Expected Template Structure (Page Template v1)

```
- Hero Section (full-width with background image)
  - Headline
  - Subheadline
  - CTA Button
- Value Proposition Section
  - 3-column benefits layout
- Proof Section
  - Metrics/stats
  - Testimonial quote
- CTA Section
  - Final call to action
  - Contact button
```

### Pass Criteria (Future)
- [ ] Landing page template applied
- [ ] Hero section with CTA button
- [ ] Proof section with metrics
- [ ] Multiple layout blocks (columns, group)
- [ ] Featured image set

---

## WordPress Verification Protocol

Use this checklist after any content creation to verify the draft is correct.

### 1. Block Integrity Check

Open the post in WordPress Gutenberg editor.

| Check | How to Verify | Pass/Fail |
|-------|---------------|-----------|
| No "unexpected content" warnings | Look for red block warnings | |
| All blocks render visually | Blocks show content, not code | |
| Block toolbar accessible | Click each block, toolbar appears | |
| Block inspector shows attributes | Select block, check sidebar | |

**Console Check**:
1. Open browser developer tools (F12)
2. Go to Console tab
3. Look for block-related errors
4. Should see no red errors related to blocks

### 2. Content Structure Check

| Check | How to Verify | Pass/Fail |
|-------|---------------|-----------|
| H2 headings in order | Verify heading hierarchy | |
| Paragraphs have content | No empty paragraphs | |
| Lists render correctly | Bullet points visible | |
| Images display | Images show or show placeholder | |

**Heading Order for Project Case Study**:
1. Overview
2. The Challenge
3. Our Approach
4. Results & Outcomes
5. Project Artifacts (if assets provided)

### 3. Media Check

| Check | How to Verify | Pass/Fail |
|-------|---------------|-----------|
| Featured image set | Visible in Featured Image panel | |
| Inline images display | Images render in content | |
| Alt text present | Click image, check alt in sidebar | |
| Captions display | Caption visible below image | |
| Media Library entries | Images appear in Media Library | |

### 4. Taxonomy Check

| Check | How to Verify | Pass/Fail |
|-------|---------------|-----------|
| Categories assigned | Check Categories panel | |
| Tags applied | Check Tags panel | |
| Custom taxonomies | Check Capabilities, Industry, etc. | |
| No duplicate terms | Terms not created twice | |

### 5. ACF Fields Check (if applicable)

| Check | How to Verify | Pass/Fail |
|-------|---------------|-----------|
| Field group visible | ACF sidebar or metabox appears | |
| Fields populated | Values present in fields | |
| Field validation passes | No red field errors | |

### 6. Status Check

| Check | How to Verify | Pass/Fail |
|-------|---------------|-----------|
| Status is "Draft" | Check Publish panel | |
| Not "Published" | No public URL active | |
| Preview works | Click Preview button | |
| Edit URL valid | URL in browser matches expected | |

---

## Execution Log

Record test execution results here.

### Test Run: [DATE]

**Environment**:
- MCP Server: `https://sl-mcp.southleft.com`
- WordPress Site: `[URL]`
- Tester: `[Name]`

#### Scenario 1 Results

| Step | Status | Notes |
|------|--------|-------|
| plan_compose_content | | |
| content_create_from_plan (dry_run) | | |
| content_create_from_plan (execute) | | |
| WordPress verification | | |

**Post ID**:
**Edit URL**:
**Issues Found**:

#### Overall Result

- [ ] **PASS** - All scenarios produce valid drafts with no block corruption
- [ ] **FAIL** - Issues identified (see notes)

---

## Appendix: Block Allowlist Reference

For Milestone 4, only these blocks should appear in generated content:

**Content Blocks**:
- `core/heading`
- `core/paragraph`
- `core/list`
- `core/list-item`
- `core/quote`

**Media Blocks**:
- `core/image`
- `core/gallery`
- `core/video`

**Layout Blocks**:
- `core/group`
- `core/columns`
- `core/column`
- `core/separator`

**ACF Blocks**:
- Any block prefixed with `acf/`

If any other blocks appear, this is a test failure.
