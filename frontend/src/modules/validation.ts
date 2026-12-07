import type { ContributionLevel, Matrix, Result } from '../types';

export const PRODUCTION_APP_URL = 'https://gitstamp.carlosblog.com';
export const SOURCE_REPO_OWNER = 'kbtale';
export const SOURCE_REPO_NAME = 'gitstamp';
export const SOURCE_REPO_URL = `https://github.com/${SOURCE_REPO_OWNER}/${SOURCE_REPO_NAME}`;
export const DEFAULT_ART_REPO_NAME = 'gitstamp-art';

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeOwnerLogin(raw: string): Result<string> {
  const trimmed = raw.trim();
  if (!OWNER_RE.test(trimmed)) {
    return err('Invalid GitHub username');
  }
  return ok(trimmed);
}

export function sanitizeRepoName(raw: string): Result<string> {
  const trimmed = raw.trim();
  if (!REPO_RE.test(trimmed) || trimmed === '.' || trimmed === '..' || trimmed.includes('..')) {
    return err('Repository name may only contain letters, numbers, hyphens, underscores, and dots');
  }
  return ok(trimmed);
}

export function sanitizeRepoPath(raw: string): Result<string> {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\\')) {
    return err('Invalid repository file path');
  }
  const segments = trimmed.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return err('Invalid repository file path');
  }
  return ok(segments.map(encodeURIComponent).join('/'));
}

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeWebAppUrl(rawUrl?: string): string {
  if (!rawUrl) return PRODUCTION_APP_URL;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return PRODUCTION_APP_URL;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return PRODUCTION_APP_URL;
    return parsed.origin;
  } catch {
    return PRODUCTION_APP_URL;
  }
}

function toLevel(cell: unknown): ContributionLevel | null {
  if (cell === 0 || cell === 1 || cell === 2 || cell === 3 || cell === 4) return cell;
  return null;
}

function parseSingleRow(row: unknown, width: number, strict: boolean): ContributionLevel[] | null {
  if (!Array.isArray(row)) return null;
  if (strict && row.length !== width) return null;
  const clean: ContributionLevel[] = [];
  for (const cell of row) {
    const parsed = toLevel(strict ? Number(cell) : cell);
    if (parsed === null && strict) return null;
    clean.push(parsed ?? 0);
  }
  return clean;
}

export function parseMatrixRows(raw: unknown, strict: boolean = false): Matrix | null {
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const firstRow: unknown = raw[0];
  if (!Array.isArray(firstRow) || firstRow.length < 1 || firstRow.length > 53) return null;
  const rows: Matrix = [];
  for (const row of raw) {
    const clean = parseSingleRow(row, firstRow.length, strict);
    if (!clean) return null;
    rows.push(clean);
  }
  return rows;
}
