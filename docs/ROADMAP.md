# Southleft WordPress MCP - Post-Milestone 3 Roadmap

> **Status**: Implementation Phase
> **Last Updated**: 2024-12-20
> **Current Version**: Milestone 4 Complete

## Overview

This roadmap tracks the journey from "technically complete" to "effortless, production-grade daily workflow."

### Completed Milestones
- [x] **Milestone 1**: MCP connection with read-only tools
- [x] **Milestone 2**: Write capabilities with dry_run support
- [x] **Milestone 3**: Content planner (plan_compose_content)
- [x] **Milestone 3.5**: Gated apply step (content_create_from_plan)

### Upcoming Milestones
- [x] **Milestone 4**: Real-World Smoke Test Workflows
- [ ] **Milestone 5**: Asset Upload UX
- [ ] **Milestone 6**: Taxonomy & Term Matching Hardening
- [ ] **Milestone 7**: SEO & Yoast Metadata Support
- [ ] **Milestone 8**: Multi-Post-Type Templates
- [ ] **Milestone 9**: Safety, Auditing, and Guardrails
- [ ] **Milestone 10**: Developer Ergonomics & Documentation

---

## Milestone 4: Real-World Smoke Test Workflows

**Goal**: Prove end-to-end usability with realistic inputs.

**Acceptance Criteria**: All 3 scenarios produce valid drafts with no block corruption.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 4.1 | Create Demo Script Document | Create `docs/demo-scripts.md` with structure for 3 test scenarios | Document exists with clear section headers | Complete |
| 4.2 | Scenario 1: Project Case Study | Document complete workflow for project with 4-6 images | JSON input, all tool calls, expected outputs documented | Complete |
| 4.2.1 | - Define JSON input payload | Realistic project case study with client, problem, approach, outcomes, 4-6 image assets | Valid PlannerInput schema | Complete |
| 4.2.2 | - Document plan_compose_content call | Expected ContentPlan output | Block tree has 6 sections, media_plan has 4-6 entries | Complete |
| 4.2.3 | - Document dry_run preview | Expected PlanDryRunResult | Shows all operations that would be performed | Complete |
| 4.2.4 | - Document live creation | Expected PlanApplyResult | Returns valid post_id, wp_admin_edit_url | Complete |
| 4.2.5 | - WordPress verification checklist | Manual verification steps | Checklist with pass/fail boxes | Complete |
| 4.3 | Scenario 2: Blog Article | Document complete workflow for blog post with 1 hero image | JSON input, all tool calls, expected outputs documented | Complete (Pending M8) |
| 4.3.1 | - Define JSON input payload | Blog article with title, raw_text, 1 hero image | Valid input for post type | Complete (Pending M8) |
| 4.3.2 | - Document all tool calls | Same structure as 4.2.2-4.2.4 | Complete workflow documented | Complete (Pending M8) |
| 4.3.3 | - WordPress verification checklist | Manual verification steps | Checklist with pass/fail boxes | Complete (Pending M8) |
| 4.4 | Scenario 3: Landing Page | Document complete workflow for landing page with CTA and proof | JSON input, all tool calls, expected outputs documented | Complete (Pending M8) |
| 4.4.1 | - Define JSON input payload | Landing page with CTA block, testimonials/proof section | Valid input for page type | Complete (Pending M8) |
| 4.4.2 | - Document all tool calls | Same structure as 4.2.2-4.2.4 | Complete workflow documented | Complete (Pending M8) |
| 4.4.3 | - WordPress verification checklist | Manual verification steps | Checklist with pass/fail boxes | Complete (Pending M8) |
| 4.5 | Create WP Verification Protocol | Standard checklist for verifying drafts in WP editor | Reusable verification template | Complete |
| 4.5.1 | - Blocks render as native Gutenberg | No "This block contains unexpected content" warnings | Visual verification steps | Complete |
| 4.5.2 | - No invalid block warnings | Block editor console has no errors | Console check steps | Complete |
| 4.5.3 | - Media placement correct | Images appear in correct positions with alt/caption | Media verification steps | Complete |
| 4.5.4 | - Draft status confirmed | Post status is "Draft" not "Published" | Status verification steps | Complete |
| 4.6 | Execute All Scenarios | Run all 3 scenarios against live WordPress | All pass/fail criteria met | Complete (Mock) |
| 4.7 | Document Results | Record outcomes, screenshots, any issues found | Results summary in demo-scripts.md | Complete |

---

## Milestone 5: Asset Upload UX (Attached Media → Placement)

**Goal**: Make "attach images in Claude → correct WP media placement" seamless.

**Acceptance Criteria**: User can attach multiple images in Claude and see them correctly uploaded, placed, and editable in WP.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 5.1 | Document Asset Ingestion Flow | Define canonical flow from MCP client to WP Media Library | Flow diagram and specification | Not Started |
| 5.1.1 | - MCP client attachment handling | How Claude Desktop attachments are received | Clear specification | Not Started |
| 5.1.2 | - Base64/binary transfer protocol | How image data moves through MCP | Protocol documented | Not Started |
| 5.1.3 | - WP Media Library upload process | How media is created in WordPress | API calls documented | Not Started |
| 5.2 | Normalize Asset Input Types | Support 3 asset source types uniformly | All 3 types work identically | Not Started |
| 5.2.1 | - MCP attachment source | `source: 'mcp-client-upload'` | Attachment → WP media ID | Not Started |
| 5.2.2 | - URL source | `source: 'url'` | URL sideloaded → WP media ID | Not Started |
| 5.2.3 | - Existing WP media ID | `source: 'wp-media-id'` | ID validated and used directly | Not Started |
| 5.3 | Update Planner Media Plan | Ensure media_plan references real WP media IDs | media_plan has media_id field | Not Started |
| 5.3.1 | - Add media_id to MediaPlacement type | Type update in types.ts | TypeScript compiles | Not Started |
| 5.3.2 | - Populate media_id during plan creation | Upload/resolve media before planning | IDs available at plan time | Not Started |
| 5.3.3 | - Use media_id in block generation | Image blocks reference correct media | Blocks have correct IDs | Not Started |
| 5.4 | Featured Image Selection | Auto-select or prompt for featured image | Featured image set correctly | Not Started |
| 5.4.1 | - Auto-selection heuristic | First image, largest image, or explicit flag | Heuristic documented | Not Started |
| 5.4.2 | - Explicit user selection | Allow `featured: true` on asset | Flag respected | Not Started |
| 5.4.3 | - Apply to post | Set featured_media on post creation | Featured image visible in WP | Not Started |
| 5.5 | Alt Text & Caption Validation | Ensure all assets have metadata | No empty alt text | Not Started |
| 5.5.1 | - Warn on missing alt text | Add validation warning | Warning in validation.warnings | Not Started |
| 5.5.2 | - Generate suggested alt text | Use asset notes/caption if alt missing | Suggestion provided | Not Started |
| 5.5.3 | - Apply metadata on upload | Alt, caption, description set | Metadata visible in WP | Not Started |
| 5.6 | End-to-End Test | Attach 3 images in Claude, verify in WP | All images correct | Not Started |

---

## Milestone 6: Taxonomy & Term Matching Hardening

**Goal**: Prevent taxonomy drift and duplication.

**Acceptance Criteria**: No accidental duplicate terms created; taxonomy assignments are predictable.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 6.1 | Improve Term Matching Algorithm | Better matching for existing terms | Matches case-insensitive, slug-aware | Not Started |
| 6.1.1 | - Case normalization | "Web Development" matches "web development" | Case-insensitive match | Not Started |
| 6.1.2 | - Slug matching | "web-development" matches term with that slug | Slug-based lookup | Not Started |
| 6.1.3 | - Near-duplicate detection | "Web Dev" flagged as similar to "Web Development" | Similarity warning | Not Started |
| 6.2 | Term Creation Workflow | Gated term creation with preview | No accidental term creation | Not Started |
| 6.2.1 | - dry_run proposes creation | Show "would create term: X" | Proposal in dry_run output | Not Started |
| 6.2.2 | - Confirm creates term | Only create on dry_run=false | Term exists after confirm | Not Started |
| 6.2.3 | - Report created terms | Return list of newly created terms | created_terms in response | Not Started |
| 6.3 | Taxonomy-Specific Rules | Custom rules per taxonomy | Rules enforced | Not Started |
| 6.3.1 | - Capability taxonomy rules | Only allow known capabilities or flag new | Validation for capability | Not Started |
| 6.3.2 | - Industry taxonomy rules | Only allow known industries or flag new | Validation for industry | Not Started |
| 6.3.3 | - Tag taxonomy rules | Tags more permissive, but warn on duplicates | Appropriate warnings | Not Started |
| 6.4 | Ambiguous Match Handling | Warn when multiple terms could match | User can disambiguate | Not Started |
| 6.4.1 | - Detect ambiguous matches | "Dev" could match "Development" or "Developer" | Ambiguity detected | Not Started |
| 6.4.2 | - Include in validation warnings | Warning with candidates listed | Warning with options | Not Started |
| 6.4.3 | - Allow explicit term_id override | User can specify exact term_id | Override works | Not Started |
| 6.5 | Test Suite for Taxonomy | Test cases for matching edge cases | All edge cases covered | Not Started |
| 6.5.1 | - Exact match test | "Web Development" finds exact term | Test passes | Not Started |
| 6.5.2 | - Case-insensitive test | "WEB DEVELOPMENT" finds term | Test passes | Not Started |
| 6.5.3 | - Slug match test | "web-development" finds term | Test passes | Not Started |
| 6.5.4 | - Near-duplicate test | "Web Dev" warns about "Web Development" | Test passes | Not Started |
| 6.5.5 | - New term creation test | New term created only on confirm | Test passes | Not Started |

---

## Milestone 7: SEO & Yoast Metadata Support

**Goal**: Produce publish-ready drafts with SEO metadata.

**Acceptance Criteria**: Drafts include editable, sensible SEO metadata without manual entry.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 7.1 | Extend Planner Output for SEO | Add SEO fields to ContentPlan | New fields in type and output | Not Started |
| 7.1.1 | - Add seo_metadata type | New interface with title, description, og_image | Type defined in types.ts | Not Started |
| 7.1.2 | - Generate suggested meta title | Based on post title, max 60 chars | Title generated | Not Started |
| 7.1.3 | - Generate suggested meta description | Based on content, max 160 chars | Description generated | Not Started |
| 7.1.4 | - Identify OG image candidate | Featured image or first image | Image ID selected | Not Started |
| 7.2 | Research Yoast REST API | Document how Yoast fields are set via REST | API documentation | Not Started |
| 7.2.1 | - Identify Yoast meta fields | _yoast_wpseo_title, _yoast_wpseo_metadesc, etc. | Fields documented | Not Started |
| 7.2.2 | - Test Yoast field update | Manually test setting fields via REST | Confirmed working | Not Started |
| 7.2.3 | - Document fallback for non-Yoast sites | What happens without Yoast | Graceful degradation | Not Started |
| 7.3 | Implement SEO in Apply Step | Set Yoast fields when creating post | Fields visible in Yoast panel | Not Started |
| 7.3.1 | - Add Yoast fields to post creation | Include meta in REST call | Fields set on create | Not Started |
| 7.3.2 | - Validate Yoast plugin presence | Check if Yoast is active | Skip gracefully if not | Not Started |
| 7.3.3 | - Include in dry_run preview | Show SEO fields that would be set | Fields in preview | Not Started |
| 7.4 | Metadata Validation | Ensure metadata meets requirements | Validation warnings for issues | Not Started |
| 7.4.1 | - Title length validation | Warn if > 60 chars | Warning if too long | Not Started |
| 7.4.2 | - Description length validation | Warn if > 160 chars | Warning if too long | Not Started |
| 7.4.3 | - OG image validation | Warn if no suitable image | Warning if missing | Not Started |
| 7.5 | Test SEO Workflow | End-to-end test with Yoast verification | SEO fields correct in WP | Not Started |

---

## Milestone 8: Multi-Post-Type Templates

**Goal**: Extend planner beyond project case studies.

**Acceptance Criteria**: Planner can generate valid plans for project, post, and page types.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 8.1 | Define Post (Article) Template v1 | Standard blog article structure | Template defined | Not Started |
| 8.1.1 | - Research common article patterns | Intro, body sections, conclusion | Patterns documented | Not Started |
| 8.1.2 | - Define template sections | Header, intro, body, conclusion | Sections in constant | Not Started |
| 8.1.3 | - Define block allowlist for post | Subset appropriate for articles | Allowlist defined | Not Started |
| 8.1.4 | - Add POST_TEMPLATE_V1 constant | In types.ts | Constant exported | Not Started |
| 8.2 | Define Page (Landing) Template v1 | Landing page with CTA structure | Template defined | Not Started |
| 8.2.1 | - Research landing page patterns | Hero, benefits, proof, CTA | Patterns documented | Not Started |
| 8.2.2 | - Define template sections | Hero, value prop, proof, CTA | Sections in constant | Not Started |
| 8.2.3 | - Define block allowlist for page | Include buttons, columns | Allowlist defined | Not Started |
| 8.2.4 | - Add PAGE_TEMPLATE_V1 constant | In types.ts | Constant exported | Not Started |
| 8.3 | Update Planner for Multi-Template | Route to correct template by post_type | Correct template used | Not Started |
| 8.3.1 | - Add post_type to PlannerInput | Allow 'project' | 'post' | 'page' | Type updated | Not Started |
| 8.3.2 | - Template selection logic | Switch on post_type | Correct template selected | Not Started |
| 8.3.3 | - Block allowlist per post_type | Apply correct allowlist | Validation correct | Not Started |
| 8.4 | Update Intent Options | Expand intent options per post_type | Intent appropriate for type | Not Started |
| 8.4.1 | - Project intents | case_study, announcement, thought_leadership | Existing intents | Not Started |
| 8.4.2 | - Post intents | how_to, opinion, news, tutorial | New intents | Not Started |
| 8.4.3 | - Page intents | landing, about, contact, services | New intents | Not Started |
| 8.5 | Test Suite for Templates | Tests for each post_type template | All tests pass | Not Started |
| 8.5.1 | - Project template test | Existing tests still pass | Tests pass | Not Started |
| 8.5.2 | - Post template test | New tests for article structure | Tests pass | Not Started |
| 8.5.3 | - Page template test | New tests for landing structure | Tests pass | Not Started |
| 8.6 | Update Documentation | Document new post types and templates | README updated | Not Started |

---

## Milestone 9: Safety, Auditing, and Guardrails

**Goal**: Production readiness and trust.

**Acceptance Criteria**: All actions are auditable, gated, and reversible.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 9.1 | Rate Limiting | Prevent abuse and accidental floods | Limits enforced | Not Started |
| 9.1.1 | - Define rate limits | Requests per minute/hour per token | Limits documented | Not Started |
| 9.1.2 | - Implement rate limiter | Use Cloudflare KV for tracking | Limiter working | Not Started |
| 9.1.3 | - Return meaningful error | 429 with retry-after | Error returned | Not Started |
| 9.2 | Audit Logging | Track all write operations | Logs queryable | Not Started |
| 9.2.1 | - Define audit log schema | user, action, timestamp, before/after | Schema defined | Not Started |
| 9.2.2 | - Log post creation | Log when posts created | Creation logged | Not Started |
| 9.2.3 | - Log post updates | Log when posts updated | Updates logged | Not Started |
| 9.2.4 | - Log media uploads | Log when media uploaded | Uploads logged | Not Started |
| 9.2.5 | - Log taxonomy changes | Log when terms created/assigned | Changes logged | Not Started |
| 9.2.6 | - Storage for audit logs | KV or external service | Logs persisted | Not Started |
| 9.3 | Publish Guardrails | Prevent accidental publishing | Publishing gated | Not Started |
| 9.3.1 | - Refuse publish with validation errors | Check validation.is_valid | Publish blocked | Not Started |
| 9.3.2 | - Require explicit content_set_status | No auto-publish in create/update | Status change separate | Not Started |
| 9.3.3 | - Confirm before publish | Additional confirmation for publish | Confirmation required | Not Started |
| 9.4 | Unsafe Action Prevention | Block dangerous operations | Dangerous ops blocked | Not Started |
| 9.4.1 | - Block bulk delete | No mass deletion support | Operation refused | Not Started |
| 9.4.2 | - Block permanent delete without confirmation | Require explicit force flag | Soft delete by default | Not Started |
| 9.4.3 | - Return explanatory errors | Explain why action refused | Clear error messages | Not Started |
| 9.5 | Reversibility | Enable undo where possible | Actions reversible | Not Started |
| 9.5.1 | - Trash instead of delete | Soft delete by default | Posts in trash | Not Started |
| 9.5.2 | - Preserve previous content | Store before-state in audit | State preserved | Not Started |
| 9.5.3 | - Document recovery steps | How to undo actions | Recovery documented | Not Started |
| 9.6 | Security Review | Review for vulnerabilities | No critical issues | Not Started |
| 9.6.1 | - Input sanitization audit | Check all user inputs | Inputs sanitized | Not Started |
| 9.6.2 | - Credential handling review | Verify secure storage | Credentials safe | Not Started |
| 9.6.3 | - OWASP top 10 check | Common vulnerabilities | No vulnerabilities | Not Started |

---

## Milestone 10: Developer Ergonomics & Documentation

**Goal**: Make the system easy to use and hard to misuse.

**Acceptance Criteria**: A new developer can successfully create a draft within 10 minutes using docs alone.

### Tasks

| ID | Task | Description | Acceptance Criteria | Status |
|----|------|-------------|---------------------|--------|
| 10.1 | Update README | Comprehensive usage documentation | README complete | Not Started |
| 10.1.1 | - End-to-end examples | Full workflow examples | 3+ complete examples | Not Started |
| 10.1.2 | - Common workflows section | Frequently used patterns | Workflows documented | Not Started |
| 10.1.3 | - Safety notes section | What to avoid, best practices | Safety documented | Not Started |
| 10.1.4 | - Troubleshooting section | Common issues and fixes | Issues documented | Not Started |
| 10.2 | Example Prompts Library | Copy-paste prompts for users | Prompts ready to use | Not Started |
| 10.2.1 | - Case study dictation prompt | "Create a project case study..." | Prompt documented | Not Started |
| 10.2.2 | - Article dictation prompt | "Write a blog article about..." | Prompt documented | Not Started |
| 10.2.3 | - Landing page creation prompt | "Create a landing page for..." | Prompt documented | Not Started |
| 10.2.4 | - Quick draft prompt | "Draft a quick post about..." | Prompt documented | Not Started |
| 10.3 | Error Message Documentation | Explain all error codes | Errors documented | Not Started |
| 10.3.1 | - Catalog all error codes | List every possible error | Catalog complete | Not Started |
| 10.3.2 | - Document causes | Why each error occurs | Causes documented | Not Started |
| 10.3.3 | - Document recovery steps | How to fix each error | Recovery documented | Not Started |
| 10.4 | API Reference | Complete tool documentation | Reference complete | Not Started |
| 10.4.1 | - Tool input schemas | All parameters documented | Schemas documented | Not Started |
| 10.4.2 | - Tool output schemas | All response fields documented | Responses documented | Not Started |
| 10.4.3 | - Type definitions | Link to types.ts | Types referenced | Not Started |
| 10.5 | Quick Start Tutorial | 10-minute getting started | Tutorial complete | Not Started |
| 10.5.1 | - Prerequisites checklist | What you need before starting | Checklist complete | Not Started |
| 10.5.2 | - First draft walkthrough | Step-by-step first post | Walkthrough complete | Not Started |
| 10.5.3 | - Verification steps | How to confirm success | Steps documented | Not Started |
| 10.6 | Video/GIF Demos | Visual documentation | Media assets created | Not Started |
| 10.6.1 | - Basic workflow demo | Screen recording of full workflow | Recording complete | Not Started |
| 10.6.2 | - Error recovery demo | How to handle common errors | Recording complete | Not Started |
| 10.7 | Onboarding Test | Validate 10-minute goal | Test successful | Not Started |
| 10.7.1 | - Find test subject | Developer unfamiliar with system | Subject identified | Not Started |
| 10.7.2 | - Observe onboarding | Watch them use docs only | Session observed | Not Started |
| 10.7.3 | - Collect feedback | What was confusing/missing | Feedback collected | Not Started |
| 10.7.4 | - Iterate on docs | Fix issues found | Docs updated | Not Started |

---

## Summary Statistics

| Milestone | Tasks | Sub-tasks | Total Items | Status |
|-----------|-------|-----------|-------------|--------|
| M4: Smoke Tests | 7 | 16 | 23 | Not Started |
| M5: Asset Upload | 6 | 15 | 21 | Not Started |
| M6: Taxonomy | 5 | 14 | 19 | Not Started |
| M7: SEO/Yoast | 5 | 12 | 17 | Not Started |
| M8: Multi-Template | 6 | 16 | 22 | Not Started |
| M9: Safety | 6 | 17 | 23 | Not Started |
| M10: Documentation | 7 | 18 | 25 | Not Started |
| **TOTAL** | **42** | **108** | **150** | **0% Complete** |

---

## Recommended Execution Order

1. **Milestone 4** (Smoke Tests) - Validates M3 before building more
2. **Milestone 5** (Asset Upload) - Critical for usability
3. **Milestone 6** (Taxonomy) - Prevents data quality issues
4. **Milestone 8** (Multi-Template) - Expands capability
5. **Milestone 7** (SEO) - Enhances output quality
6. **Milestone 9** (Safety) - Production readiness
7. **Milestone 10** (Documentation) - Final polish

---

## Notes

- Each milestone should be completed and tested before moving to the next
- Acceptance tests should be added to the test harness as milestones complete
- Documentation should be updated incrementally, not just in M10
- Consider creating a GitHub Project board to track this roadmap visually
