# Blog MCP server

Lets an MCP client (Claude, Claude Code, Cursor and others) write posts to the blog.
Endpoint: `https://mosen.dev/api/mcp` (Streamable HTTP, bearer token).

## Tools

| Tool | Does |
| :--- | :--- |
| `list_posts` | Lists posts with slug, status and URL |
| `get_post` | Reads one post |
| `create_post` | Creates a Draft or Published post from Markdown; never overwrites |
| `update_post` | Edits, publishes or unpublishes a post |

There is no delete tool. Delete from the admin dashboard.

## Server setup

Set two environment variables in Vercel (and in `.env.local` for local use), then redeploy.
Neither may start with `NEXT_PUBLIC_`.

- `MCP_API_KEY`: a random secret of at least 32 characters.
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
- `FIREBASE_SERVICE_ACCOUNT`: Firebase console → Project settings → Service accounts →
  Generate new private key. Paste the JSON, or its base64. Never commit it.

## Connecting a client

**Claude Code**

```sh
claude mcp add --transport http mosen-blog https://mosen.dev/api/mcp --header "Authorization: Bearer <MCP_API_KEY>"
```

**Claude (web and desktop):** Settings → Connectors → Add custom connector. Enter the URL, then under
Request headers add `Authorization` with the value `Bearer <MCP_API_KEY>`.

**Other clients** that read an `mcpServers` config:

```json
{
  "mcpServers": {
    "mosen-blog": {
      "url": "https://mosen.dev/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_API_KEY>" }
    }
  }
}
```

Clients that only support OAuth for remote servers cannot connect with this setup.

## Security

Anyone holding the key can publish to the site. To revoke it, change `MCP_API_KEY` and redeploy.
