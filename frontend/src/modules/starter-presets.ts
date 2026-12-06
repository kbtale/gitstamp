import { ContributionLevel } from '../types';
import { renderTextToMatrix } from './pixel-text';

export type PresetCategory =
  | 'Icons'
  | 'Gaming'
  | 'Nature'
  | 'Geometry'
  | 'Dev'
  | 'Banners'
  | 'Framed'
  | 'Space';

export const PRESET_CATEGORIES: PresetCategory[] = [
  'Icons',
  'Gaming',
  'Nature',
  'Geometry',
  'Dev',
  'Banners',
  'Framed',
  'Space'
];

export interface StarterPreset {
  id: string;
  name: string;
  category: PresetCategory;
  matrix: ContributionLevel[][];
}

function clampLevel(val: number): ContributionLevel {
  if (val <= 0) return 0;
  if (val >= 4) return 4;
  return Math.round(val) as ContributionLevel;
}

function parsePattern(lines: string[]): ContributionLevel[][] {
  const height = 7;
  const width = Math.max(1, Math.min(53, ...lines.map((l) => l.length)));
  const matrix: ContributionLevel[][] = Array.from({ length: height }, () =>
    new Array<ContributionLevel>(width).fill(0)
  );

  for (let r = 0; r < Math.min(height, lines.length); r++) {
    for (let c = 0; c < Math.min(width, lines[r].length); c++) {
      const ch = lines[r][c];
      const parsed = Number(ch);
      if (parsed >= 1 && parsed <= 4) {
        matrix[r][c] = parsed as ContributionLevel;
      }
    }
  }

  return matrix;
}

function tileMatrix(
  base: ContributionLevel[][],
  count: number,
  gap: number = 2
): ContributionLevel[][] {
  const baseW = base[0]?.length || 1;
  const totalW = Math.min(53, count * baseW + Math.max(0, count - 1) * gap);
  const out: ContributionLevel[][] = Array.from({ length: 7 }, () =>
    new Array<ContributionLevel>(totalW).fill(0)
  );
  for (let n = 0; n < count; n++) {
    const startX = n * (baseW + gap);
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < baseW; c++) {
        const x = startX + c;
        if (x < totalW) {
          out[r][x] = base[r][c];
        }
      }
    }
  }
  return out;
}

function combineHorizontal(
  parts: ContributionLevel[][][],
  gap: number = 2
): ContributionLevel[][] {
  const widths = parts.map((p) => p[0]?.length || 0);
  const totalW = Math.min(
    53,
    widths.reduce((sum, w) => sum + w, 0) + Math.max(0, parts.length - 1) * gap
  );
  const out: ContributionLevel[][] = Array.from({ length: 7 }, () =>
    new Array<ContributionLevel>(Math.max(1, totalW)).fill(0)
  );
  let cursor = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const w = part[0]?.length || 0;
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < w; c++) {
        if (cursor + c < totalW) {
          out[r][cursor + c] = part[r][c];
        }
      }
    }
    cursor += w + gap;
  }
  return out;
}

function applyShadeGradient(
  matrix: ContributionLevel[][],
  mode: 'horizontal' | 'vertical' | 'center' | 'pulse'
): ContributionLevel[][] {
  const w = matrix[0]?.length || 1;
  return matrix.map((row, r) =>
    row.map((val, c) => {
      if (val === 0) return 0;
      if (mode === 'vertical') {
        return clampLevel(1 + Math.round(((6 - r) / 6) * 3));
      }
      if (mode === 'center') {
        const dist = Math.abs(c - (w - 1) / 2) / Math.max(1, w / 2);
        return clampLevel(4 - Math.round(dist * 2.6));
      }
      if (mode === 'pulse') {
        const wave = (Math.sin((c / Math.max(1, w)) * Math.PI * 4) + 1) / 2;
        return clampLevel(1 + Math.round(wave * 3));
      }
      return clampLevel(1 + Math.round((c / Math.max(1, w - 1)) * 3));
    })
  );
}

function wrapBrackets(
  inner: ContributionLevel[][],
  shade: ContributionLevel = 2
): ContributionLevel[][] {
  const left = parsePattern([
    `${shade}${shade}.`,
    `${shade}..`,
    `${shade}..`,
    `${shade}..`,
    `${shade}..`,
    `${shade}..`,
    `${shade}${shade}.`
  ]);
  const right = parsePattern([
    `.${shade}${shade}`,
    `..${shade}`,
    `..${shade}`,
    `..${shade}`,
    `..${shade}`,
    `..${shade}`,
    `.${shade}${shade}`
  ]);
  return combineHorizontal([left, inner, right], 1);
}

function wrapChevrons(
  inner: ContributionLevel[][],
  shade: ContributionLevel = 2
): ContributionLevel[][] {
  const left = parsePattern([
    `..${shade}`,
    `.${shade}.`,
    `${shade}..`,
    `${shade}..`,
    `${shade}..`,
    `.${shade}.`,
    `..${shade}`
  ]);
  const right = parsePattern([
    `${shade}..`,
    `.${shade}.`,
    `..${shade}`,
    `..${shade}`,
    `..${shade}`,
    `.${shade}.`,
    `${shade}..`
  ]);
  return combineHorizontal([left, inner, right], 1);
}

type TetrominoType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';

const TETROMINO_SHAPES: Record<TetrominoType, Array<[number, number]>> = {
  I: [[0, 0], [0, 1], [0, 2], [0, 3]],
  O: [[0, 0], [0, 1], [1, 0], [1, 1]],
  T: [[0, 1], [1, 0], [1, 1], [1, 2]],
  S: [[0, 1], [0, 2], [1, 0], [1, 1]],
  Z: [[0, 0], [0, 1], [1, 1], [1, 2]],
  J: [[0, 0], [1, 0], [1, 1], [1, 2]],
  L: [[0, 2], [1, 0], [1, 1], [1, 2]]
};

interface TetrominoPlacement {
  type: TetrominoType;
  rot: 0 | 1 | 2 | 3;
  row: number;
  col: number;
  level: ContributionLevel;
}

function rotateTetromino(type: TetrominoType, rot: 0 | 1 | 2 | 3): Array<[number, number]> {
  let cells = TETROMINO_SHAPES[type].map(([r, c]): [number, number] => [r, c]);
  for (let i = 0; i < rot; i++) {
    cells = cells.map(([r, c]): [number, number] => [c, -r]);
  }
  const minR = Math.min(...cells.map(([r]) => r));
  const minC = Math.min(...cells.map(([, c]) => c));
  return cells.map(([r, c]): [number, number] => [r - minR, c - minC]);
}

function buildTetrisGrid(
  width: number,
  pieces: TetrominoPlacement[],
  frameCols: number[] = [],
  extraFrameCells: Array<[number, number]> = []
): ContributionLevel[][] {
  const out: ContributionLevel[][] = Array.from({ length: 7 }, () =>
    new Array<ContributionLevel>(width).fill(0)
  );
  for (const col of frameCols) {
    if (col >= 0 && col < width) {
      for (let r = 0; r < 7; r++) {
        out[r][col] = 1;
      }
    }
  }
  for (const [r, c] of extraFrameCells) {
    if (r >= 0 && r < 7 && c >= 0 && c < width) {
      out[r][c] = 1;
    }
  }
  for (const piece of pieces) {
    const cells = rotateTetromino(piece.type, piece.rot);
    for (const [dr, dc] of cells) {
      const r = piece.row + dr;
      const c = piece.col + dc;
      if (r >= 0 && r < 7 && c >= 0 && c < width) {
        out[r][c] = piece.level;
      }
    }
  }
  return out;
}

function buildTetrisMosaic(blocks: number): ContributionLevel[][] {
  const width = blocks * 4;
  const pieces: TetrominoPlacement[] = [];
  for (let b = 0; b < blocks; b++) {
    const col = b * 4;
    if (b % 2 === 0) {
      pieces.push(
        { type: 'T', rot: 2, row: 0, col, level: 4 },
        { type: 'T', rot: 3, row: 0, col: col + 2, level: 3 },
        { type: 'J', rot: 0, row: 1, col, level: 2 },
        { type: 'T', rot: 1, row: 3, col, level: 3 },
        { type: 'T', rot: 2, row: 3, col: col + 1, level: 4 },
        { type: 'L', rot: 0, row: 4, col: col + 1, level: 2 },
        { type: 'I', rot: 0, row: 6, col, level: 4 }
      );
    } else {
      pieces.push(
        { type: 'T', rot: 1, row: 0, col, level: 2 },
        { type: 'T', rot: 2, row: 0, col: col + 1, level: 3 },
        { type: 'L', rot: 0, row: 1, col: col + 1, level: 4 },
        { type: 'I', rot: 1, row: 3, col: col + 3, level: 2 },
        { type: 'L', rot: 2, row: 3, col, level: 3 },
        { type: 'S', rot: 0, row: 4, col, level: 4 },
        { type: 'L', rot: 0, row: 5, col, level: 3 }
      );
    }
  }
  return buildTetrisGrid(width, pieces);
}

function makeGrid(
  width: number,
  fn: (r: number, c: number, w: number) => number
): ContributionLevel[][] {
  const w = Math.max(1, Math.min(53, width));
  return Array.from({ length: 7 }, (_, r) =>
    Array.from({ length: w }, (_, c) => clampLevel(fn(r, c, w)))
  );
}

function makeLoadingBar(percent: number, width: number = 34): ContributionLevel[][] {
  const fillCols = Math.max(1, Math.round(((width - 4) * percent) / 100));
  return makeGrid(width, (r, c, w) => {
    if (r === 1 || r === 5) return c >= 1 && c <= w - 2 ? 2 : 0;
    if (r >= 2 && r <= 4) {
      if (c === 0 || c === w - 1) return 2;
      if (c >= 2 && c < 2 + fillCols) {
        return c === 1 + fillCols ? 4 : 3;
      }
    }
    return 0;
  });
}

function textPreset(
  id: string,
  name: string,
  category: PresetCategory,
  text: string,
  options?: { shade?: ContributionLevel; spacing?: number; gradient?: 'horizontal' | 'vertical' | 'center' | 'pulse' }
): StarterPreset {
  const base = renderTextToMatrix(text, {
    shade: options?.shade ?? 4,
    spacing: options?.spacing ?? 1,
    maxWidth: 53
  });
  return {
    id,
    name,
    category,
    matrix: options?.gradient ? applyShadeGradient(base, options.gradient) : base
  };
}

const HEART_BASE = parsePattern([
  '.343.343.',
  '344434443',
  '444444444',
  '344444443',
  '.2344432.',
  '..12421..',
  '...121...'
]);

const INVADER_BASE = parsePattern([
  '..4.....4..',
  '...4...4...',
  '..4444444..',
  '.442444244.',
  '44444444444',
  '4.4444444.4',
  '4.4.....4.4'
]);

const ROCKET_BASE = parsePattern([
  '....234432....',
  '...24444442...',
  '..1442112441..',
  '12344444444321',
  '..1442112441..',
  '...24444442...',
  '....234432....'
]);

const OCTOCAT_BASE = parsePattern([
  '.4.....4.',
  '.4444444.',
  '442444244',
  '444444444',
  '.4444444.',
  '..34443..',
  '.2.3.3.2.'
]);

const STAR_BASE = parsePattern([
  '...4...',
  '..343..',
  '4444444',
  '.34443.',
  '..444..',
  '.43.34.',
  '4.....4'
]);

const CROWN_BASE = parsePattern([
  '4...4...4',
  '44.444.44',
  '444444444',
  '442444244',
  '444444444',
  '.3333333.',
  '.2222222.'
]);

const GHOST_BASE = parsePattern([
  '..34443..',
  '.4444444.',
  '441444144',
  '444444444',
  '444444444',
  '444444444',
  '4.44.44.4'
]);

const PINE_BASE = parsePattern([
  '...4...',
  '..343..',
  '.34443.',
  '2444442',
  '.34443.',
  '2444442',
  '...2...'
]);

const DINO_BASE = parsePattern([
  '.....4444',
  '....44144',
  '....44444',
  '4..4444..',
  '44444444.',
  '.444444..',
  '..4..4...'
]);

const CACTUS_BASE = parsePattern([
  '...4...',
  '4..4..4',
  '4..4..4',
  '4444444',
  '...4...',
  '...4...',
  '..242..'
]);

const DIAMOND_BASE = parsePattern([
  '...4...',
  '..343..',
  '.24442.',
  '1444441',
  '.24442.',
  '..343..',
  '...4...'
]);

const SKULL_BASE = parsePattern([
  '..44444..',
  '.4444444.',
  '441444144',
  '444444444',
  '.4441444.',
  '..4.4.4..',
  '..3.3.3..'
]);

const ICON_PRESETS: StarterPreset[] = [
  { id: 'heart', name: 'Heart', category: 'Icons', matrix: HEART_BASE },
  {
    id: 'hollow-heart',
    name: 'Hollow Heart',
    category: 'Icons',
    matrix: parsePattern([
      '.44.44.',
      '4..4..4',
      '4.....4',
      '4.....4',
      '.4...4.',
      '..4.4..',
      '...4...'
    ])
  },
  { id: 'heart-trio', name: 'Heart Trio', category: 'Icons', matrix: tileMatrix(HEART_BASE, 3, 2) },
  { id: 'heart-parade', name: 'Heart Parade', category: 'Icons', matrix: tileMatrix(HEART_BASE, 5, 1) },
  { id: 'octocat', name: 'Octocat', category: 'Icons', matrix: OCTOCAT_BASE },
  { id: 'octocat-trio', name: 'Octocat Trio', category: 'Icons', matrix: tileMatrix(OCTOCAT_BASE, 3, 3) },
  { id: 'rocket', name: 'Rocket', category: 'Icons', matrix: ROCKET_BASE },
  { id: 'star', name: 'Star', category: 'Icons', matrix: STAR_BASE },
  { id: 'five-stars', name: 'Five Stars', category: 'Icons', matrix: tileMatrix(STAR_BASE, 5, 2) },
  { id: 'crown', name: 'Crown', category: 'Icons', matrix: CROWN_BASE },
  { id: 'diamond', name: 'Diamond', category: 'Icons', matrix: DIAMOND_BASE },
  { id: 'diamond-row', name: 'Diamond Row', category: 'Icons', matrix: tileMatrix(DIAMOND_BASE, 5, 2) },
  {
    id: 'lightning',
    name: 'Lightning',
    category: 'Icons',
    matrix: parsePattern([
      '....44.',
      '...44..',
      '..44...',
      '.44444.',
      '...44..',
      '..44...',
      '.44....'
    ])
  },
  {
    id: 'trophy',
    name: 'Trophy',
    category: 'Icons',
    matrix: parsePattern([
      '444444444',
      '4.44444.4',
      '444444444',
      '..34443..',
      '...343...',
      '...242...',
      '.3444443.'
    ])
  },
  {
    id: 'flame',
    name: 'Flame',
    category: 'Icons',
    matrix: parsePattern([
      '...4...',
      '..343..',
      '.34442.',
      '2442442',
      '3441443',
      '.34443.',
      '..232..'
    ])
  },
  {
    id: 'coffee-cup',
    name: 'Coffee Cup',
    category: 'Icons',
    matrix: parsePattern([
      '..2.2....',
      '.2.2.....',
      '4444444..',
      '44444444.',
      '4444444.4',
      '34444434.',
      '.233332..'
    ])
  },
  {
    id: 'terminal-prompt',
    name: 'Terminal',
    category: 'Icons',
    matrix: parsePattern([
      '4.........',
      '.4........',
      '..4.......',
      '...4......',
      '..4.......',
      '.4...44444',
      '4.........'
    ])
  },
  {
    id: 'code-tags',
    name: 'Code Tags',
    category: 'Icons',
    matrix: parsePattern([
      '...4....3....4...',
      '..4.....3.....4..',
      '.4.....3.......4.',
      '4......3........4',
      '.4....3........4.',
      '..4...3.......4..',
      '...4..3......4...'
    ])
  },
  {
    id: 'git-branch',
    name: 'Git Branch',
    category: 'Icons',
    matrix: parsePattern([
      '.44.......44.',
      '.44.......44.',
      '..4.......4..',
      '..44444444...',
      '..4..........',
      '.44..........',
      '.44..........'
    ])
  },
  {
    id: 'git-merge',
    name: 'Git Merge',
    category: 'Icons',
    matrix: parsePattern([
      '.44.....44.',
      '.44.....44.',
      '..4....4...',
      '..44444....',
      '..4........',
      '.44........',
      '.44........'
    ])
  },
  {
    id: 'bug',
    name: 'Bug',
    category: 'Icons',
    matrix: parsePattern([
      '.4.....4.',
      '..44444..',
      '4.44444.4',
      '..44244..',
      '4.44444.4',
      '..44444..',
      '.4.....4.'
    ])
  },
  {
    id: 'shield',
    name: 'Shield',
    category: 'Icons',
    matrix: parsePattern([
      '.3444443.',
      '444444444',
      '443444344',
      '444444444',
      '.3444443.',
      '..24442..',
      '...141...'
    ])
  },
  {
    id: 'lock',
    name: 'Lock',
    category: 'Icons',
    matrix: parsePattern([
      '..444..',
      '.4...4.',
      '.4...4.',
      '4444444',
      '4442444',
      '4442444',
      '4444444'
    ])
  },
  {
    id: 'key',
    name: 'Key',
    category: 'Icons',
    matrix: parsePattern([
      '..444........',
      '.4...4.......',
      '4.....4444444',
      '4.....4..4..4',
      '4.....4..4..4',
      '.4...4.......',
      '..444........'
    ])
  },
  {
    id: 'bell',
    name: 'Bell',
    category: 'Icons',
    matrix: parsePattern([
      '...4...',
      '..444..',
      '.44444.',
      '.44444.',
      '4444444',
      '4444444',
      '...3...'
    ])
  },
  {
    id: 'compass',
    name: 'Compass',
    category: 'Icons',
    matrix: parsePattern([
      '..343..',
      '.3...3.',
      '3..4..3',
      '3.444.3',
      '3..4..3',
      '.3...3.',
      '..343..'
    ])
  },
  {
    id: 'anchor',
    name: 'Anchor',
    category: 'Icons',
    matrix: parsePattern([
      '...4...',
      '..4.4..',
      '...4...',
      '.44444.',
      '4..4..4',
      '4..4..4',
      '.44444.'
    ])
  },
  {
    id: 'music-note',
    name: 'Music Note',
    category: 'Icons',
    matrix: parsePattern([
      '....44444',
      '....4...4',
      '....4...4',
      '....4...4',
      '..444..44',
      '.4444.444',
      '..44...44'
    ])
  },
  {
    id: 'headphones',
    name: 'Headphones',
    category: 'Icons',
    matrix: parsePattern([
      '..44444..',
      '.4.....4.',
      '4.......4',
      '44.....44',
      '44.....44',
      '44.....44',
      '.3.....3.'
    ])
  },
  {
    id: 'camera',
    name: 'Camera',
    category: 'Icons',
    matrix: parsePattern([
      '..444....',
      '444444444',
      '444222444',
      '442444244',
      '442444244',
      '444222444',
      '444444444'
    ])
  },
  {
    id: 'eye',
    name: 'Eye',
    category: 'Icons',
    matrix: parsePattern([
      '...34443...',
      '.344222443.',
      '442.444.244',
      '42..414..24',
      '442.444.244',
      '.344222443.',
      '...34443...'
    ])
  },
  { id: 'skull', name: 'Skull', category: 'Icons', matrix: SKULL_BASE },
  { id: 'ghost', name: 'Ghost', category: 'Icons', matrix: GHOST_BASE },
  {
    id: 'smiley',
    name: 'Smiley',
    category: 'Icons',
    matrix: parsePattern([
      '..44444..',
      '.4.....4.',
      '4.4...4.4',
      '4.......4',
      '4.4...4.4',
      '.4.444.4.',
      '..44444..'
    ])
  },
  {
    id: 'sunglasses',
    name: 'Sunglasses',
    category: 'Icons',
    matrix: parsePattern([
      '.............',
      '4444444444444',
      '44444.4.44444',
      '44244.4.44244',
      '.444.....444.',
      '.............',
      '.............'
    ])
  },
  {
    id: 'checkmark',
    name: 'Checkmark',
    category: 'Icons',
    matrix: parsePattern([
      '........4',
      '.......44',
      '......44.',
      '4....44..',
      '44..44...',
      '.4444....',
      '..44.....'
    ])
  },
  {
    id: 'crosshair',
    name: 'Crosshair',
    category: 'Icons',
    matrix: parsePattern([
      '...4...',
      '.23432.',
      '.3...3.',
      '44.4.44',
      '.3...3.',
      '.23432.',
      '...4...'
    ])
  },
  {
    id: 'gear',
    name: 'Gear',
    category: 'Icons',
    matrix: parsePattern([
      '..4.4..',
      '.44444.',
      '444.444',
      '.44.44.',
      '444.444',
      '.44444.',
      '..4.4..'
    ])
  }
];

const GAMING_PRESETS: StarterPreset[] = [
  { id: 'invader', name: 'Invader', category: 'Gaming', matrix: INVADER_BASE },
  { id: 'invader-duo', name: 'Invader Duo', category: 'Gaming', matrix: tileMatrix(INVADER_BASE, 2, 4) },
  { id: 'invader-fleet', name: 'Invader Fleet', category: 'Gaming', matrix: tileMatrix(INVADER_BASE, 4, 2) },
  {
    id: 'invaders-battle',
    name: 'Invaders Wave',
    category: 'Gaming',
    matrix: parsePattern([
      '.4...4...4...4...4...4...4...4...4...',
      '444.444.444.444.444.444.444.444.444..',
      '.4...4...4...4...4...4...4...4...4...',
      '..................2..................',
      '...333......333...2...333......333...',
      '...3.3......3.3...4...3.3......3.3...',
      '.................444.................'
    ])
  },
  {
    id: 'creeper',
    name: 'Minecraft Creeper',
    category: 'Gaming',
    matrix: parsePattern([
      '222222222',
      '244222442',
      '244222442',
      '222444222',
      '224444422',
      '224424422',
      '222222222'
    ])
  },
  {
    id: 'mc-creeper-trio',
    name: 'Creeper Squad',
    category: 'Gaming',
    matrix: tileMatrix(
      parsePattern([
        '2222222',
        '2442442',
        '2442442',
        '2244422',
        '2444442',
        '2422242',
        '2222222'
      ]),
      3,
      3
    )
  },
  {
    id: 'mc-pickaxe',
    name: 'Diamond Pickaxe',
    category: 'Gaming',
    matrix: parsePattern([
      '..44444',
      '.443344',
      '44..444',
      '...34.4',
      '..3....',
      '.3.....',
      '2......'
    ])
  },
  {
    id: 'mc-sword',
    name: 'Diamond Sword',
    category: 'Gaming',
    matrix: parsePattern([
      '.....44',
      '....444',
      '...444.',
      '.3.44..',
      '..33...',
      '.2.3...',
      '2......'
    ])
  },
  {
    id: 'mc-terrain',
    name: 'Voxel World',
    category: 'Gaming',
    matrix: parsePattern([
      '........................44..........',
      '.......444..............44..........',
      '......44444.........................',
      '.......222........44444.............',
      '444444422244444444444444444444444444',
      '222222222222222222222222222222222222',
      '111211121112111211121112111211121112'
    ])
  },
  {
    id: 'question-block',
    name: 'Mario ? Block',
    category: 'Gaming',
    matrix: parsePattern([
      '422222224',
      '2..444..2',
      '2.4...4.2',
      '2....4..2',
      '2...4...2',
      '2...4...2',
      '422222224'
    ])
  },
  {
    id: 'mario-level',
    name: 'Mario World 1-1',
    category: 'Gaming',
    matrix: parsePattern([
      '............444........................444...',
      '....4.4.4...424........................44....',
      '............444..................44444.4.....',
      '.....................44444.......4...4.4.....',
      '........333...........424........4...4.4.....',
      '.......34343..........424........4...4.4.....',
      '222222222222222222222222222222222222222222222'
    ])
  },
  {
    id: 'super-star',
    name: 'Super Starman',
    category: 'Gaming',
    matrix: parsePattern([
      '....4....',
      '...444...',
      '444444444',
      '.4424244.',
      '..42424..',
      '.444.444.',
      '44.....44'
    ])
  },
  {
    id: 'goomba',
    name: 'Goomba',
    category: 'Gaming',
    matrix: parsePattern([
      '...444...',
      '..44444..',
      '.4414144.',
      '444444444',
      '..22222..',
      '.44...44.',
      '444...444'
    ])
  },
  {
    id: 'fire-flower',
    name: 'Fire Flower',
    category: 'Gaming',
    matrix: parsePattern([
      '..44444..',
      '.4424244.',
      '.4424244.',
      '..44444..',
      '22..3..22',
      '.2223222.',
      '....3....'
    ])
  },
  {
    id: 'bullet-bill',
    name: 'Bullet Bill',
    category: 'Gaming',
    matrix: parsePattern([
      '....44444444...',
      '..44444444444..',
      '.4421444444442.',
      '.44114444444412',
      '.4444443344442.',
      '..44444444444..',
      '....44444444...'
    ])
  },
  {
    id: 'mushroom',
    name: '1-UP Shroom',
    category: 'Gaming',
    matrix: parsePattern([
      '..44444..',
      '.4422444.',
      '442244244',
      '444444444',
      '.3333333.',
      '..34343..',
      '..33333..'
    ])
  },
  {
    id: 'mario-pipe',
    name: 'Warp Pipe',
    category: 'Gaming',
    matrix: parsePattern([
      '444444444',
      '424444344',
      '444444444',
      '.4244434.',
      '.4244434.',
      '.4244434.',
      '.4244434.'
    ])
  },
  {
    id: 'flagpole',
    name: 'Goal Flag',
    category: 'Gaming',
    matrix: parsePattern([
      '.444444..',
      '.44444...',
      '.4444....',
      '.4.......',
      '.4.......',
      '.4.......',
      '444......'
    ])
  },
  {
    id: 'triforce',
    name: 'Triforce',
    category: 'Gaming',
    matrix: parsePattern([
      '.....4.....',
      '....444....',
      '...44444...',
      '..4.....4..',
      '.444...444.',
      '44444.44444',
      '...........'
    ])
  },
  {
    id: 'hylian-crest',
    name: 'Hyrule Wings',
    category: 'Gaming',
    matrix: parsePattern([
      '........4........',
      '44.....444.....44',
      '.444..44444..444.',
      '..4444.4.4.4444..',
      '...33444.44433...',
      '.....3334333.....',
      '........4........'
    ])
  },
  {
    id: 'master-sword',
    name: 'Master Sword',
    category: 'Gaming',
    matrix: parsePattern([
      '....4....',
      '....4....',
      '....4....',
      '....4....',
      '43.444.34',
      '.3444443.',
      '....2....'
    ])
  },
  {
    id: 'hylian-shield',
    name: 'Hylian Shield',
    category: 'Gaming',
    matrix: parsePattern([
      '444444444',
      '422444224',
      '424424424',
      '422242224',
      '.4244424.',
      '..42424..',
      '...444...'
    ])
  },
  {
    id: 'zelda-rupee',
    name: 'Zelda Rupee',
    category: 'Gaming',
    matrix: parsePattern([
      '...4...',
      '..444..',
      '.42444.',
      '.42444.',
      '.42434.',
      '..434..',
      '...4...'
    ])
  },
  {
    id: 'pikachu',
    name: 'Pikachu',
    category: 'Gaming',
    matrix: parsePattern([
      '44.....44....',
      '.44...44...44',
      '..44444...44.',
      '.4414144..4..',
      '.4244424.44..',
      '..44444444...',
      '..44...44....'
    ])
  },
  {
    id: 'pokeball',
    name: 'Pokeball',
    category: 'Gaming',
    matrix: parsePattern([
      '..44444..',
      '.4444444.',
      '444444444',
      '222414222',
      '111444111',
      '.1111111.',
      '..11111..'
    ])
  },
  {
    id: 'master-ball',
    name: 'Master Ball',
    category: 'Gaming',
    matrix: parsePattern([
      '..43434..',
      '.3443443.',
      '444444444',
      '222414222',
      '111444111',
      '.1111111.',
      '..11111..'
    ])
  },
  {
    id: 'pokeball-trio',
    name: 'Starter Trio',
    category: 'Gaming',
    matrix: tileMatrix(
      parsePattern([
        '..444..',
        '.44444.',
        '4444444',
        '2241422',
        '1144411',
        '.11111.',
        '..111..'
      ]),
      3,
      3
    )
  },
  {
    id: 'crewmate',
    name: 'Among Us',
    category: 'Gaming',
    matrix: parsePattern([
      '..4444..',
      '.442222.',
      '4442222.',
      '4444444.',
      '4444444.',
      '.44..44.',
      '.44..44.'
    ])
  },
  {
    id: 'crewmate-squad',
    name: 'Crewmate Squad',
    category: 'Gaming',
    matrix: tileMatrix(
      parsePattern([
        '..4444.',
        '.442222',
        '4442222',
        '4444444',
        '4444444',
        '.44..44',
        '.44..44'
      ]),
      4,
      2
    )
  },
  {
    id: 'hollow-knight',
    name: 'Hollow Knight',
    category: 'Gaming',
    matrix: parsePattern([
      '44.....44',
      '444...444',
      '.4444444.',
      '.4414144.',
      '.4414144.',
      '..44444..',
      '..34443..'
    ])
  },
  {
    id: 'silksong-hornet',
    name: 'Silksong Mask',
    category: 'Gaming',
    matrix: parsePattern([
      '4.......4',
      '44.....44',
      '.44...44.',
      '.4444444.',
      '..41414..',
      '...444...',
      '....4....'
    ])
  },
  {
    id: 'companion-cube',
    name: 'Companion Cube',
    category: 'Gaming',
    matrix: parsePattern([
      '442222244',
      '432222234',
      '22.4.4.22',
      '224444422',
      '22.444.22',
      '432242234',
      '442222244'
    ])
  },
  {
    id: 'dual-portals',
    name: 'Dual Portals',
    category: 'Gaming',
    matrix: parsePattern([
      '.22.......................44.',
      '2..2........44...........4..4',
      '2..2.......444...........4..4',
      '2..2...2224444444........4..4',
      '2..2......44..44.........4..4',
      '2..2.....44....44........4..4',
      '.22.......................44.'
    ])
  },
  {
    id: 'half-life-lambda',
    name: 'Half-Life Lambda',
    category: 'Gaming',
    matrix: parsePattern([
      '..34443..',
      '.4.44..4.',
      '4...4...4',
      '4..4.4..4',
      '4.4...4.4',
      '.44...44.',
      '..34443..'
    ])
  },
  {
    id: 'doom-helmet',
    name: 'Doom Slayer',
    category: 'Gaming',
    matrix: parsePattern([
      '..44444..',
      '.4444444.',
      '442222244',
      '444222444',
      '444444444',
      '.4424244.',
      '..44444..'
    ])
  },
  {
    id: 'energy-sword',
    name: 'Energy Sword',
    category: 'Gaming',
    matrix: parsePattern([
      '....44444444444..',
      '..444333333334444',
      '.4422............',
      '4422.............',
      '.4422............',
      '..444333333334444',
      '....44444444444..'
    ])
  },
  {
    id: 'kirby',
    name: 'Kirby',
    category: 'Gaming',
    matrix: parsePattern([
      '..44444..',
      '.4444444.',
      '444141444',
      '444141444',
      '.4244424.',
      '..44444..',
      '.333.333.'
    ])
  },
  {
    id: 'sonic-rings',
    name: 'Sonic Rings',
    category: 'Gaming',
    matrix: parsePattern([
      '..444....444....444....444....444..',
      '.4...4..4...4..4...4..4...4..4...4.',
      '4.....44.....44.....44.....44.....4',
      '4.....44.....44.....44.....44.....4',
      '4.....44.....44.....44.....44.....4',
      '.4...4..4...4..4...4..4...4..4...4.',
      '..444....444....444....444....444..'
    ])
  },
  {
    id: 'sonic-head',
    name: 'Sonic Spikes',
    category: 'Gaming',
    matrix: parsePattern([
      '44444444....',
      '..44444444..',
      '44444442444.',
      '..4444424444',
      '4444444444..',
      '...444444...',
      '.....444....'
    ])
  },
  {
    id: 'metroid-alien',
    name: 'Metroid',
    category: 'Gaming',
    matrix: parsePattern([
      '..4444444..',
      '.442444244.',
      '44224442244',
      '44444244444',
      '.444444444.',
      '.4..4.4..4.',
      '4...4.4...4'
    ])
  },
  {
    id: 'mega-buster',
    name: 'Mega Buster',
    category: 'Gaming',
    matrix: parsePattern([
      '..4444........................',
      '.444444.......................',
      '4442424444....44....44....44..',
      '44444444444...44....44....44..',
      '.444444444....................',
      '..44..44......................',
      '.444..444.....................'
    ])
  },
  {
    id: 'undertale-soul',
    name: 'Undertale Soul',
    category: 'Gaming',
    matrix: parsePattern([
      '2222222222222',
      '2...........2',
      '2...4...4...2',
      '2..444.444..2',
      '2...44444...2',
      '2.....4.....2',
      '2222222222222'
    ])
  },
  {
    id: 'sans-grin',
    name: 'Sans Skull',
    category: 'Gaming',
    matrix: parsePattern([
      '..4444444..',
      '.444444444.',
      '44114443444',
      '44444144444',
      '44141414144',
      '.444444444.',
      '..4444444..'
    ])
  },
  {
    id: 'pong-rally',
    name: 'Pong Rally',
    category: 'Gaming',
    matrix: parsePattern([
      '..................1..................',
      '44...............14..................',
      '44.............2..1..................',
      '44...........1....1................44',
      '..................1................44',
      '..................1................44',
      '..................1..................'
    ])
  },
  {
    id: 'snake-game',
    name: 'Snake Arcade',
    category: 'Gaming',
    matrix: parsePattern([
      '.....................................',
      '....2233333333.......................',
      '.............3..........3334444......',
      '.............3..........3.....4..4...',
      '.............333333333333............',
      '.....................................',
      '.....................................'
    ])
  },
  {
    id: 'flappy-bird',
    name: 'Flappy Bird',
    category: 'Gaming',
    matrix: parsePattern([
      '..........2222...........2222........',
      '..........2222...........2222........',
      '...444....2222.......................',
      '..442444.............................',
      '...444...................2222........',
      '..........2222...........2222........',
      '..........2222...........2222........'
    ])
  },
  {
    id: 'breakout-arcade',
    name: 'Breakout',
    category: 'Gaming',
    matrix: parsePattern([
      '444.444.444.444.444.444.444.444.444',
      '333.333.333.....333.333.333.333.333',
      '222.222.........222.222.222.222.222',
      '...........4.......................',
      '..........2........................',
      '...................................',
      '........4444444....................'
    ])
  },
  {
    id: 'dino-runner',
    name: 'Dino Runner',
    category: 'Gaming',
    matrix: parsePattern([
      '......4444............................',
      '.....424444...........................',
      '.....44444...........................4',
      '4...44444..........4...............4.4',
      '44.44444.........4.4.4.............444',
      '.444444..........44444...............4',
      '11411411111111111114111111111111111114'
    ])
  },
  {
    id: 'galaga-fighter',
    name: 'Galaga Fighter',
    category: 'Gaming',
    matrix: parsePattern([
      '.....4.....',
      '....444....',
      '..4.424.4..',
      '..4444444..',
      '4.4444444.4',
      '4444.4.4444',
      '4..4...4..4'
    ])
  },
  {
    id: 'ps-buttons',
    name: 'PlayStation Icons',
    category: 'Gaming',
    matrix: parsePattern([
      '...4......444....4...4...44444',
      '..4.4....4...4....4.4....4...4',
      '.4...4...4...4.....4.....4...4',
      '4.....4..4...4....4.4....4...4',
      '4444444...444....4...4...44444',
      '..............................',
      '..............................'
    ])
  },
  {
    id: 'nintendo-switch',
    name: 'Switch Console',
    category: 'Gaming',
    matrix: parsePattern([
      '.333.222222222.444.',
      '3313.211111112.4444',
      '3333.214444412.4144',
      '3333.214444412.4444',
      '3333.214444412.4444',
      '3333.211111112.4444',
      '.333.222222222.444.'
    ])
  },
  {
    id: 'game-boy',
    name: 'Game Boy',
    category: 'Gaming',
    matrix: parsePattern([
      '.4444444.',
      '.4222224.',
      '.4233324.',
      '.4222224.',
      '.4444444.',
      '.4144414.',
      '.4444444.'
    ])
  },
  {
    id: 'd20-die',
    name: 'D20 RPG Die',
    category: 'Gaming',
    matrix: parsePattern([
      '....4....',
      '..44244..',
      '442444244',
      '424444424',
      '442444244',
      '..44244..',
      '....4....'
    ])
  },
  {
    id: 'pacman',
    name: 'Pac-Man',
    category: 'Gaming',
    matrix: parsePattern([
      '..4444........2332..',
      '.444444......244442.',
      '44444........414414.',
      '444....2..2..444444.',
      '44444........444444.',
      '.444444......444444.',
      '..4444.......4.44.4.'
    ])
  },
  {
    id: 'pacman-chase',
    name: 'Pac-Man Chase',
    category: 'Gaming',
    matrix: parsePattern([
      '..4444.............2332......2332..',
      '.444444...........244442....244442.',
      '44444.............414414....414414.',
      '444....2..2..2....444444....444444.',
      '44444.............444444....444444.',
      '.444444...........444444....444444.',
      '..4444............4.44.4....4.44.4.'
    ])
  },
  { id: 'ghost-squad', name: 'Ghost Squad', category: 'Gaming', matrix: tileMatrix(GHOST_BASE, 4, 2) },
  {
    id: 'knight',
    name: 'Chess Knight',
    category: 'Gaming',
    matrix: parsePattern([
      '..3443..',
      '.442444.',
      '44444444',
      '.33.444.',
      '...444..',
      '..44444.',
      '.4444444'
    ])
  },
  {
    id: 'chess-rook',
    name: 'Chess Rook',
    category: 'Gaming',
    matrix: parsePattern([
      '4.444.4',
      '4444444',
      '.44444.',
      '.44444.',
      '.44444.',
      '4444444',
      '4444444'
    ])
  },
  {
    id: 'chess-king',
    name: 'Chess King',
    category: 'Gaming',
    matrix: parsePattern([
      '...4...',
      '..444..',
      '...4...',
      '.44444.',
      '..444..',
      '.44444.',
      '4444444'
    ])
  },
  {
    id: 'chess-pawn',
    name: 'Chess Pawn',
    category: 'Gaming',
    matrix: parsePattern([
      '..444..',
      '.44444.',
      '..444..',
      '..343..',
      '..444..',
      '.44444.',
      '4444444'
    ])
  },
  {
    id: 'tetris-row',
    name: 'Tetris All 7',
    category: 'Gaming',
    matrix: buildTetrisGrid(32, [
      { type: 'I', rot: 1, row: 1, col: 1, level: 4 },
      { type: 'O', rot: 0, row: 2, col: 4, level: 3 },
      { type: 'T', rot: 0, row: 3, col: 8, level: 4 },
      { type: 'S', rot: 0, row: 1, col: 13, level: 2 },
      { type: 'Z', rot: 0, row: 4, col: 18, level: 3 },
      { type: 'J', rot: 0, row: 2, col: 23, level: 4 },
      { type: 'L', rot: 0, row: 4, col: 28, level: 2 }
    ])
  },
  {
    id: 'tetris-i-drop',
    name: 'Tetris I-Drop',
    category: 'Gaming',
    matrix: buildTetrisGrid(
      14,
      [
        { type: 'J', rot: 1, row: 3, col: 1, level: 3 },
        { type: 'Z', rot: 1, row: 3, col: 2, level: 2 },
        { type: 'L', rot: 0, row: 5, col: 1, level: 4 },
        { type: 'T', rot: 1, row: 3, col: 4, level: 3 },
        { type: 'T', rot: 2, row: 3, col: 5, level: 2 },
        { type: 'L', rot: 0, row: 4, col: 5, level: 4 },
        { type: 'I', rot: 0, row: 6, col: 4, level: 2 },
        { type: 'I', rot: 1, row: 3, col: 8, level: 3 },
        { type: 'J', rot: 1, row: 3, col: 9, level: 2 },
        { type: 'Z', rot: 1, row: 3, col: 10, level: 3 },
        { type: 'L', rot: 0, row: 5, col: 9, level: 4 },
        { type: 'I', rot: 1, row: 0, col: 12, level: 4 }
      ],
      [0, 13]
    )
  },
  {
    id: 'tetris-t-spin',
    name: 'Tetris T-Spin',
    category: 'Gaming',
    matrix: buildTetrisGrid(
      13,
      [
        { type: 'I', rot: 1, row: 3, col: 1, level: 3 },
        { type: 'I', rot: 0, row: 6, col: 2, level: 2 },
        { type: 'S', rot: 0, row: 4, col: 3, level: 3 },
        { type: 'I', rot: 0, row: 6, col: 7, level: 2 },
        { type: 'Z', rot: 0, row: 4, col: 7, level: 3 },
        { type: 'I', rot: 1, row: 3, col: 11, level: 3 },
        { type: 'T', rot: 2, row: 1, col: 5, level: 4 }
      ],
      [0, 12]
    )
  },
  {
    id: 'tetris-cascade',
    name: 'Tetris Cascade',
    category: 'Gaming',
    matrix: buildTetrisGrid(45, [
      { type: 'L', rot: 1, row: 0, col: 1, level: 3 },
      { type: 'I', rot: 0, row: 5, col: 1, level: 4 },
      { type: 'O', rot: 0, row: 2, col: 6, level: 2 },
      { type: 'T', rot: 2, row: 4, col: 10, level: 4 },
      { type: 'S', rot: 1, row: 0, col: 13, level: 3 },
      { type: 'Z', rot: 0, row: 4, col: 17, level: 2 },
      { type: 'I', rot: 1, row: 1, col: 22, level: 4 },
      { type: 'J', rot: 2, row: 4, col: 25, level: 3 },
      { type: 'T', rot: 0, row: 0, col: 29, level: 4 },
      { type: 'O', rot: 0, row: 4, col: 34, level: 2 },
      { type: 'S', rot: 0, row: 1, col: 37, level: 3 },
      { type: 'L', rot: 0, row: 4, col: 41, level: 4 }
    ])
  },
  {
    id: 'tetris-mosaic',
    name: 'Tetris Mosaic',
    category: 'Gaming',
    matrix: buildTetrisMosaic(8)
  },
  {
    id: 'tetris-arcade',
    name: 'Tetris Arcade',
    category: 'Gaming',
    matrix: buildTetrisGrid(
      23,
      [
        { type: 'I', rot: 0, row: 6, col: 1, level: 2 },
        { type: 'O', rot: 0, row: 5, col: 5, level: 3 },
        { type: 'L', rot: 0, row: 5, col: 7, level: 2 },
        { type: 'T', rot: 0, row: 4, col: 2, level: 4 },
        { type: 'J', rot: 0, row: 5, col: 10, level: 3 },
        { type: 'S', rot: 0, row: 1, col: 5, level: 4 },
        { type: 'T', rot: 0, row: 2, col: 17, level: 4 }
      ],
      [0, 13],
      [
        [0, 15], [0, 16], [0, 17], [0, 18], [0, 19], [0, 20], [0, 21],
        [1, 15], [1, 21],
        [2, 15], [2, 21],
        [3, 15], [3, 21],
        [4, 15], [4, 21],
        [5, 15], [5, 16], [5, 17], [5, 18], [5, 19], [5, 20], [5, 21]
      ]
    )
  },
  {
    id: 'sword',
    name: 'Pixel Sword',
    category: 'Gaming',
    matrix: parsePattern([
      '......4',
      '.....44',
      '....44.',
      '.3.44..',
      '..44...',
      '.42.3..',
      '4......'
    ])
  },
  {
    id: 'twin-swords',
    name: 'Twin Swords',
    category: 'Gaming',
    matrix: parsePattern([
      '4.....4',
      '44...44',
      '.44.44.',
      '..444..',
      '.3.4.3.',
      '..4.4..',
      '.4...4.'
    ])
  },
  {
    id: 'pixel-axe',
    name: 'Battle Axe',
    category: 'Gaming',
    matrix: parsePattern([
      '.4444..',
      '444444.',
      '444444.',
      '..34...',
      '...4...',
      '...4...',
      '...3...'
    ])
  },
  {
    id: 'potion',
    name: 'Potion Flask',
    category: 'Gaming',
    matrix: parsePattern([
      '..444..',
      '...4...',
      '..444..',
      '.42224.',
      '4334334',
      '4444444',
      '.44444.'
    ])
  },
  {
    id: 'gamepad',
    name: 'Gamepad',
    category: 'Gaming',
    matrix: parsePattern([
      '..444444444..',
      '.44444444444.',
      '4424444442444',
      '4222444424244',
      '4424444442444',
      '.4444...4444.',
      '..44.....44..'
    ])
  },
  {
    id: 'dpad',
    name: 'D-Pad',
    category: 'Gaming',
    matrix: parsePattern([
      '..444..',
      '..444..',
      '4443444',
      '4432344',
      '4443444',
      '..444..',
      '..444..'
    ])
  },
  {
    id: 'dice-six',
    name: 'Dice Six',
    category: 'Gaming',
    matrix: parsePattern([
      '4444444',
      '4144414',
      '4444444',
      '4144414',
      '4444444',
      '4144414',
      '4444444'
    ])
  },
  {
    id: 'arcade-ship',
    name: 'Arcade Ship',
    category: 'Gaming',
    matrix: parsePattern([
      '....4....',
      '...444...',
      '...424...',
      '..44444..',
      '.4444444.',
      '44.444.44',
      '4...2...4'
    ])
  },
  {
    id: 'ufo-alien',
    name: 'Retro UFO',
    category: 'Gaming',
    matrix: parsePattern([
      '....444....',
      '...42224...',
      '.444444444.',
      '44244244244',
      '.444444444.',
      '..2..2..2..',
      '...........'
    ])
  },
  {
    id: 'health-bar',
    name: '3-Heart HP',
    category: 'Gaming',
    matrix: tileMatrix(
      parsePattern([
        '.4.4.',
        '44444',
        '44444',
        '.444.',
        '..4..',
        '.....',
        '.....'
      ]),
      3,
      2
    )
  },
  {
    id: 'coin-stack',
    name: 'Gold Coins',
    category: 'Gaming',
    matrix: tileMatrix(
      parsePattern([
        '.343.',
        '34243',
        '44244',
        '44244',
        '44244',
        '34243',
        '.343.'
      ]),
      4,
      2
    )
  },
  {
    id: 'boss-ship',
    name: 'Boss Ship',
    category: 'Gaming',
    matrix: parsePattern([
      '4.....444.....4',
      '44...44444...44',
      '444444242444444',
      '.4444444444444.',
      '..444.444.444..',
      '...4..4.4..4...',
      '......2.2......'
    ])
  },
  {
    id: 'shield-sword',
    name: 'Knight Crest',
    category: 'Gaming',
    matrix: parsePattern([
      '....4....',
      '.4444444.',
      '443444344',
      '444424444',
      '.4444444.',
      '..44444..',
      '...444...'
    ])
  }
];

const NATURE_PRESETS: StarterPreset[] = [
  { id: 'dino', name: 'T-Rex Dino', category: 'Nature', matrix: DINO_BASE },
  { id: 'dino-herd', name: 'Dino Stampede', category: 'Nature', matrix: tileMatrix(DINO_BASE, 4, 2) },
  { id: 'pine-tree', name: 'Pine Tree', category: 'Nature', matrix: PINE_BASE },
  { id: 'pine-forest', name: 'Pine Forest', category: 'Nature', matrix: tileMatrix(PINE_BASE, 5, 1) },
  { id: 'cactus', name: 'Cactus', category: 'Nature', matrix: CACTUS_BASE },
  { id: 'desert-cacti', name: 'Desert Cacti', category: 'Nature', matrix: tileMatrix(CACTUS_BASE, 5, 2) },
  {
    id: 'cat',
    name: 'Pixel Cat',
    category: 'Nature',
    matrix: parsePattern([
      '4.....4',
      '44...44',
      '4444444',
      '4244424',
      '4443444',
      '.44444.',
      '..444..'
    ])
  },
  {
    id: 'dog',
    name: 'Pixel Dog',
    category: 'Nature',
    matrix: parsePattern([
      '44.....44',
      '444444444',
      '4.42424.4',
      '4.44444.4',
      '..44244..',
      '...444...',
      '...3.3...'
    ])
  },
  {
    id: 'whale',
    name: 'Whale',
    category: 'Nature',
    matrix: parsePattern([
      '....2.2......',
      '.....2.......',
      '..444444...4.',
      '.44244444.44.',
      '444444444444.',
      '4444444444...',
      '.33333333....'
    ])
  },
  {
    id: 'shark',
    name: 'Shark',
    category: 'Nature',
    matrix: parsePattern([
      '.....4.......',
      '....444......',
      '..4444444..4.',
      '444244444444.',
      '.4444444444..',
      '...44444..4..',
      '.............'
    ])
  },
  {
    id: 'fish',
    name: 'Fish',
    category: 'Nature',
    matrix: parsePattern([
      '...444...',
      '.444444.4',
      '442444444',
      '444444444',
      '.444444.4',
      '...444...',
      '.........'
    ])
  },
  {
    id: 'school-of-fish',
    name: 'Fish School',
    category: 'Nature',
    matrix: tileMatrix(
      parsePattern([
        '..444....',
        '442444.4.',
        '44444444.',
        '..444..4.',
        '.........',
        '....333..',
        '...33333.'
      ]),
      4,
      2
    )
  },
  {
    id: 'butterfly',
    name: 'Butterfly',
    category: 'Nature',
    matrix: parsePattern([
      '44...4...44',
      '444..4..444',
      '4424.4.4244',
      '.444444444.',
      '4424.4.4244',
      '444..4..444',
      '44.......44'
    ])
  },
  {
    id: 'spider',
    name: 'Spider',
    category: 'Nature',
    matrix: parsePattern([
      '4..444..4',
      '.4.444.4.',
      '..44444..',
      '444424444',
      '..44444..',
      '.4.444.4.',
      '4.......4'
    ])
  },
  {
    id: 'crab',
    name: 'Crab',
    category: 'Nature',
    matrix: parsePattern([
      '4.......4',
      '44.4.4.44',
      '.4444444.',
      '444242444',
      '444444444',
      '.4.444.4.',
      '4..4.4..4'
    ])
  },
  {
    id: 'duck',
    name: 'Duck',
    category: 'Nature',
    matrix: parsePattern([
      '..444....',
      '.42444...',
      '444444...',
      '..4444444',
      '.4444444.',
      '..44444..',
      '...2.2...'
    ])
  },
  {
    id: 'owl',
    name: 'Owl',
    category: 'Nature',
    matrix: parsePattern([
      '4.....4',
      '4444444',
      '4244424',
      '4443444',
      '4344434',
      '.44444.',
      '..3.3..'
    ])
  },
  {
    id: 'bat',
    name: 'Bat',
    category: 'Nature',
    matrix: parsePattern([
      '4...4.4...4',
      '44..444..44',
      '44444444444',
      '44442424444',
      '.444444444.',
      '..4..4..4..',
      '...........'
    ])
  },
  {
    id: 'turtle',
    name: 'Turtle',
    category: 'Nature',
    matrix: parsePattern([
      '.........',
      '..34443..',
      '.3424243.',
      '444444444',
      '44444444.',
      '..4...4..',
      '.........'
    ])
  },
  {
    id: 'rabbit',
    name: 'Rabbit',
    category: 'Nature',
    matrix: parsePattern([
      '.4...4.',
      '.4...4.',
      '.44444.',
      '4424244',
      '4444444',
      '.44444.',
      '..4.4..'
    ])
  },
  {
    id: 'fox',
    name: 'Fox',
    category: 'Nature',
    matrix: parsePattern([
      '4.......4',
      '44.....44',
      '444444444',
      '442444244',
      '.4444444.',
      '..34443..',
      '...424...'
    ])
  },
  {
    id: 'penguin',
    name: 'Penguin',
    category: 'Nature',
    matrix: parsePattern([
      '..444..',
      '.44444.',
      '.42424.',
      '4433344',
      '4433344',
      '.44444.',
      '.2...2.'
    ])
  },
  {
    id: 'snail',
    name: 'Snail',
    category: 'Nature',
    matrix: parsePattern([
      '.........',
      '...444...',
      '..43234.4',
      '..43434.4',
      '..4444444',
      '.44444444',
      '.........'
    ])
  },
  {
    id: 'palm-tree',
    name: 'Palm Tree',
    category: 'Nature',
    matrix: parsePattern([
      '.44.44...',
      '4444444..',
      '..444.44.',
      '...3.....',
      '...3.....',
      '..33.....',
      '.2222....'
    ])
  },
  {
    id: 'mountain-range',
    name: 'Mountains',
    category: 'Nature',
    matrix: parsePattern([
      '........4...............4........',
      '.......444.............444.......',
      '......44444.....4.....44444......',
      '.....3444443...444...3444443.....',
      '....334444433.34443.334444433....',
      '...233344433323444323334443332...',
      '..12233333332223332223333333221..'
    ])
  },
  {
    id: 'twin-peaks',
    name: 'Twin Peaks',
    category: 'Nature',
    matrix: parsePattern([
      '.....4.........4.....',
      '....444.......444....',
      '...44444.....44444...',
      '..3444443...3444443..',
      '.334444433.334444433.',
      '233344433323334443332',
      '122333333222333333221'
    ])
  },
  {
    id: 'sunrise',
    name: 'Sunrise',
    category: 'Nature',
    matrix: parsePattern([
      '.......2.......',
      '...2...3...2...',
      '.....34443.....',
      '..2.3444443.2..',
      '....4444444....',
      '223344444443322',
      '112233333332211'
    ])
  },
  {
    id: 'crescent-moon',
    name: 'Crescent Moon',
    category: 'Nature',
    matrix: parsePattern([
      '...444.',
      '..444..',
      '.444...',
      '.444...',
      '.444...',
      '..444..',
      '...444.'
    ])
  },
  {
    id: 'sunburst',
    name: 'Sunburst',
    category: 'Nature',
    matrix: parsePattern([
      '4...4...4',
      '.3..4..3.',
      '..44444..',
      '444444444',
      '..44444..',
      '.3..4..3.',
      '4...4...4'
    ])
  },
  {
    id: 'cloud',
    name: 'Cloud',
    category: 'Nature',
    matrix: parsePattern([
      '....444....',
      '..4444444..',
      '.444444444.',
      '44444444444',
      '44444444444',
      '.333333333.',
      '...........'
    ])
  },
  {
    id: 'rain-cloud',
    name: 'Rain Cloud',
    category: 'Nature',
    matrix: parsePattern([
      '...4444....',
      '.44444444..',
      '4444444444.',
      '.33333333..',
      '..2..2..2..',
      '.2..2..2...',
      '..1..1..1..'
    ])
  },
  {
    id: 'snowflake',
    name: 'Snowflake',
    category: 'Nature',
    matrix: parsePattern([
      '4..4..4',
      '.4.4.4.',
      '..444..',
      '4444444',
      '..444..',
      '.4.4.4.',
      '4..4..4'
    ])
  },
  {
    id: 'leaf',
    name: 'Leaf',
    category: 'Nature',
    matrix: parsePattern([
      '....444',
      '..44444',
      '.444344',
      '.44344.',
      '.4344..',
      '.34....',
      '3......'
    ])
  },
  {
    id: 'flower',
    name: 'Flower',
    category: 'Nature',
    matrix: parsePattern([
      '..4.4..',
      '.44244.',
      '..4.4..',
      '...3...',
      '.3.3.3.',
      '..333..',
      '...3...'
    ])
  }
];

const GEOMETRY_PRESETS: StarterPreset[] = [
  {
    id: 'wave',
    name: 'Ocean Wave',
    category: 'Geometry',
    matrix: parsePattern([
      '..343.......343.......343...',
      '.24442.....24442.....24442..',
      '1342431...1342431...1342431.',
      '242.242...242.242...242.242.',
      '42...241.142...241.142...241',
      '2.....24342.....24342.....24',
      '.......242.......242.......2'
    ])
  },
  {
    id: 'checkered',
    name: 'Checkered Fade',
    category: 'Geometry',
    matrix: parsePattern([
      '4.3.2.1.2.3.4.3.2.1.2.3.4',
      '.4.3.2.1.2.3.4.3.2.1.2.3.',
      '4.3.2.1.2.3.4.3.2.1.2.3.4',
      '.4.3.2.1.2.3.4.3.2.1.2.3.',
      '4.3.2.1.2.3.4.3.2.1.2.3.4',
      '.4.3.2.1.2.3.4.3.2.1.2.3.',
      '4.3.2.1.2.3.4.3.2.1.2.3.4'
    ])
  },
  {
    id: 'sine-wave',
    name: 'Sine Wave',
    category: 'Geometry',
    matrix: makeGrid(44, (r, c) => {
      const y = 3 + Math.sin(c * 0.42) * 2.6;
      const dist = Math.abs(r - y);
      return dist < 0.65 ? 4 : dist < 1.35 ? 2 : 0;
    })
  },
  {
    id: 'double-helix',
    name: 'DNA Helix',
    category: 'Geometry',
    matrix: makeGrid(44, (r, c) => {
      const y1 = 3 + Math.sin(c * 0.45) * 2.6;
      const y2 = 3 - Math.sin(c * 0.45) * 2.6;
      if (Math.abs(r - y1) < 0.6) return 4;
      if (Math.abs(r - y2) < 0.6) return 3;
      if (c % 4 === 0 && r > Math.min(y1, y2) && r < Math.max(y1, y2)) return 1;
      return 0;
    })
  },
  {
    id: 'equalizer',
    name: 'Equalizer',
    category: 'Geometry',
    matrix: makeGrid(38, (r, c) => {
      if (c % 2 === 1) return 0;
      const h = 2 + Math.round(((Math.sin(c * 0.7) + Math.cos(c * 0.35) + 2) / 4) * 5);
      const fromBottom = 6 - r;
      if (fromBottom >= h) return 0;
      return fromBottom === h - 1 ? 4 : fromBottom >= h - 2 ? 3 : 2;
    })
  },
  {
    id: 'audio-spectrum',
    name: 'Audio Wave',
    category: 'Geometry',
    matrix: makeGrid(45, (r, c) => {
      const amp = Math.round(((Math.sin(c * 0.35) * Math.cos(c * 0.14) + 1) / 2) * 3);
      const dist = Math.abs(r - 3);
      if (dist > amp) return 0;
      return dist === 0 ? 4 : dist === 1 ? 3 : dist === 2 ? 2 : 1;
    })
  },
  {
    id: 'heartbeat-ecg',
    name: 'Heartbeat ECG',
    category: 'Geometry',
    matrix: makeGrid(42, (r, c) => {
      const m = c % 14;
      if (m === 4 && r === 2) return 3;
      if (m === 5 && (r === 1 || r === 2 || r === 3)) return 4;
      if (m === 6 && r === 0) return 4;
      if (m === 7 && r >= 1 && r <= 5) return 4;
      if (m === 8 && r === 6) return 4;
      if (m === 9 && (r === 4 || r === 5)) return 3;
      if (r === 3 && (m < 4 || m > 9)) return 2;
      return 0;
    })
  },
  {
    id: 'city-skyline',
    name: 'City Skyline',
    category: 'Geometry',
    matrix: makeGrid(44, (r, c) => {
      const heights = [3, 5, 5, 2, 6, 6, 6, 3, 4, 4, 2, 7, 7, 7, 3, 5, 5, 4, 6, 6, 2, 4];
      const h = heights[Math.floor(c / 2) % heights.length];
      const fromBottom = 6 - r;
      if (fromBottom >= h) return 0;
      if (fromBottom === h - 1) return 4;
      return (r + c) % 2 === 0 ? 3 : 1;
    })
  },
  {
    id: 'bridge-arch',
    name: 'Suspension Bridge',
    category: 'Geometry',
    matrix: makeGrid(45, (r, c) => {
      if (r === 5) return 4;
      if (c === 10 || c === 34) return r >= 1 ? 4 : 0;
      const dist = Math.min(Math.abs(c - 10), Math.abs(c - 34));
      const cableR = Math.round(1 + (dist * dist) / 36);
      if (r === Math.min(5, cableR)) return 3;
      if (r > cableR && r < 5 && c % 4 === 0) return 1;
      return 0;
    })
  },
  {
    id: 'diagonal-stripes',
    name: 'Diagonal Stripes',
    category: 'Geometry',
    matrix: makeGrid(36, (r, c) => ((r + c) % 4 === 0 ? 4 : (r + c) % 4 === 1 ? 2 : 0))
  },
  {
    id: 'chevron-right',
    name: 'Chevrons Right',
    category: 'Geometry',
    matrix: makeGrid(36, (r, c) => {
      const offset = Math.abs(r - 3);
      const m = (c - offset + 40) % 6;
      return m === 0 ? 4 : m === 1 ? 2 : 0;
    })
  },
  {
    id: 'chevron-left',
    name: 'Chevrons Left',
    category: 'Geometry',
    matrix: makeGrid(36, (r, c) => {
      const offset = Math.abs(r - 3);
      const m = (c + offset) % 6;
      return m === 0 ? 4 : m === 1 ? 2 : 0;
    })
  },
  {
    id: 'diamond-lattice',
    name: 'Diamond Lattice',
    category: 'Geometry',
    matrix: makeGrid(37, (r, c) => {
      const d = (Math.abs(r - 3) + Math.abs((c % 6) - 3));
      return d === 3 ? 4 : d === 2 ? 2 : d === 0 ? 3 : 0;
    })
  },
  {
    id: 'honeycomb',
    name: 'Honeycomb',
    category: 'Geometry',
    matrix: makeGrid(36, (r, c) => {
      const cell = (c + (r % 2) * 2) % 4;
      if (r % 2 === 0 && (cell === 1 || cell === 2)) return 4;
      if (r % 2 === 1 && cell === 0) return 2;
      return 0;
    })
  },
  {
    id: 'brick-wall',
    name: 'Brick Wall',
    category: 'Geometry',
    matrix: makeGrid(36, (r, c) => {
      if (r % 2 === 1) return 1;
      const offset = ((r / 2) % 2) * 3;
      return (c + offset) % 6 === 0 ? 1 : 3;
    })
  },
  {
    id: 'circuit-board',
    name: 'Circuit Board',
    category: 'Geometry',
    matrix: makeGrid(42, (r, c) => {
      if (r === 3 && c % 7 !== 3) return 2;
      if ((r === 1 || r === 5) && c % 7 >= 2 && c % 7 <= 5) return 3;
      if ((r === 1 || r === 5) && c % 7 === 2) return 4;
      if ((r === 2 || r === 4) && c % 7 === 5) return 2;
      return 0;
    })
  },
  {
    id: 'matrix-rain',
    name: 'Matrix Rain',
    category: 'Geometry',
    matrix: makeGrid(45, (r, c) => {
      if (c % 2 === 1) return 0;
      const head = (c * 5 + 3) % 7;
      const trail = (head - r + 7) % 7;
      if (trail === 0) return 4;
      if (trail === 1) return 3;
      if (trail === 2) return 2;
      if (trail === 3) return 1;
      return 0;
    })
  },
  {
    id: 'ripple-rings',
    name: 'Ripple Rings',
    category: 'Geometry',
    matrix: makeGrid(35, (r, c) => {
      const dist = Math.hypot((r - 3) * 1.4, (c - 17) * 0.7);
      const ring = Math.round(dist) % 3;
      return ring === 0 ? 4 : ring === 1 ? 2 : 0;
    })
  },
  {
    id: 'radar-sweep',
    name: 'Radar Sweep',
    category: 'Geometry',
    matrix: makeGrid(21, (r, c) => {
      const dx = c - 10;
      const dy = r - 3;
      const d = Math.hypot(dx * 0.6, dy);
      if (d > 3.5) return 0;
      if (Math.abs(d - 3.1) < 0.45) return 2;
      if (dx >= 0 && dy <= 0) return d < 1.2 ? 4 : 3;
      return 1;
    })
  },
  {
    id: 'pyramid-steps',
    name: 'Pyramids',
    category: 'Geometry',
    matrix: makeGrid(39, (r, c) => {
      const local = Math.abs((c % 13) - 6);
      if (local > r) return 0;
      return local === r ? 4 : r - local <= 2 ? 3 : 2;
    })
  },
  {
    id: 'staircase-up',
    name: 'Staircase Up',
    category: 'Geometry',
    matrix: makeGrid(28, (r, c) => {
      const step = Math.floor(c / 4);
      const targetR = 6 - step;
      if (r < targetR) return 0;
      return r === targetR ? 4 : 2;
    })
  },
  {
    id: 'staircase-down',
    name: 'Staircase Down',
    category: 'Geometry',
    matrix: makeGrid(28, (r, c) => {
      const step = Math.floor(c / 4);
      if (r < step) return 0;
      return r === step ? 4 : 2;
    })
  },
  {
    id: 'hourglass',
    name: 'Hourglass',
    category: 'Geometry',
    matrix: parsePattern([
      '444444444',
      '.3444443.',
      '..23432..',
      '...444...',
      '..23432..',
      '.3444443.',
      '444444444'
    ])
  },
  {
    id: 'infinity-loop',
    name: 'Infinity Loop',
    category: 'Geometry',
    matrix: parsePattern([
      '..343.....343..',
      '.4...4...4...4.',
      '4.....4.4.....4',
      '4......4......4',
      '4.....4.4.....4',
      '.4...4...4...4.',
      '..343.....343..'
    ])
  },
  {
    id: 'zigzag-pulse',
    name: 'Zigzag',
    category: 'Geometry',
    matrix: makeGrid(42, (r, c) => {
      const m = c % 12;
      const y = m < 6 ? m : 12 - m;
      return r === y ? 4 : Math.abs(r - y) === 1 ? 1 : 0;
    })
  },
  {
    id: 'bar-chart-up',
    name: 'Growth Chart',
    category: 'Geometry',
    matrix: makeGrid(32, (r, c) => {
      const idx = Math.floor(c / 4);
      if (c % 4 === 3) return 0;
      const h = Math.min(7, 1 + idx);
      const fromBottom = 6 - r;
      if (fromBottom >= h) return 0;
      return fromBottom === h - 1 ? 4 : 3;
    })
  },
  {
    id: 'stock-rally',
    name: 'Stock Rally',
    category: 'Geometry',
    matrix: makeGrid(42, (r, c) => {
      const trend = 6 - (c / 41) * 5.2 + Math.sin(c * 0.7) * 0.9;
      const dist = Math.abs(r - trend);
      if (dist < 0.6) return 4;
      if (r > trend) return 1;
      return 0;
    })
  },
  {
    id: 'gradient-lr',
    name: 'Gradient Sweep',
    category: 'Geometry',
    matrix: makeGrid(40, (_r, c, w) => 1 + Math.round((c / (w - 1)) * 3))
  },
  {
    id: 'gradient-center',
    name: 'Center Glow',
    category: 'Geometry',
    matrix: makeGrid(41, (r, c) => {
      const d = Math.hypot((c - 20) / 14, (r - 3) / 3.2);
      return d > 1.3 ? 0 : clampLevel(4 - Math.floor(d * 3));
    })
  },
  {
    id: 'gradient-tb',
    name: 'Aurora Fade',
    category: 'Geometry',
    matrix: makeGrid(40, (r, c) => {
      const wave = Math.sin(c * 0.25) * 0.8;
      return clampLevel(4 - Math.floor((r + wave) * 0.65));
    })
  },
  {
    id: 'thermal-heatmap',
    name: 'Heatmap',
    category: 'Geometry',
    matrix: makeGrid(44, (r, c) => {
      const v = (Math.sin(c * 0.28) + Math.cos(r * 0.85) + 2) / 4;
      return clampLevel(Math.round(v * 4));
    })
  },
  {
    id: 'barcode',
    name: 'Barcode',
    category: 'Geometry',
    matrix: makeGrid(38, (_r, c) => {
      const pattern = [4, 0, 4, 4, 0, 2, 0, 4, 0, 0, 4, 4, 0, 4, 0, 2, 4, 0, 4];
      return pattern[c % pattern.length];
    })
  },
  {
    id: 'morse-sos',
    name: 'Morse SOS',
    category: 'Geometry',
    matrix: parsePattern([
      '.............................',
      '.............................',
      '4.4.4...444.444.444...4.4.4..',
      '4.4.4...444.444.444...4.4.4..',
      '4.4.4...444.444.444...4.4.4..',
      '.............................',
      '.............................'
    ])
  },
  {
    id: 'binary-stream',
    name: 'Binary Stream',
    category: 'Geometry',
    matrix: renderTextToMatrix('0101101', { shade: 4, spacing: 1 })
  },
  {
    id: 'weave-grid',
    name: 'Basket Weave',
    category: 'Geometry',
    matrix: makeGrid(36, (r, c) => {
      const bx = Math.floor(c / 3) % 2;
      const by = Math.floor(r / 2) % 2;
      if (bx === by) return r % 2 === 0 ? 4 : 2;
      return c % 3 === 1 ? 3 : 1;
    })
  },
  {
    id: 'dot-matrix',
    name: 'Dot Matrix',
    category: 'Geometry',
    matrix: makeGrid(41, (r, c) => (r % 2 === 0 && c % 2 === 0 ? (c % 4 === 0 ? 4 : 2) : 0))
  },
  {
    id: 'cross-weave',
    name: 'Plus Grid',
    category: 'Geometry',
    matrix: makeGrid(39, (r, c) => {
      const x = c % 6;
      const y = r % 6;
      return (x === 2 && y >= 1 && y <= 3) || (y === 2 && x >= 1 && x <= 3) ? 4 : 0;
    })
  },
  {
    id: 'mirror-peaks',
    name: 'Mirror Waves',
    category: 'Geometry',
    matrix: makeGrid(44, (r, c) => {
      const m = Math.abs(3 - r);
      const h = Math.round(((Math.sin(c * 0.32) + 1) / 2) * 3);
      return m <= h ? clampLevel(4 - m) : 0;
    })
  }
];

const DEV_PRESETS: StarterPreset[] = [
  {
    id: 'docker-whale',
    name: 'Docker Whale',
    category: 'Dev',
    matrix: parsePattern([
      '....33.33........',
      '..33.33.33.33....',
      '..............4..',
      '4444444444444.44.',
      '4442444444444444.',
      '.4444444444444...',
      '..4444444444.....'
    ])
  },
  {
    id: 'tux-linux',
    name: 'Linux Tux',
    category: 'Dev',
    matrix: parsePattern([
      '...444...',
      '..41414..',
      '..44244..',
      '.4422244.',
      '442222244',
      '.4222224.',
      '.333.333.'
    ])
  },
  {
    id: 'rust-ferris',
    name: 'Rust Ferris',
    category: 'Dev',
    matrix: parsePattern([
      '4.......4',
      '44.444.44',
      '.4444444.',
      '441444144',
      '.4444444.',
      '4.44.44.4',
      '4..4.4..4'
    ])
  },
  {
    id: 'go-gopher',
    name: 'Go Gopher',
    category: 'Dev',
    matrix: parsePattern([
      '44.....44',
      '.4444444.',
      '421444214',
      '444424444',
      '4442.2444',
      '.4444444.',
      '..44.44..'
    ])
  },
  {
    id: 'python-snakes',
    name: 'Python Snakes',
    category: 'Dev',
    matrix: parsePattern([
      '..44444..',
      '..41444..',
      '444444422',
      '4444.2222',
      '442222222',
      '..22212..',
      '..22222..'
    ])
  },
  {
    id: 'react-atom',
    name: 'React Atom',
    category: 'Dev',
    matrix: parsePattern([
      '..2.....2..',
      '.2.3...3.2.',
      '2...3.3...2',
      '2....4....2',
      '2...3.3...2',
      '.2.3...3.2.',
      '..2.....2..'
    ])
  },
  {
    id: 'k8s-helm',
    name: 'Kubernetes Helm',
    category: 'Dev',
    matrix: parsePattern([
      '....4....',
      '.4.343.4.',
      '..42424..',
      '444444444',
      '..42424..',
      '.4.343.4.',
      '....4....'
    ])
  },
  {
    id: 'git-metro',
    name: 'Git Commit Graph',
    category: 'Dev',
    matrix: parsePattern([
      '........42222422224..................',
      '.......2...........2.................',
      '4222242222242222242242222422222422224',
      '.................2............2......',
      '..................422224222224.......',
      '.....................................',
      '.....................................'
    ])
  },
  {
    id: 'pull-request',
    name: 'Pull Request',
    category: 'Dev',
    matrix: parsePattern([
      '44......2.44.',
      '44.....24444.',
      '2.......2.44.',
      '2..........2.',
      '2..........2.',
      '44........44.',
      '44........44.'
    ])
  },
  {
    id: 'git-rebase',
    name: 'Git Rebase',
    category: 'Dev',
    matrix: parsePattern([
      '...................................',
      '....222222222222222222222222222....',
      '...2...........................4...',
      '44222244222244222244222244222244444',
      '44....44....44....44....44.....4...',
      '...................................',
      '...................................'
    ])
  },
  {
    id: 'git-cherry-pick',
    name: 'Cherry Pick',
    category: 'Dev',
    matrix: parsePattern([
      '..........4..........',
      '.........444.........',
      '..........4..........',
      '222442222242222244222',
      '...................2.',
      '........11411111111..',
      '.....................'
    ])
  },
  {
    id: 'microchip-cpu',
    name: 'Microchip CPU',
    category: 'Dev',
    matrix: parsePattern([
      '..2.2.2..',
      '.4444444.',
      '242222242',
      '242444242',
      '242222242',
      '.4444444.',
      '..2.2.2..'
    ])
  },
  {
    id: 'server-rack',
    name: 'Server Rack',
    category: 'Dev',
    matrix: parsePattern([
      '33333333333',
      '34.4..22223',
      '33333333333',
      '34.2..22223',
      '33333333333',
      '34.4..22223',
      '33333333333'
    ])
  },
  {
    id: 'database-sql',
    name: 'SQL Database',
    category: 'Dev',
    matrix: parsePattern([
      '.4444444.',
      '422222224',
      '444444444',
      '422222224',
      '444444444',
      '422222224',
      '.4444444.'
    ])
  },
  {
    id: 'db-cluster',
    name: 'DB Replication',
    category: 'Dev',
    matrix: parsePattern([
      '.4444............3333.',
      '422224...2222...322223',
      '444444..2....2..333333',
      '422224.2......2.......',
      '444444..2....2..333333',
      '422224...2222...322223',
      '.4444............3333.'
    ])
  },
  {
    id: 'neural-network',
    name: 'Neural Network',
    category: 'Dev',
    matrix: parsePattern([
      '44....11..44....11....',
      '44..11..1144..11..1144',
      '..11......11........44',
      '44....11..44....11....',
      '44..11..1144..11..1144',
      '..11......11........44',
      '44........44..........'
    ])
  },
  {
    id: 'ai-transformer',
    name: 'AI Transformer',
    category: 'Dev',
    matrix: parsePattern([
      '2222222222222222222222222',
      '2.......................2',
      '2.4444..4444..4444..44442',
      '4.42242242242242242242244',
      '2.4444..4444..4444..44442',
      '2.......................2',
      '2222222222222222222222222'
    ])
  },
  {
    id: 'gpu-tensor',
    name: 'GPU Tensor Core',
    category: 'Dev',
    matrix: parsePattern([
      '44.44.44.44.44.44',
      '44.44.44.44.44.44',
      '.................',
      '33.33.33.33.33.33',
      '33.33.33.33.33.33',
      '.................',
      '22.22.22.22.22.22'
    ])
  },
  {
    id: 'terminal-window',
    name: 'Terminal Window',
    category: 'Dev',
    matrix: parsePattern([
      '424242222222222',
      '2.............2',
      '2..4..........2',
      '2...4...4444..2',
      '2..4..........2',
      '2.............2',
      '222222222222222'
    ])
  },
  {
    id: 'code-editor-ide',
    name: 'Code Editor',
    category: 'Dev',
    matrix: parsePattern([
      '3333333333333333333',
      '3223..4444.2222...3',
      '3223....333333....3',
      '3223......44444...3',
      '3223....2222.444..3',
      '3223..44444.......3',
      '3333333333333333333'
    ])
  },
  {
    id: 'vim-buffer',
    name: 'Vim Buffer',
    category: 'Dev',
    matrix: parsePattern([
      '44444444.2222....',
      '..3333333333.....',
      '4444.............',
      '2................',
      '2................',
      '2................',
      '44442222222222444'
    ])
  },
  {
    id: 'code-diff',
    name: 'Git Diff +/-',
    category: 'Dev',
    matrix: parsePattern([
      '222..222222222222',
      '.................',
      '.4...444444444444',
      '444..444444444...',
      '.4...444444444444',
      '.................',
      '222..222222222...'
    ])
  },
  {
    id: 'ci-pipeline',
    name: 'CI/CD Pipeline',
    category: 'Dev',
    matrix: parsePattern([
      '.444.....444.....444.....444.',
      '44444...44444...44444...44444',
      '44244222442442224424422244244',
      '44444...44444...44444...44444',
      '.444.....444.....444.....444.',
      '.............................',
      '.............................'
    ])
  },
  {
    id: 'uptime-bars',
    name: 'Uptime 99.9%',
    category: 'Dev',
    matrix: makeGrid(43, (r, c) => {
      if (c % 2 === 1) return 0;
      if (r === 0 || r === 6) return 0;
      if (c === 24) return 1;
      return r === 1 ? 4 : 3;
    })
  },
  {
    id: 'api-gateway',
    name: 'API Gateway',
    category: 'Dev',
    matrix: parsePattern([
      '..............222444',
      '.............2...444',
      '444...4444..2.......',
      '44422242242222222444',
      '444...4444..2....444',
      '.............2......',
      '..............222444'
    ])
  },
  {
    id: 'load-balancer',
    name: 'Load Balancer',
    category: 'Dev',
    matrix: parsePattern([
      '...........222444',
      '..........2...444',
      '2222244..2.......',
      '.....442222222444',
      '2222244..2....444',
      '..........2......',
      '...........222444'
    ])
  },
  {
    id: 'container-pods',
    name: 'Pod Cluster',
    category: 'Dev',
    matrix: parsePattern([
      '444.444.444.444.444',
      '424.424.424.424.424',
      '444.444.444.444.444',
      '...................',
      '333.333.333.333.333',
      '313.313.313.313.313',
      '333.333.333.333.333'
    ])
  },
  {
    id: 'cloud-sync',
    name: 'Cloud Sync',
    category: 'Dev',
    matrix: parsePattern([
      '....33333....',
      '..333333333..',
      '.33343332333.',
      '3334443222333',
      '3333433323333',
      '.33333333333.',
      '.............'
    ])
  },
  {
    id: 'mech-keyboard',
    name: 'Mech Keyboard',
    category: 'Dev',
    matrix: parsePattern([
      '222222222222222222222',
      '2.4.4.4.4.4.4.4.4.4.2',
      '2.3.3.3.3.3.3.3.3.3.2',
      '2.4.4.4.4.4.4.4.4.4.2',
      '2.3.3.444444444.3.3.2',
      '222222222222222222222',
      '.....................'
    ])
  },
  {
    id: 'dev-laptop',
    name: 'Dev Laptop',
    category: 'Dev',
    matrix: parsePattern([
      '..333333333..',
      '..3444.22.3..',
      '..3..4444.3..',
      '..3.333...3..',
      '..333333333..',
      '.44444444444.',
      '4444444444444'
    ])
  },
  {
    id: 'dual-monitors',
    name: 'Dual Monitors',
    category: 'Dev',
    matrix: parsePattern([
      '333333333..333333333',
      '344422..3..3..4444.3',
      '3..3333.3..3.222...3',
      '34444...3..3..3333.3',
      '333333333..333333333',
      '....4..........4....',
      '..44444......44444..'
    ])
  },
  {
    id: 'floppy-disk',
    name: 'Floppy Disk',
    category: 'Dev',
    matrix: parsePattern([
      '44444444.',
      '422442444',
      '422442444',
      '444444444',
      '442222244',
      '442444244',
      '444444444'
    ])
  },
  {
    id: 'usb-trident',
    name: 'USB Symbol',
    category: 'Dev',
    matrix: parsePattern([
      '.......444....',
      '......2.......',
      '....22........',
      '44222222222244',
      '.......22.....',
      '.........2....',
      '..........444.'
    ])
  },
  {
    id: 'wifi-signal',
    name: 'Wi-Fi Signal',
    category: 'Dev',
    matrix: parsePattern([
      '..3333333..',
      '.3.......3.',
      '...44444...',
      '..4.....4..',
      '....444....',
      '.....4.....',
      '.....4.....'
    ])
  },
  {
    id: 'ssh-keypair',
    name: 'SSH Keypair',
    category: 'Dev',
    matrix: parsePattern([
      '.444...........',
      '4...44444444444',
      '.444.......4.4.',
      '...............',
      '...........222.',
      '22222222222...2',
      '.2.2.......222.'
    ])
  },
  {
    id: 'firewall-shield',
    name: 'Firewall',
    category: 'Dev',
    matrix: parsePattern([
      '33.33.33...44444.',
      '33.33.33..4422244',
      '.33.33.3..4424244',
      '33.33.33..4422244',
      '33.33.33...44444.',
      '.33.33.3....444..',
      '33.33.33.....4...'
    ])
  },
  {
    id: 'bug-squash',
    name: 'Debugger',
    category: 'Dev',
    matrix: parsePattern([
      '..33333.....',
      '.3..4..3....',
      '3.44444.3...',
      '3..444..3...',
      '.3.4.4.34...',
      '..33333..44.',
      '..........44'
    ])
  },
  {
    id: 'curly-braces',
    name: 'Curly Braces',
    category: 'Dev',
    matrix: parsePattern([
      '..44.........44..',
      '.4.............4.',
      '.4.............4.',
      '4...4..4..4.....4',
      '.4.............4.',
      '.4.............4.',
      '..44.........44..'
    ])
  },
  {
    id: 'lambda-fp',
    name: 'Lambda Func',
    category: 'Dev',
    matrix: parsePattern([
      '.44....',
      '...4...',
      '...4...',
      '..4.4..',
      '.4...4.',
      '4.....4',
      '4.....4'
    ])
  },
  {
    id: 'packet-stream',
    name: 'Packet Stream',
    category: 'Dev',
    matrix: parsePattern([
      '444.......................444',
      '424.......................424',
      '444..44...33...22...44....444',
      '444..44...33...22...44....444',
      '444.......................444',
      '424.......................424',
      '444.......................444'
    ])
  },
  {
    id: 'memory-heap',
    name: 'Memory Heap',
    category: 'Dev',
    matrix: parsePattern([
      '44444.222.4444444.3333.22.444',
      '44444.222.4444444.3333.22.444',
      '.............................',
      '222.444444.333.22222.4444.333',
      '222.444444.333.22222.4444.333',
      '.............................',
      '33333.444.2222.444444.333.444'
    ])
  },
  {
    id: 'dev-coffee-code',
    name: 'Coffee & Code',
    category: 'Dev',
    matrix: parsePattern([
      '.2.2...............4.....',
      '............4.....4....4.',
      '444444.....4.....4......4',
      '4444444...4.....4.......4',
      '4444444....4...4.......4.',
      '444444......4.4.......4..',
      '.4444....................'
    ])
  }
];

const BANNER_PRESETS: StarterPreset[] = [
  textPreset('gitstamp', 'GITSTAMP', 'Banners', 'GITSTAMP'),
  textPreset('gitstamp-glow', 'GITSTAMP Glow', 'Banners', 'GITSTAMP', { gradient: 'center' }),
  textPreset('ship-it', 'SHIP IT', 'Banners', 'SHIP IT'),
  textPreset('build', 'BUILD', 'Banners', 'BUILD'),
  textPreset('build-fade', 'BUILD Fade', 'Banners', 'BUILD', { gradient: 'horizontal' }),
  textPreset('hire-me', 'HIRE ME', 'Banners', 'HIRE ME'),
  textPreset('hi-2027', 'HI 2027', 'Banners', 'HI 2027'),
  textPreset('hi-2027-glow', 'HI 2027 Glow', 'Banners', 'HI 2027', { gradient: 'center' }),
  textPreset('year-2027', '2027', 'Banners', '2027'),
  textPreset('year-2026', '2026', 'Banners', '2026'),
  textPreset('year-2025', '2025', 'Banners', '2025'),
  textPreset('year-2024', '2024', 'Banners', '2024'),
  textPreset('year-2023', '2023', 'Banners', '2023'),
  textPreset('year-2022', '2022', 'Banners', '2022'),
  textPreset('gm', 'GM!', 'Banners', 'GM!'),
  textPreset('lfg', 'LFG!', 'Banners', 'LFG!'),
  textPreset('ship-fast', 'SHIP!', 'Banners', 'SHIP!'),
  textPreset('focus', 'FOCUS', 'Banners', 'FOCUS'),
  textPreset('create', 'CREATE', 'Banners', 'CREATE'),
  textPreset('dream', 'DREAM', 'Banners', 'DREAM'),
  textPreset('maker', 'MAKER', 'Banners', 'MAKER'),
  textPreset('founder', 'FOUNDER', 'Banners', 'FOUNDER'),
  textPreset('builder', 'BUILDER', 'Banners', 'BUILDER'),
  textPreset('engineer', 'ENGINEER', 'Banners', 'ENGINEER'),
  textPreset('designer', 'DESIGN', 'Banners', 'DESIGN'),
  textPreset('hacker', 'HACKER', 'Banners', 'HACKER'),
  textPreset('artist', 'ARTIST', 'Banners', 'ARTIST'),
  textPreset('welcome', 'WELCOME', 'Banners', 'WELCOME'),
  textPreset('thanks', 'THANKS!', 'Banners', 'THANKS!'),
  textPreset('keep-on', 'KEEP ON', 'Banners', 'KEEP ON'),
  textPreset('no-stop', 'NO STOP', 'Banners', 'NO STOP'),
  textPreset('lets-go', 'LETS GO', 'Banners', 'LETS GO'),
  textPreset('day-one', 'DAY ONE', 'Banners', 'DAY ONE'),
  textPreset('vibe', 'VIBE', 'Banners', 'VIBE'),
  textPreset('craft', 'CRAFT', 'Banners', 'CRAFT'),
  textPreset('zen', 'ZEN', 'Banners', 'ZEN'),
  textPreset('hi-there', 'HI!', 'Banners', 'HI!')
];

const FRAMED_PRESETS: StarterPreset[] = [
  {
    id: 'framed-2027',
    name: '[ 2027 ]',
    category: 'Framed',
    matrix: wrapBrackets(renderTextToMatrix('2027', { shade: 4, spacing: 1 }))
  },
  {
    id: 'framed-hi-2027',
    name: '[ HI 2027 ]',
    category: 'Framed',
    matrix: wrapBrackets(renderTextToMatrix('HI 2027', { shade: 4, spacing: 1 }))
  },
  {
    id: 'framed-2026',
    name: '[ 2026 ]',
    category: 'Framed',
    matrix: wrapBrackets(renderTextToMatrix('2026', { shade: 4, spacing: 1 }))
  },
  {
    id: 'framed-dev',
    name: '[ DEV ]',
    category: 'Framed',
    matrix: wrapBrackets(renderTextToMatrix('DEV', { shade: 4, spacing: 1 }))
  },
  {
    id: 'framed-pro',
    name: '[ PRO ]',
    category: 'Framed',
    matrix: wrapBrackets(renderTextToMatrix('PRO', { shade: 4, spacing: 1 }))
  },
  {
    id: 'framed-ai',
    name: '[ AI ]',
    category: 'Framed',
    matrix: wrapBrackets(renderTextToMatrix('AI', { shade: 4, spacing: 1 }))
  },
  {
    id: 'chevron-code',
    name: '< CODE >',
    category: 'Framed',
    matrix: wrapChevrons(renderTextToMatrix('CODE', { shade: 4, spacing: 1 }))
  },
  {
    id: 'chevron-ship',
    name: '< SHIP >',
    category: 'Framed',
    matrix: wrapChevrons(renderTextToMatrix('SHIP', { shade: 4, spacing: 1 }))
  },
  {
    id: 'chevron-2027',
    name: '< 2027 >',
    category: 'Framed',
    matrix: wrapChevrons(renderTextToMatrix('2027', { shade: 4, spacing: 1 }))
  },
  {
    id: 'heart-hi-heart',
    name: 'Heart HI',
    category: 'Framed',
    matrix: combineHorizontal([HEART_BASE, renderTextToMatrix('HI', { shade: 4, spacing: 1 }), HEART_BASE], 2)
  },
  {
    id: 'star-2027-star',
    name: 'Star 2027',
    category: 'Framed',
    matrix: combineHorizontal([STAR_BASE, renderTextToMatrix('2027', { shade: 4, spacing: 1 }), STAR_BASE], 2)
  },
  {
    id: 'crown-dev-crown',
    name: 'Crown DEV',
    category: 'Framed',
    matrix: combineHorizontal([CROWN_BASE, renderTextToMatrix('DEV', { shade: 4, spacing: 1 }), CROWN_BASE], 2)
  },
  {
    id: 'octo-git-octo',
    name: 'Octo GIT',
    category: 'Framed',
    matrix: combineHorizontal([OCTOCAT_BASE, renderTextToMatrix('GIT', { shade: 4, spacing: 1 }), OCTOCAT_BASE], 2)
  },
  {
    id: 'loading-25',
    name: 'Loading 25%',
    category: 'Framed',
    matrix: makeLoadingBar(25)
  },
  {
    id: 'loading-50',
    name: 'Loading 50%',
    category: 'Framed',
    matrix: makeLoadingBar(50)
  },
  {
    id: 'loading-75',
    name: 'Loading 75%',
    category: 'Framed',
    matrix: makeLoadingBar(75)
  },
  {
    id: 'loading-100',
    name: 'Loading 100%',
    category: 'Framed',
    matrix: makeLoadingBar(100)
  },
  {
    id: 'arrow-right',
    name: 'Arrow Right',
    category: 'Framed',
    matrix: parsePattern([
      '........4....',
      '.........44..',
      '444444444444.',
      '4444444444444',
      '444444444444.',
      '.........44..',
      '........4....'
    ])
  },
  {
    id: 'arrow-left',
    name: 'Arrow Left',
    category: 'Framed',
    matrix: parsePattern([
      '....4........',
      '..44.........',
      '.444444444444',
      '4444444444444',
      '.444444444444',
      '..44.........',
      '....4........'
    ])
  },
  {
    id: 'double-arrow',
    name: 'Double Arrow',
    category: 'Framed',
    matrix: parsePattern([
      '...4.........4...',
      '..44.........44..',
      '.444444444444444.',
      '44444444444444444',
      '.444444444444444.',
      '..44.........44..',
      '...4.........4...'
    ])
  },
  {
    id: 'solid-frame',
    name: 'Solid Frame',
    category: 'Framed',
    matrix: makeGrid(34, (r, c, w) => (r === 0 || r === 6 || c === 0 || c === w - 1 ? 4 : 0))
  },
  {
    id: 'dotted-frame',
    name: 'Dotted Frame',
    category: 'Framed',
    matrix: makeGrid(35, (r, c, w) =>
      (r === 0 || r === 6) && c % 2 === 0
        ? 4
        : (c === 0 || c === w - 1) && r % 2 === 0
          ? 4
          : 0
    )
  },
  {
    id: 'corner-brackets',
    name: 'Corner Frame',
    category: 'Framed',
    matrix: makeGrid(32, (r, c, w) => {
      const topOrBottom = r === 0 || r === 6;
      const leftOrRight = c === 0 || c === w - 1;
      if (topOrBottom && (c < 4 || c >= w - 4)) return 4;
      if (leftOrRight && (r < 2 || r > 4)) return 4;
      return 0;
    })
  },
  {
    id: 'ribbon-divider',
    name: 'Sparkle Bar',
    category: 'Framed',
    matrix: makeGrid(39, (r, c) => {
      if (r === 3) return c % 4 === 0 ? 4 : 2;
      if ((r === 2 || r === 4) && c % 8 === 0) return 3;
      if ((r === 1 || r === 5) && c % 16 === 0) return 2;
      return 0;
    })
  }
];

const SPACE_PRESETS: StarterPreset[] = [
  {
    id: 'saturn',
    name: 'Saturn',
    category: 'Space',
    matrix: parsePattern([
      '.....444.....',
      '....44444..2.',
      '...44444422..',
      '224444442....',
      '.2244444.....',
      '....444......',
      '.............'
    ])
  },
  {
    id: 'rocket-squad',
    name: 'Rocket Squad',
    category: 'Space',
    matrix: tileMatrix(ROCKET_BASE, 3, 2)
  },
  {
    id: 'rocket-vertical',
    name: 'Liftoff',
    category: 'Space',
    matrix: parsePattern([
      '...4...',
      '..444..',
      '..424..',
      '.44444.',
      '4444444',
      '.3.4.3.',
      '..2.2..'
    ])
  },
  {
    id: 'space-station',
    name: 'Space Station',
    category: 'Space',
    matrix: parsePattern([
      '444.......444',
      '424...4...424',
      '444..444..444',
      '4444442444444',
      '444..444..444',
      '424...4...424',
      '444.......444'
    ])
  },
  {
    id: 'satellite',
    name: 'Satellite',
    category: 'Space',
    matrix: parsePattern([
      '44.......',
      '44.3.....',
      '..344....',
      '...443...',
      '....443..',
      '.....3.44',
      '.......44'
    ])
  },
  {
    id: 'shooting-star',
    name: 'Shooting Star',
    category: 'Space',
    matrix: parsePattern([
      '................4..',
      '............23.444.',
      '........12344444444',
      '....1122334444.444.',
      '1122.............4.',
      '...................',
      '...................'
    ])
  },
  {
    id: 'comet-tail',
    name: 'Comet Tail',
    category: 'Space',
    matrix: parsePattern([
      '....................44.',
      '.............1234444444',
      '......1122334444444444.',
      '11223344444444444444...',
      '......1122334444.......',
      '.......................',
      '.......................'
    ])
  },
  {
    id: 'galaxy-spiral',
    name: 'Galaxy Spiral',
    category: 'Space',
    matrix: makeGrid(31, (r, c) => {
      const dx = (c - 15) * 0.55;
      const dy = r - 3;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.8) return 4;
      const angle = Math.atan2(dy, dx);
      const arm = Math.sin(angle * 2 + dist * 1.4);
      if (dist > 4.2) return 0;
      return arm > 0.35 ? clampLevel(4 - dist * 0.55) : 0;
    })
  },
  {
    id: 'starfield',
    name: 'Starfield',
    category: 'Space',
    matrix: makeGrid(45, (r, c) => {
      const hash = (r * 37 + c * 17 + r * c * 13) % 29;
      if (hash === 0) return 4;
      if (hash === 7) return 3;
      if (hash === 14 || hash === 21) return 1;
      return 0;
    })
  },
  {
    id: 'constellation',
    name: 'Constellation',
    category: 'Space',
    matrix: parsePattern([
      '...4.............4.......',
      '....1...........1.1......',
      '.....1...4.....1...1.....',
      '......1.1.1...4.....4....',
      '.......4...1.1...........',
      '............4............',
      '.........................'
    ])
  },
  {
    id: 'moon-phases',
    name: 'Moon Phases',
    category: 'Space',
    matrix: parsePattern([
      '.111...224...444...422...111.',
      '1...1.2..44.44444.44..2.1...1',
      '1...1.2..44.44444.44..2.1...1',
      '1...1.2..44.44444.44..2.1...1',
      '1...1.2..44.44444.44..2.1...1',
      '.111...224...444...422...111.',
      '.............................'
    ])
  },
  {
    id: 'solar-eclipse',
    name: 'Solar Eclipse',
    category: 'Space',
    matrix: parsePattern([
      '....23432....',
      '..234...432..',
      '.34.......43.',
      '44.........44',
      '.34.......43.',
      '..234...432..',
      '....23432....'
    ])
  },
  {
    id: 'asteroid-belt',
    name: 'Asteroid Belt',
    category: 'Space',
    matrix: makeGrid(44, (r, c) => {
      const band = Math.abs(r - (3 + Math.sin(c * 0.22) * 1.4));
      if (band > 1.2) return 0;
      const h = (c * 11 + r * 7) % 5;
      return h === 0 ? 4 : h === 2 ? 3 : h === 4 ? 1 : 0;
    })
  },
  {
    id: 'portal-vortex',
    name: 'Portal Vortex',
    category: 'Space',
    matrix: makeGrid(23, (r, c) => {
      const d = Math.hypot((c - 11) * 0.55, r - 3);
      if (d < 1.1) return 1;
      if (d < 2.0) return 4;
      if (d < 2.9) return 3;
      if (d < 3.6) return 2;
      return 0;
    })
  },
  {
    id: 'laser-beam',
    name: 'Laser Beam',
    category: 'Space',
    matrix: makeGrid(44, (r, c) => {
      if (c < 4) return r >= 1 && r <= 5 ? 3 : 0;
      if (r === 3) return 4;
      if (r === 2 || r === 4) return c % 2 === 0 ? 2 : 1;
      return 0;
    })
  },
  {
    id: 'cyber-grid',
    name: 'Cyber Grid',
    category: 'Space',
    matrix: makeGrid(41, (r, c) => {
      if (r === 0 || r === 6) return 2;
      if (r === 3) return 4;
      return c % 5 === 0 ? 3 : 0;
    })
  },
  {
    id: 'robot-face',
    name: 'Robot Face',
    category: 'Space',
    matrix: parsePattern([
      '...4...',
      '.44444.',
      '4424244',
      '4444444',
      '4422244',
      '.44444.',
      '.......'
    ])
  },
  {
    id: 'mech-head',
    name: 'Mech Visor',
    category: 'Space',
    matrix: parsePattern([
      '..44444..',
      '.4444444.',
      '441111144',
      '444444444',
      '.4433344.',
      '..44444..',
      '...3.3...'
    ])
  },
  {
    id: 'radar-dish',
    name: 'Deep Space Dish',
    category: 'Space',
    matrix: parsePattern([
      '4......4.',
      '44....4..',
      '.44..4...',
      '..444....',
      '...44....',
      '..4444...',
      '.444444..'
    ])
  },
  {
    id: 'warp-speed',
    name: 'Warp Speed',
    category: 'Space',
    matrix: makeGrid(45, (r, c) => {
      const dist = Math.abs(c - 22);
      if (dist < 3) return 0;
      if ((r + dist) % 4 === 0 && dist > 6) return 4;
      if ((r * 2 + dist) % 5 === 0) return 2;
      return 0;
    })
  },
  {
    id: 'orbital-ring',
    name: 'Orbital Ring',
    category: 'Space',
    matrix: makeGrid(35, (r, c) => {
      const dx = (c - 17) / 14;
      const dy = (r - 3) / 2.6;
      const d = Math.hypot(dx, dy);
      if (Math.abs(d - 1) < 0.18) return 4;
      if (Math.hypot((c - 17) * 0.5, r - 3) < 1.5) return 3;
      return 0;
    })
  },
  {
    id: 'nebula-cloud',
    name: 'Nebula',
    category: 'Space',
    matrix: makeGrid(43, (r, c) => {
      const v = Math.sin(c * 0.22 + r * 0.6) * Math.cos(c * 0.11 - r * 0.4);
      if (v > 0.55) return 4;
      if (v > 0.25) return 3;
      if (v > 0.05) return 2;
      if (v > -0.15) return 1;
      return 0;
    })
  },
  textPreset('mars', 'MARS', 'Space', 'MARS', { gradient: 'horizontal' }),
  textPreset('nasa-style', 'ORBIT', 'Space', 'ORBIT', { gradient: 'center' })
];

export const STARTER_PRESETS: StarterPreset[] = [
  ...ICON_PRESETS,
  ...GAMING_PRESETS,
  ...NATURE_PRESETS,
  ...GEOMETRY_PRESETS,
  ...DEV_PRESETS,
  ...BANNER_PRESETS,
  ...FRAMED_PRESETS,
  ...SPACE_PRESETS
];
