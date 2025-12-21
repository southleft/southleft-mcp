# Quick Start Guide

Get from zero to your first WordPress draft in 10 minutes.

---

## Prerequisites Checklist

Before you begin, make sure you have:

- [ ] **Claude Desktop** installed and running
- [ ] **WordPress site** with REST API enabled (most sites have this by default)
- [ ] **App Password** created in WordPress (Users > Your Profile > Application Passwords)
- [ ] **Admin or Editor role** on the WordPress site

### Creating a WordPress App Password

1. Log into your WordPress admin
2. Go to **Users > Profile** (or click your username in the top right)
3. Scroll to **Application Passwords**
4. Enter a name (e.g., "Claude MCP")
5. Click **Add New Application Password**
6. **Copy the password immediately** - it won't be shown again!

---

## Step 1: Connect to the MCP Server

In Claude Desktop:

1. Click on the **Settings** icon (gear)
2. Go to **MCP Connectors**
3. Click **Add Connector**
4. Enter the MCP URL: `https://sl-mcp.southleft.com/mcp`
5. Click **Connect**

You'll be redirected to enter your WordPress credentials:
- **Site URL**: Your WordPress site URL (e.g., `https://example.com`)
- **Username**: Your WordPress username
- **App Password**: The password you created above

---

## Step 2: Verify Connection

Once connected, ask Claude:

```
Check my WordPress connection status
```

Claude will use the `health` tool and show you:
- Your WordPress site URL
- Your logged-in username
- Your user role
- Available post types

If you see this information, you're connected!

---

## Step 3: Explore Your Site

Ask Claude to show you what's available:

```
What post types are available on my site?
```

```
Show me recent posts
```

```
What taxonomies (categories, tags) can I use?
```

---

## Step 4: Create Your First Draft

Now let's create something! Try this prompt:

```
Create a blog post titled "Getting Started with AI-Assisted Content Creation"

The post should cover:
- What AI-assisted content creation means
- Benefits for content teams
- How to get started
- Best practices

Make it informative and about 500 words.
Category: Tutorials
Tags: AI, Content, Productivity

Show me a preview first before creating it.
```

Claude will:
1. Use `plan_compose_content` to create a structured plan
2. Show you a **dry run preview** of what will be created
3. Wait for your confirmation

---

## Step 5: Review and Confirm

When Claude shows you the preview, you'll see:
- The title and slug
- A preview of the content sections
- Taxonomy assignments
- Any validation warnings

If everything looks good, say:

```
Looks good, create the draft
```

Claude will create the post and give you:
- The post ID
- A direct link to edit in WordPress

---

## Step 6: View and Publish in WordPress

1. Click the **edit link** Claude provided
2. Review the content in WordPress
3. Make any final adjustments
4. When ready, click **Publish** in WordPress

Or ask Claude to publish:

```
Publish the post we just created
```

---

## Common Next Steps

### Add Images

```
Upload this image and set it as the featured image for the post
[Attach image]
```

### Add Taxonomy Terms

```
Tag the post with "beginner" and add it to the "Getting Started" category
```

### Update Content

```
Update the intro paragraph to mention our company name
```

### Create Different Content Types

**Project case study:**
```
Create a case study for our work with Acme Corp.
Client: Acme Corp
Problem: Slow website
Solution: Performance optimization
Results: 50% faster load times
```

**Landing page:**
```
Create a landing page for our consulting services with a hero, benefits list, and call to action
```

---

## Helpful Commands

| What You Want | What to Say |
|--------------|-------------|
| Preview first | "Show me a dry run first" |
| Check status | "What's my connection status?" |
| Find content | "Search for posts about [topic]" |
| List categories | "Show me all categories" |
| Create term | "Create a new tag called [name]" |
| See recent edits | "Show me my recent audit logs" |

---

## Safety Features

The MCP has built-in safety:

1. **Dry Run Default** - All write operations preview first
2. **Rate Limiting** - Prevents accidental floods (60/min, 500/hour)
3. **Trash Instead of Delete** - Deletions go to trash, not permanent
4. **No Auto-Publish** - Posts are created as drafts

To permanently delete (use carefully):
```
Delete the post with force: true
```

---

## Troubleshooting

### "Session not found" or "Unauthorized"
Your session expired. Reconnect in Claude Desktop settings.

### "Rate limit exceeded"
Wait a minute, then try again. You're sending too many requests.

### "Term not found"
The category or tag doesn't exist. Ask Claude to create it first.

### "WordPress connection failed"
- Check your site URL is correct
- Verify your App Password is valid
- Ensure REST API is enabled

### Content not appearing in WordPress
- Check you're looking at the correct environment
- Verify the post status (might be in Drafts)
- Check the post type (might be a custom type, not standard Post)

---

## Next Steps

- Read the [Example Prompts](./example-prompts.md) for more workflow ideas
- Check the [API Reference](./api-reference.md) for all available tools
- See [Error Reference](./errors.md) for troubleshooting
