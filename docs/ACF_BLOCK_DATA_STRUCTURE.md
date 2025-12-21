# ACF Block Data Structure Requirements

## Overview

This document captures the critical technical requirements for ACF (Advanced Custom Fields) Gutenberg blocks to render correctly in WordPress. The MCP's `plan_compose_content` and `content_create_from_plan` tools must generate block data that follows these patterns exactly.

## The Problem

ACF blocks require a specific data structure that differs significantly from standard Gutenberg blocks. When block data uses simplified field names, the blocks render as empty HTML shells with no content displayed.

### Broken Example (DO NOT USE)
```json
{
  "name": "acf/split-media-content",
  "data": {
    "split_media_content_media": 3257,
    "split_media_content_media_position": "left",
    "split_media_content_content": "<h2>Title</h2><p>Content</p>"
  }
}
```

### Working Example (REQUIRED FORMAT)
```json
{
  "name": "acf/split-media-content",
  "data": {
    "split_media_content_heading": "",
    "_split_media_content_heading": "field_6389e43456004",
    "split_media_content_groups_0_split_media_content_kicker": "Phase 1",
    "_split_media_content_groups_0_split_media_content_kicker": "field_638a003eaf0fa",
    "split_media_content_groups_0_split_media_content_content_editor": "<h2>Title</h2>\r\n<p>Content</p>",
    "_split_media_content_groups_0_split_media_content_content_editor": "field_630d0ee957a91",
    "split_media_content_groups_0_media_type": "image",
    "_split_media_content_groups_0_media_type": "field_62fe84d62971e_field_63b45d8aaeb7c",
    "split_media_content_groups_0_image": 3257,
    "_split_media_content_groups_0_image": "field_62fe84d62971e_field_63b45db7aeb7d",
    "split_media_content_groups": 1,
    "_split_media_content_groups": "field_64ea060041c26",
    "split_media_content_layout": "media_right",
    "_split_media_content_layout": "field_62fba1ffaa893"
  },
  "mode": "edit"
}
```

## Technical Requirements

### 1. Field Key References

Every field value MUST have a corresponding underscore-prefixed field key reference:

```
{field_name}: {value}
_{field_name}: {acf_field_key}
```

Example:
```json
"split_media_content_heading": "My Heading",
"_split_media_content_heading": "field_6389e43456004"
```

### 2. Repeater Field Naming Pattern

Repeater fields (arrays of items) use indexed naming:

```
{repeater}_{index}_{subfield}: {value}
_{repeater}_{index}_{subfield}: {field_key}
```

Example for a repeater with 2 items:
```json
"accordion_items_0_heading": "First Item",
"_accordion_items_0_heading": "field_62f121e376f35",
"accordion_items_0_body": "First body content",
"_accordion_items_0_body": "field_62f121e876f36",
"accordion_items_1_heading": "Second Item",
"_accordion_items_1_heading": "field_62f121e376f35",
"accordion_items_1_body": "Second body content",
"_accordion_items_1_body": "field_62f121e876f36",
"accordion_items": 2,
"_accordion_items": "field_62f121c976f34"
```

### 3. Repeater Count

The repeater field itself must contain the count of items:
```json
"{repeater}": {count},
"_{repeater}": "{repeater_field_key}"
```

### 4. Mode Property

All ACF blocks should include `"mode": "edit"` in the block definition.

## Block Field Key Reference

### acf/split-media-content
| Field | Key |
|-------|-----|
| split_media_content_heading | field_6389e43456004 |
| split_media_content_groups (repeater) | field_64ea060041c26 |
| split_media_content_kicker | field_638a003eaf0fa |
| split_media_content_content_editor | field_630d0ee957a91 |
| media_type | field_62fe84d62971e_field_63b45d8aaeb7c |
| image | field_62fe84d62971e_field_63b45db7aeb7d |
| media_options | field_64f4b35426742 |
| split_media_content_button | field_6389e3047a1af |
| split_media_content_layout | field_62fba1ffaa893 |
| split_media_content_sticky | field_64e4d4a3508d1 |

### acf/accordion
| Field | Key |
|-------|-----|
| accordion_heading | field_62f121c2bc110 |
| accordion_dek | field_64e4f2f76678f |
| accordion_items (repeater) | field_62f121c976f34 |
| heading (sub-field) | field_62f121e376f35 |
| body (sub-field) | field_62f121e876f36 |
| is_two_columns | field_64e035c699e95 |

### acf/cta
| Field | Key |
|-------|-----|
| cta_heading | field_64f13f1d167dd |
| kicker | field_64ce8bacd92f0 |
| heading | field_64ce8bacd9337 |
| dek | field_64ce8bacd9384 |
| button | field_64ce8bacd9416 |
| cta_content | field_64ce8dcc2638f |
| media_type | field_63b45d8aaeb7c |
| image | field_63b45db7aeb7d |
| cta_media | field_64ce8dcc263dd |
| left_justified | field_64d5128d150ce |

### acf/hero
| Field | Key |
|-------|-----|
| kicker | field_64ce8bacd92f0 |
| heading | field_64ce8bacd9337 |
| dek | field_64ce8bacd9384 |
| button | field_64ce8bacd9416 |
| media_type | field_63b45d8aaeb7c |
| image | field_63b45db7aeb7d |

## MCP Implementation Requirements

### Current State
The `schema_get_blocks` endpoint returns ACF field definitions including field keys in `acf_fields`. However, the `plan_compose_content` tool does not properly construct the block data with:
1. Underscore-prefixed field key references
2. Repeater indexed naming
3. Repeater count fields

### Required Changes

1. **Block Serialization**: The `plan_compose_content` tool must generate block data using the full ACF structure, not simplified field names.

2. **Field Key Injection**: When generating ACF blocks, automatically inject the `_{field}` references using keys from `acf_fields`.

3. **Repeater Handling**: Detect repeater fields and generate proper indexed naming with count fields.

4. **Validation**: Add validation to `content_create_from_plan` to verify ACF blocks have required field key references before creation.

## Responsibility Boundaries

### MCP Responsibility (Layout & Structure)
- Block selection based on content type and patterns
- Field key references and data structure
- Repeater field formatting
- Layout options (media position, columns, etc.)
- Block ordering and composition

### AI/User Responsibility (Content & Preferences)
- Actual content text (headings, paragraphs, etc.)
- Narrative style and tone
- Which facts/outcomes to highlight
- Image selection and captions
- Brand voice consistency

The MCP should abstract away the complexity of ACF block data structure so that the AI only needs to provide content values, not field keys or repeater formatting.
