# Error Message Reference

Complete reference of error codes, causes, and recovery steps for the Southleft WordPress MCP.

---

## HTTP Status Codes

### 401 Unauthorized

**Message**: "Unauthorized" or "Session not found"

**Cause**:
- OAuth session has expired
- Session was invalidated
- Credentials were revoked in WordPress

**Recovery**:
1. Re-authenticate through Claude Desktop settings
2. If using direct API access, reconnect via `/connect`
3. Verify WordPress App Password is still valid

---

### 403 Forbidden

**Message**: "Guardrail violation: [action]"

**Codes**:
| Code | Message | Cause | Recovery |
|------|---------|-------|----------|
| `GUARDRAIL_BULK_DELETE` | Bulk delete operations are not allowed | Attempted to delete multiple items at once | Delete items one at a time |
| `GUARDRAIL_PERMANENT_DELETE` | Permanent deletion requires explicit confirmation | Tried to permanently delete without force flag | Add `force: true` to the request |
| `GUARDRAIL_PUBLISH_WITH_ERRORS` | Cannot publish content with validation errors | Tried to publish content that has validation errors | Fix validation errors first, then publish |
| `GUARDRAIL_PUBLISH_WITHOUT_REVIEW` | Publishing requires explicit status change | Attempted auto-publish during create/update | Use `content_set_status` to publish explicitly |

---

### 429 Too Many Requests

**Message**: "Rate limit exceeded"

**Headers**:
- `Retry-After`: Seconds until you can retry
- `X-RateLimit-Remaining-Minute`: Requests remaining in current minute
- `X-RateLimit-Remaining-Hour`: Requests remaining in current hour

**Cause**:
- Exceeded 60 requests per minute, or
- Exceeded 500 requests per hour

**Recovery**:
1. Wait for the time specified in `Retry-After` header
2. If you need higher limits, configure `RATE_LIMIT_PER_MINUTE` and `RATE_LIMIT_PER_HOUR` environment variables
3. Batch operations more efficiently to reduce request count

---

### 500 Internal Server Error

**Message**: Varies

**Cause**:
- Unexpected server error
- WordPress API error
- Network failure to WordPress site

**Recovery**:
1. Check WordPress site is accessible
2. Verify WordPress credentials are correct
3. Check Cloudflare Worker logs for details
4. If persistent, check Worker deployment status

---

## Validation Errors

Validation errors appear in the `validation.errors` array of planner responses.

### Content Validation

| Error | Cause | Fix |
|-------|-------|-----|
| `Missing required field: title` | No title provided | Add a `title` field to your input |
| `Post type not found: [type]` | Unknown post type | Use valid post type: `project`, `post`, or `page` |
| `Invalid intent for post type` | Intent doesn't match post type | Use matching intent (see table below) |
| `Block not in allowlist: [block]` | Attempted to use unsupported block | Use only supported blocks for the template |

### Intent/Post Type Mapping

| Post Type | Valid Intents |
|-----------|---------------|
| `project` | `case_study`, `announcement`, `thought_leadership` |
| `post` | `how_to`, `opinion`, `news`, `tutorial` |
| `page` | `landing`, `about`, `contact`, `services` |

### Taxonomy Validation

| Error | Cause | Fix |
|-------|-------|-----|
| `Taxonomy not found: [name]` | Taxonomy doesn't exist | Check taxonomy spelling or create it in WordPress |
| `Term not found: [term]` | Term doesn't exist in taxonomy | Create term with `taxonomy_create_term` or check spelling |
| `Ambiguous term match: [term]` | Multiple similar terms exist | Specify exact `term_id` instead of name |

### Media Validation

| Error | Cause | Fix |
|-------|-------|-----|
| `Invalid asset source` | Unrecognized source type | Use `url`, `mcp-client-upload`, or `wp-media-id` |
| `Media not found: [id]` | Referenced media ID doesn't exist | Upload media first or verify correct ID |
| `Failed to upload: [reason]` | Upload failed | Check file size, format, and WordPress media settings |

### ACF Validation

| Error | Cause | Fix |
|-------|-------|-----|
| `Required ACF field missing: [field]` | ACF field is required but not provided | Add the field to `acf_payload` or `facts` |
| `Invalid field type for: [field]` | Wrong data type for ACF field | Match the expected type (text, number, array, etc.) |
| `ACF group not found: [group]` | Referenced field group doesn't exist | Verify ACF field group is configured in WordPress |

---

## Validation Warnings

Warnings appear in `validation.warnings` and don't prevent creation but indicate potential issues.

### SEO Warnings

| Warning | Cause | Recommendation |
|---------|-------|----------------|
| `SEO title too long (X chars, max 60)` | Meta title exceeds recommended length | Shorten title to 60 characters or less |
| `SEO description too long (X chars, max 160)` | Meta description exceeds recommended length | Shorten description to 160 characters or less |
| `No OG image available` | No suitable image for social sharing | Add at least one image to the content |
| `Yoast SEO not detected` | Yoast plugin not installed | Install Yoast SEO or ignore if using different SEO plugin |

### Media Warnings

| Warning | Cause | Recommendation |
|---------|-------|----------------|
| `Missing alt text for asset [index]` | Image lacks alt text | Add alt text for accessibility |
| `Missing caption for asset [index]` | Image lacks caption | Add caption for context (optional) |
| `Large file size: [size]` | Image may be too large | Consider optimizing before upload |

### Taxonomy Warnings

| Warning | Cause | Recommendation |
|---------|-------|----------------|
| `Near-duplicate term: "[new]" similar to "[existing]"` | Similar term already exists | Consider using existing term to avoid duplicates |
| `Creating new term: [term]` | Term will be created if it doesn't exist | Verify this is intentional, not a typo |
| `Permissive taxonomy: [name]` | Taxonomy allows new terms easily | Double-check term names for accuracy |

### Content Warnings

| Warning | Cause | Recommendation |
|---------|-------|----------------|
| `Short content in section: [section]` | Section has minimal content | Expand section or remove if unnecessary |
| `No outcomes/metrics provided` | Case study lacks measurable results | Add specific metrics for stronger case study |
| `Missing call to action` | Landing page lacks CTA | Add clear CTA for conversion |

---

## Tool-Specific Errors

### plan_compose_content

| Error | Cause | Fix |
|-------|-------|-----|
| `raw_text or facts required` | Neither text nor facts provided | Provide at least one: `raw_text` or `facts` object |
| `Unsupported post type` | Post type not in supported list | Use `project`, `post`, or `page` |

### content_create_from_plan

| Error | Cause | Fix |
|-------|-------|-----|
| `Invalid plan format` | Plan object is malformed | Regenerate plan with `plan_compose_content` |
| `Plan validation failed` | Plan has unresolved errors | Fix errors shown in plan's `validation.errors` |

### content_create_post / content_update_post

| Error | Cause | Fix |
|-------|-------|-----|
| `Post not found: [id]` | Post ID doesn't exist | Verify correct post ID |
| `Cannot edit post: insufficient permissions` | User lacks edit capability | Check WordPress user role permissions |
| `Invalid block content` | Gutenberg block markup invalid | Validate block HTML syntax |

### content_delete_post

| Error | Cause | Fix |
|-------|-------|-----|
| `Post not found: [id]` | Post ID doesn't exist | Verify correct post ID |
| `Post already in trash` | Post is already trashed | Use `force: true` to permanently delete |

### content_set_status

| Error | Cause | Fix |
|-------|-------|-----|
| `Invalid status: [status]` | Status not recognized | Use: `draft`, `publish`, `pending`, `private`, `trash` |
| `Cannot publish: validation errors` | Post has unresolved errors | Fix validation errors before publishing |

### media_upload

| Error | Cause | Fix |
|-------|-------|-----|
| `File too large` | File exceeds WordPress limit | Reduce file size or increase WP upload limit |
| `Invalid file type` | File type not allowed | Use supported types (jpg, png, gif, webp, pdf, etc.) |
| `Upload failed: [reason]` | Generic upload failure | Check WordPress media settings |

### taxonomy_create_term

| Error | Cause | Fix |
|-------|-------|-----|
| `Term already exists: [term]` | Duplicate term | Use existing term instead |
| `Invalid parent: [id]` | Parent term doesn't exist | Verify parent term ID |

### taxonomy_set_terms

| Error | Cause | Fix |
|-------|-------|-----|
| `Post not found: [id]` | Post doesn't exist | Verify post ID |
| `Term not found: [term]` | Term doesn't exist | Create term first or check spelling |
| `Taxonomy not registered for post type` | Post type doesn't support this taxonomy | Check post type taxonomy configuration |

---

## Debugging Tips

### Check dry_run First
Always use `dry_run: true` (the default) to preview operations before executing:
```
"Show me what will happen before making changes"
```

### Examine Full Error Response
Error responses include additional context:
```json
{
  "error": "Guardrail violation",
  "code": "GUARDRAIL_PERMANENT_DELETE",
  "message": "Permanent deletion requires explicit confirmation.",
  "suggestion": "Set force: true to permanently delete, or use trash to safely remove."
}
```

### Check Audit Logs
For persistent issues, audit logs can help identify patterns:
- Session-based: Check if errors correlate with specific sessions
- Action-based: Check if specific action types fail consistently
- Resource-based: Check if certain resources have recurring issues

### WordPress-Side Checks
If MCP errors persist:
1. Test WordPress REST API directly: `curl https://your-site.com/wp-json/wp/v2/posts`
2. Verify App Password works: Test with basic curl authentication
3. Check WordPress error logs for server-side issues
4. Verify user role has required capabilities
