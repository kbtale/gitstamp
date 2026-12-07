import type { Matrix } from '../types';
import { cloneMatrix, matrixWidth } from './matrix-utils';
import { isRecord, parseMatrixRows } from './validation';

export interface ExportedArtPayload {
  version: 1;
  name: string;
  width: number;
  height: 7;
  matrix: Matrix;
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
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause: unknown) {
    throw new Error('Artwork JSON is not valid JSON', { cause });
  }

  let candidate: unknown = null;
  if (Array.isArray(parsed)) candidate = parsed;
  else if (isRecord(parsed)) candidate = parsed.matrix;

  const matrix = parseMatrixRows(candidate, true);
  if (!matrix) {
    throw new Error('Matrix must have 7 equal-length rows (1 to 53 columns) of integers 0 to 4');
  }

  const rawName = isRecord(parsed) && typeof parsed.name === 'string' ? parsed.name.trim() : '';
  return rawName ? { matrix, name: rawName } : { matrix };
}
