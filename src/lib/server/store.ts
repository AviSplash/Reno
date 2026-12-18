import { BlobPreconditionFailedError, del, get, list, put } from '@vercel/blob';

// Projects live in the deployment owner's own Vercel Blob store (private access).
const ACCESS: 'private' | 'public' = process.env.BLOB_ACCESS === 'public' ? 'public' : 'private';

export function storageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

export class ConflictError extends Error {
  constructor(public currentEtag: string | null) {
    super('conflict');
  }
}

export async function readJson<T>(pathname: string): Promise<{ data: T; etag: string } | null> {
  const r = await get(pathname, { access: ACCESS, useCache: false });
  if (!r || r.statusCode !== 200) return null;
  const text = await new Response(r.stream).text();
  return { data: JSON.parse(text) as T, etag: r.blob.etag };
}

export async function writeJson(pathname: string, data: unknown, ifMatch?: string): Promise<string> {
  try {
    const res = await put(pathname, JSON.stringify(data), {
      access: ACCESS,
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      cacheControlMaxAge: 60,
      ...(ifMatch ? { ifMatch } : {}),
    });
    return res.etag;
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError) {
      const cur = await readJson(pathname).catch(() => null);
      throw new ConflictError(cur?.etag ?? null);
    }
    throw e;
  }
}

export async function listPaths(prefix: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs.map((b) => b.pathname));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

export async function removePaths(paths: string[]): Promise<void> {
  if (paths.length) await del(paths);
}

/** Run async work with limited parallelism. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  });
  await Promise.all(workers);
  return out;
}

export const projectPath = (id: string) => `projects/${id}.json`;
export const metaPath = (id: string) => `meta/${id}.json`;
export const LIBRARY_PATH = 'library.json';
