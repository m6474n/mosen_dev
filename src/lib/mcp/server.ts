import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createPost, getDb, getPost, listPosts, updatePost } from './blogStore';

const status = z.enum(['Draft', 'Published']);

const fields = {
  title: z.string().trim().min(3).max(200).describe('Post title, plain text.'),
  contentMarkdown: z
    .string()
    .min(1)
    .max(200_000)
    .describe('Post body in Markdown. Do not repeat the title as a heading; the site shows it above the body.'),
  excerpt: z.string().trim().min(1).max(400).describe('One or two sentence summary shown on the blog index.'),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).describe('Topic tags, without "#".'),
  categories: z.array(z.string().trim().min(1).max(40)).max(3).describe('Categories. Defaults to Engineering.'),
  coverImage: z.url({ protocol: /^https$/ }).describe('HTTPS URL of a cover image.'),
  publishedAt: z.string().trim().max(40).describe('Display date such as "Dec 21, 2026". Defaults to today.'),
};

async function reply(work: () => Promise<unknown>) {
  try {
    const result = await work();
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('MCP tool failed:', message);
    return { content: [{ type: 'text' as const, text: message }], isError: true };
  }
}

export function createBlogServer() {
  const server = new McpServer(
    { name: 'mosen-blog', version: '1.0.0' },
    {
      instructions:
        'Publishes to the blog on mosen.dev, the personal site of Muhammad Mohsin. ' +
        'Publishing is immediately public, so use status "Draft" unless the user asked for the post to go live. ' +
        'Call list_posts first to avoid writing a duplicate.',
    },
  );

  server.registerTool(
    'list_posts',
    {
      title: 'List blog posts',
      description: 'List posts on mosen.dev with their slug, title, status, date and URL.',
      inputSchema: { status: status.optional().describe('Only return posts with this status.') },
      annotations: { readOnlyHint: true },
    },
    ({ status }) => reply(() => listPosts(getDb(), status)),
  );

  server.registerTool(
    'get_post',
    {
      title: 'Read a blog post',
      description: 'Read one post in full, including its content. Use before editing it.',
      inputSchema: { slug: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    ({ slug }) => reply(() => getPost(getDb(), slug)),
  );

  server.registerTool(
    'create_post',
    {
      title: 'Create a blog post',
      description:
        'Create a new post on mosen.dev. status "Published" makes it public immediately; "Draft" keeps it hidden. ' +
        'Fails if the slug is already taken.',
      inputSchema: {
        title: fields.title,
        contentMarkdown: fields.contentMarkdown,
        excerpt: fields.excerpt,
        status,
        slug: z.string().max(100).optional().describe('URL slug. Built from the title if omitted.'),
        tags: fields.tags.optional(),
        categories: fields.categories.optional(),
        coverImage: fields.coverImage.optional(),
        publishedAt: fields.publishedAt.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    (input) => reply(() => createPost(getDb(), input)),
  );

  server.registerTool(
    'update_post',
    {
      title: 'Update a blog post',
      description:
        'Change fields of an existing post; omitted fields are kept. contentMarkdown replaces the whole body. ' +
        'Set status to "Published" to publish a draft, or "Draft" to take a post off the site.',
      inputSchema: {
        slug: z.string().min(1).describe('Slug of the post to change.'),
        title: fields.title.optional(),
        contentMarkdown: fields.contentMarkdown.optional(),
        excerpt: fields.excerpt.optional(),
        status: status.optional(),
        tags: fields.tags.optional(),
        categories: fields.categories.optional(),
        coverImage: fields.coverImage.optional(),
        publishedAt: fields.publishedAt.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    ({ slug, ...changes }) => reply(() => updatePost(getDb(), slug, changes)),
  );

  return server;
}
