import { ContributionLevel, Matrix } from '../types';
import { cloneMatrix, matrixWidth } from './matrix-utils';

export interface ExportedArtPayload {
  version: 1;
  name: string;
  width: number;
  height: 7;
  matrix: Matrix;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCell(value: unknown): ContributionLevel {
  const num = Number(value);
  if (num === 0 || num === 1 || num === 2 || num === 3 || num === 4) {
    return num;
  }
  throw new Error('Matrix cells must be integers between 0 and 4');
}

export function serializeArtMatrix(matrix: Matrix, name: string): string {
  const payload: ExportedArtPayload = {
    version: 1,
    name: name.trim() || 'GitStamp Artwork',
    width: Math.max(1, matrixWidth(matrix)),
    height: 7,
    matrix: cloneMatrix(matrix)
  };
  return JSON.stringify(payload, null, 2);
}

export function parseArtMatrix(raw: string): { matrix: Matrix; name?: string } {
  const parsed: unknown = JSON.parse(raw);
  let candidate: unknown = null;
  if (Array.isArray(parsed)) candidate = parsed;
  else if (isRecord(parsed)) candidate = parsed.matrix;

  if (!Array.isArray(candidate) || candidate.length !== 7) {
    throw new Error('Matrix must have exactly 7 rows');
  }

  const firstRow: unknown = candidate[0];
  if (!Array.isArray(firstRow) || firstRow.length < 1 || firstRow.length > 53) {
    throw new Error('Matrix width must be between 1 and 53 columns');
  }

  const width = firstRow.length;
  const matrix: Matrix = candidate.map((row: unknown) => {
    if (!Array.isArray(row) || row.length !== width) {
      throw new Error('All matrix rows must have equal length');
    }
    return row.map(parseCell);
  });

  const rawName = isRecord(parsed) && typeof parsed.name === 'string' ? parsed.name.trim() : '';
  return rawName ? { matrix, name: rawName } : { matrix };
}
