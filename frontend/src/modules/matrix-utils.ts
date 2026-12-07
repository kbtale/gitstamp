import type { ContributionLevel, Matrix } from '../types';

export const COMMIT_WEIGHTS: Record<ContributionLevel, number> = {
  0: 0,
  1: 1,
  2: 2,
  3: 3,
  4: 5
};

export function clampLevel(val: number): ContributionLevel {
  const rounded = Math.round(val);
  if (rounded <= 0) return 0;
  if (rounded === 1) return 1;
  if (rounded === 2) return 2;
  if (rounded === 3) return 3;
  return 4;
}

export function emptyMatrix(width: number = 24): Matrix {
  const w = Math.max(1, Math.min(53, width));
  return Array.from({ length: 7 }, () => Array.from({ length: w }, (): ContributionLevel => 0));
}

export function cloneMatrix(matrix: Matrix): Matrix {
  return matrix.map((row) => [...row]);
}

export function matrixWidth(matrix: Matrix): number {
  return matrix[0]?.length ?? 0;
}

export function cellAt(matrix: Matrix, row: number, col: number): ContributionLevel {
  return matrix[row]?.[col] ?? 0;
}

export function countActiveCells(matrix: Matrix): number {
  let count = 0;
  for (const row of matrix) {
    for (const cell of row) {
      if (cell > 0) count++;
    }
  }
  return count;
}

export function weightedCommits(matrix: Matrix): number {
  let total = 0;
  for (const row of matrix) {
    for (const cell of row) {
      total += COMMIT_WEIGHTS[cell];
    }
  }
  return total;
}

export function hasMatrixContent(matrix: Matrix): boolean {
  return matrix.some((row) => row.some((cell) => cell > 0));
}

export function matricesEqual(a: Matrix, b: Matrix): boolean {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    const rowA = a[r];
    const rowB = b[r];
    if (!rowA || !rowB || rowA.length !== rowB.length) return false;
    for (let c = 0; c < rowA.length; c++) {
      if (rowA[c] !== rowB[c]) return false;
    }
  }
  return true;
}

export function buildMiniSvg(matrix: Matrix): string {
  const cols = Math.max(1, matrixWidth(matrix));
  const vbW = cols * 5 - 1;
  const parts: string[] = [];
  for (let r = 0; r < 7; r++) {
    const y = r * 5;
    for (let c = 0; c < cols; c++) {
      const lvl = cellAt(matrix, r, c);
      if (lvl > 0) {
        parts.push(`<rect x="${c * 5}" y="${y}" width="4" height="4" rx="1" class="preset-px-${lvl}"/>`);
      }
    }
  }
  return `<svg class="preset-mini-svg" viewBox="0 0 ${vbW} 34" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${parts.join('')}</svg>`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
