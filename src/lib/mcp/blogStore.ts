import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { BASE_URL } from '../seo';
import type { BlogPost } from '../../types';

/**
 * Server-only access to the `blogs` collection, used by the MCP endpoint.
 * Writes go through the Firebase Admin SDK, so they do not depend on Firestore rules.
 */

// Slugs the public site deliberately hides (see DataContext), so a post saved under one would never show.
const RESERVED_SLUGS = new Set([
  'automated-lead-gen-machine',
  'case-against-handoffs',
  'offline-first-background-sync',
  'post-1',
  'post-2',
]);

export type PostStatus = 'Draft' | 'Published';

export interface NewPostInput {
  title: string;
  contentMarkdown: string;
  excerpt: string;
  status: PostStatus;
  slug?: string;
  tags?: string[];
  categories?: string[];
  coverImage?: string;
  publishedAt?: string;
}

export type PostChanges = Partial<Omit<NewPostInput, 'slug'>>;

export function getDb(): Firestore {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (!raw) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT is not set on the server.');
    }
    // Accept the key file as plain JSON or base64 (easier to paste into env settings).
    const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    initializeApp({ credential: cert(JSON.parse(json)) });
  }
  return getFirestore();
}

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/, '');
}

export function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown.trim(), { async: false }) as string;

  // The site injects this HTML with dangerouslySetInnerHTML, so strip anything executable.
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'h1', 'h2', 'del'],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      code: ['class'],
      th: ['align'],
      td: ['align'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
  })
    .replace(/<p>\s*(?:<br\s*\/?>)?\s*<\/p>/gi, '')
    .trim();
}

function estimateReadTime(markdown: string): string {
  const words = markdown.split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.ceil(words / 200))} MIN READ`;
}

// Same formats the admin dashboard writes.
const displayDate = () =>
  new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
const isoDate = () => new Date().toISOString().split('T')[0];

function summarize(slug: string, post: Partial<BlogPost>) {
  return {
    slug,
    title: post.title ?? '',
    status: post.status ?? 'Draft',
    publishedAt: post.publishedAt ?? '',
    url: `${BASE_URL}/blog/${slug}`,
  };
}

export async function listPosts(db: Firestore, status?: PostStatus) {
  const snapshot = await db.collection('blogs').get();
  return snapshot.docs
    .map((doc) => summarize(doc.id, doc.data() as BlogPost))
    .filter((post) => !RESERVED_SLUGS.has(post.slug) && (!status || post.status === status));
}

export async function getPost(db: Firestore, slug: string) {
  const doc = await db.collection('blogs').doc(slugify(slug)).get();
  if (!doc.exists) throw new Error(`No post with slug "${slug}".`);
  return { ...(doc.data() as BlogPost), url: `${BASE_URL}/blog/${doc.id}` };
}

export async function createPost(db: Firestore, input: NewPostInput) {
  const slug = slugify(input.slug || input.title);
  if (!slug) throw new Error('Could not build a slug. Pass one using a-z, 0-9 and hyphens.');
  if (RESERVED_SLUGS.has(slug)) throw new Error(`Slug "${slug}" is reserved. Choose another.`);

  const contentHtml = renderMarkdown(input.contentMarkdown);
  if (!contentHtml) throw new Error('The content is empty after rendering.');

  const post: BlogPost & { id: string; contentMarkdown: string } = {
    id: slug,
    slug,
    title: input.title.trim(),
    excerpt: input.excerpt.trim(),
    publishedAt: input.publishedAt?.trim() || displayDate(),
    readTime: estimateReadTime(input.contentMarkdown),
    tags: input.tags ?? [],
    categories: input.categories ?? ['Engineering'],
    coverImage: input.coverImage ?? '',
    contentHtml,
    contentMarkdown: input.contentMarkdown,
    status: input.status,
    lastModified: isoDate(),
  };

  const ref = db.collection('blogs').doc(slug);
  // A transaction so a retried or concurrent call can never overwrite an existing post.
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) {
      throw new Error(`A post with slug "${slug}" already exists. Use update_post, or pick another slug.`);
    }
    tx.set(ref, post);
  });

  return summarize(slug, post);
}

export async function updatePost(db: Firestore, slug: string, changes: PostChanges) {
  if (Object.values(changes).every((value) => value === undefined)) {
    throw new Error('Nothing to update. Pass at least one field to change.');
  }

  const ref = db.collection('blogs').doc(slugify(slug));
  return db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new Error(`No post with slug "${slug}".`);
    const current = doc.data() as BlogPost;

    const update: Record<string, unknown> = { lastModified: isoDate() };
    for (const key of ['title', 'excerpt', 'status', 'tags', 'categories', 'coverImage', 'publishedAt'] as const) {
      if (changes[key] !== undefined) update[key] = changes[key];
    }

    if (changes.contentMarkdown !== undefined) {
      const contentHtml = renderMarkdown(changes.contentMarkdown);
      if (!contentHtml) throw new Error('The content is empty after rendering.');
      update.contentHtml = contentHtml;
      update.contentMarkdown = changes.contentMarkdown;
      update.readTime = estimateReadTime(changes.contentMarkdown);
    }

    // Publishing a draft dates it from today unless a date was given.
    if (changes.status === 'Published' && current.status !== 'Published' && !changes.publishedAt) {
      update.publishedAt = displayDate();
    }

    tx.update(ref, update);
    return summarize(doc.id, { ...current, ...update });
  });
}
