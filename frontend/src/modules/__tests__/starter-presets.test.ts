import { describe, expect, it } from 'vitest';
import { PRESET_CATEGORIES, STARTER_PRESETS } from '../starter-presets';
import type { Matrix } from '../../types';

const DIRS: ReadonlyArray<readonly [number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function measureComponent(mat: Matrix, visited: Set<string>, startR: number, startC: number): number {
  const lvl = mat[startR]?.[startC] ?? 0;
  const queue: Array<[number, number]> = [[startR, startC]];
  visited.add(`${startR},${startC}`);
  let size = 0;

  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    size++;
    for (const [dr, dc] of DIRS) {
      const nr = cur[0] + dr;
      const nc = cur[1] + dc;
      const key = `${nr},${nc}`;
      if (!visited.has(key) && mat[nr]?.[nc] === lvl) {
        visited.add(key);
        queue.push([nr, nc]);
      }
    }
  }
  return size;
}

function assertFourCellComponents(id: string, mat: Matrix): void {
  const cols = mat[0]?.length ?? 0;
  const visited = new Set<string>();
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < cols; c++) {
      const lvl = mat[r]?.[c] ?? 0;
      if (lvl < 2 || visited.has(`${r},${c}`)) continue;
      expect(measureComponent(mat, visited, r, c), `${id} component at (${r},${c}) shade ${lvl} must be 4 cells`).toBe(4);
    }
  }
}

describe('STARTER_PRESETS', () => {
  it('provides at least 200 unique categorized 7-row matrices within 1 to 53 columns', () => {
    expect(STARTER_PRESETS.length).toBeGreaterThanOrEqual(200);
    const ids = new Set<string>();
    const names = new Set<string>();
    const categoryCounts = new Map<string, number>();

    for (const preset of STARTER_PRESETS) {
      expect(preset.id.trim().length).toBeGreaterThan(0);
      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(ids.has(preset.id)).toBe(false);
      expect(names.has(preset.name)).toBe(false);
      ids.add(preset.id);
      names.add(preset.name);

      expect(PRESET_CATEGORIES).toContain(preset.category);
      categoryCounts.set(preset.category, (categoryCounts.get(preset.category) ?? 0) + 1);

      expect(preset.matrix).toHaveLength(7);
      const width = preset.matrix[0]?.length ?? 0;
      expect(width).toBeGreaterThanOrEqual(1);
      expect(width).toBeLessThanOrEqual(53);
      for (const row of preset.matrix) {
        expect(row).toHaveLength(width);
        expect(row.every((v) => v >= 0 && v <= 4)).toBe(true);
      }
      expect(preset.matrix.flat().some((v) => v > 0)).toBe(true);
    }

    for (const category of PRESET_CATEGORIES) {
      expect(categoryCounts.get(category) ?? 0).toBeGreaterThan(0);
    }
  });

  it('includes HI 2027 preset', () => {
    const hi2027 = STARTER_PRESETS.find((p) => p.name === 'HI 2027');
    expect(hi2027).toBeDefined();
    expect(hi2027?.matrix).toHaveLength(7);
  });

  it('builds every Tetris preset exclusively from valid 4-cell tetrominoes', () => {
    const tetrisIds = ['tetris-row', 'tetris-i-drop', 'tetris-t-spin', 'tetris-cascade', 'tetris-mosaic', 'tetris-arcade'];
    for (const id of tetrisIds) {
      const preset = STARTER_PRESETS.find((p) => p.id === id);
      expect(preset).toBeDefined();
      if (preset) assertFourCellComponents(id, preset.matrix);
    }
  });
});
