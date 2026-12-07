import type { ContributionLevel, Matrix, ProcessingMode } from '../types';
import { clampLevel } from './matrix-utils';
import { calculateOtsu, computeLuminanceHistogram } from './otsu';

export interface ProcessedImageResult {
  matrix: Matrix;
  detectedMode: 'bicolor' | 'grayscale';
  calculatedThreshold: number;
  hasTransparency: boolean;
  width: number;
  height: number;
  separability: number;
  suggestedInvert: boolean;
}

export interface ImageProcessingOptions {
  mode: ProcessingMode;
  threshold?: number;
  invert?: boolean;
  customWidth?: number;
  autoDetectInvert?: boolean;
}

type Rgb = readonly [number, number, number];
interface Bounds { minX: number; minY: number; maxX: number; maxY: number }
interface Polarity { perimeterIsDark: boolean; hasAlphaBackground: boolean; hasUniformBorder: boolean; bgRgb: Rgb }
interface CellSample { lum: number; avgAlpha: number; effAlpha: number }
interface GridSampleContext {
  data: Uint8ClampedArray;
  analysisW: number;
  useDist: boolean;
  bg: Rgb;
  foregroundIsDark: boolean;
}

type QuantizeStrategy =
  | { kind: 'alpha-mask'; threshold: number; invert: boolean }
  | { kind: 'alpha-coverage'; gamma: number; invert: boolean }
  | { kind: 'bicolor'; threshold: number; invert: boolean }
  | { kind: 'grayscale'; minLum: number; span: number; gamma: number; invert: boolean; cutoffs: number[]; transparent: boolean };

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const luma = (r: number, g: number, b: number): number => Math.round(0.299 * r + 0.587 * g + 0.114 * b);
const rgbAt = (data: Uint8ClampedArray, idx: number): [number, number, number, number] => [
  data[idx] ?? 0,
  data[idx + 1] ?? 0,
  data[idx + 2] ?? 0,
  data[idx + 3] ?? 0
];
const manhattanBg = (r: number, g: number, b: number, bg: Rgb): number =>
  Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
const sortAsc = (nums: number[]): number[] => nums.toSorted((a, b) => a - b);

function colorDistance(r1: number, g1: number, b1: number, bg: Rgb): number {
  const rMean = (r1 + bg[0]) * 0.5;
  const dr = r1 - bg[0];
  const dg = g1 - bg[1];
  const db = b1 - bg[2];
  const raw = Math.sqrt((2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db);
  return Math.min(255, Math.round((raw / 765) * 255));
}

function percentile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  return sorted[clamp(Math.floor(sorted.length * ratio), 0, sorted.length - 1)] ?? 0;
}

export async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      const img = new Image();
      img.addEventListener('load', () => resolve(img));
      img.addEventListener('error', () => reject(new Error('Failed to load image')));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    });
    reader.addEventListener('error', () => reject(new Error('Failed to read file')));
    reader.readAsDataURL(file);
  });
}

export function detectTransparency(imageData: ImageData): boolean {
  let transparent = 0;
  for (let i = 3; i < imageData.data.length; i += 4) {
    if ((imageData.data[i] ?? 255) < 240) transparent++;
  }
  return transparent > (imageData.data.length / 4) * 0.02;
}

function analyzePolarity(data: Uint8ClampedArray, w: number, h: number): Polarity {
  let transparent = 0;
  const lums: number[] = [];
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const sample = (idx: number): void => {
    const [r, g, b, a] = rgbAt(data, idx);
    if (a < 128) {
      transparent++;
      return;
    }
    rs.push(r);
    gs.push(g);
    bs.push(b);
    lums.push(luma(r, g, b));
  };

  for (let x = 0; x < w; x++) {
    sample(x * 4);
    if (h > 1) sample(((h - 1) * w + x) * 4);
  }
  for (let y = 1; y < h - 1; y++) {
    sample(y * w * 4);
    if (w > 1) sample((y * w + (w - 1)) * 4);
  }

  const hasAlphaBackground = transparent > Math.max(1, transparent + lums.length) * 0.35;
  if (hasAlphaBackground || lums.length === 0) {
    return { perimeterIsDark: false, hasAlphaBackground, hasUniformBorder: false, bgRgb: [255, 255, 255] };
  }

  const bgRgb: Rgb = [percentile(sortAsc(rs), 0.5), percentile(sortAsc(gs), 0.5), percentile(sortAsc(bs), 0.5)];
  const matching = rs.filter((r, i) => manhattanBg(r, gs[i] ?? 0, bs[i] ?? 0, bgRgb) <= 36).length;
  return {
    perimeterIsDark: percentile(sortAsc(lums), 0.5) < 120,
    hasAlphaBackground: false,
    hasUniformBorder: matching >= rs.length * 0.8,
    bgRgb
  };
}

function isContentPixel(data: Uint8ClampedArray, idx: number, polarity: Polarity): boolean {
  const [r, g, b, a] = rgbAt(data, idx);
  return polarity.hasAlphaBackground ? a >= 24 : a >= 128 && manhattanBg(r, g, b, polarity.bgRgb) > 36;
}

function detectBounds(data: Uint8ClampedArray, w: number, h: number, polarity: Polarity): Bounds {
  const full: Bounds = { minX: 0, minY: 0, maxX: w - 1, maxY: h - 1 };
  if (!polarity.hasAlphaBackground && !polarity.hasUniformBorder) return full;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isContentPixel(data, (y * w + x) * 4, polarity)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX - minX + 1 >= 2 && maxY - minY + 1 >= 2 ? { minX, minY, maxX, maxY } : full;
}

function drawScaled(img: HTMLImageElement, origW: number, origH: number): HTMLCanvasElement {
  let scale = Math.min(1, 256 / Math.max(1, origW, origH));
  if (Math.round(origH * scale) < Math.min(origH, 56)) {
    scale = Math.min(1, Math.min(origH, 56) / Math.max(1, origH));
  }
  let targetW = Math.max(1, Math.round(origW * scale));
  let targetH = Math.max(1, Math.round(origH * scale));
  if (targetW > 512) {
    targetH = Math.max(1, Math.round(targetH * (512 / targetW)));
    targetW = 512;
  }

  let source: CanvasImageSource = img;
  let curW = origW;
  let curH = origH;
  while (curW > targetW * 2 || curH > targetH * 2) {
    const nextW = Math.max(targetW, Math.round(curW / 2));
    const nextH = Math.max(targetH, Math.round(curH / 2));
    const step = document.createElement('canvas');
    step.width = nextW;
    step.height = nextH;
    const ctx = step.getContext('2d', { willReadFrequently: true });
    if (!ctx) break;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, nextW, nextH);
    source = step;
    curW = nextW;
    curH = nextH;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not create analysis canvas context');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return canvas;
}

function computeDistanceHistogram(data: Uint8ClampedArray, bg: Rgb): { histogram: number[]; range: number } {
  const histogram = Array.from({ length: 256 }, () => 0);
  let minVal = 255;
  let maxVal = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const [r, g, b, a] = rgbAt(data, i);
    if (a < 128) continue;
    const inv = 255 - colorDistance(r, g, b, bg);
    histogram[inv] = (histogram[inv] ?? 0) + 1;
    minVal = Math.min(minVal, inv);
    maxVal = Math.max(maxVal, inv);
  }
  return { histogram, range: Math.max(0, maxVal - minVal) };
}

function nearestCentroid(value: number, centroids: number[]): number {
  let best = 0;
  let bestDist = Math.abs(value - (centroids[0] ?? 0));
  for (let j = 1; j < centroids.length; j++) {
    const dist = Math.abs(value - (centroids[j] ?? 0));
    if (dist < bestDist) {
      bestDist = dist;
      best = j;
    }
  }
  return best;
}

function stepKMeans(sorted: number[], centroids: number[]): boolean {
  const k = centroids.length;
  const sums = Array.from({ length: k }, () => 0);
  const counts = Array.from({ length: k }, () => 0);
  for (const v of sorted) {
    const idx = nearestCentroid(v, centroids);
    sums[idx] = (sums[idx] ?? 0) + v;
    counts[idx] = (counts[idx] ?? 0) + 1;
  }
  let moved = false;
  for (let j = 0; j < k; j++) {
    const count = counts[j] ?? 0;
    if (count === 0) continue;
    const next = (sums[j] ?? 0) / count;
    if (Math.abs(next - (centroids[j] ?? 0)) > 0.001) moved = true;
    centroids[j] = next;
  }
  return moved;
}

function midpointsFromCentroids(ordered: number[], fallback: number[]): number[] {
  const cutoffs: number[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i] ?? 0;
    const b = ordered[i + 1] ?? 0;
    if (b - a < 0.02) return fallback;
    cutoffs.push((a + b) * 0.5);
  }
  return cutoffs;
}

function computeKMeansCutoffs(values: number[], k: number, fallback: number[]): number[] {
  if (values.length < k * 2) return fallback;
  const sorted = sortAsc(values);
  if ((sorted.at(-1) ?? 0) - (sorted[0] ?? 0) < 0.08) return fallback;

  const centroids = Array.from({ length: k }, (_, i) => percentile(sorted, (i + 0.5) / k));
  for (let iter = 0; iter < 12; iter++) {
    if (!stepKMeans(sorted, centroids)) break;
  }
  return midpointsFromCentroids(sortAsc(centroids), fallback);
}

function sampleInteriorValues(
  data: Uint8ClampedArray,
  w: number,
  bounds: Bounds,
  useDist: boolean,
  bg: Rgb
) {
  const all: number[] = [];
  const rim: number[] = [];
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const [r, g, b, a] = rgbAt(data, (y * w + x) * 4);
      if (a < 128) continue;
      all.push(useDist ? 255 - colorDistance(r, g, b, bg) : luma(r, g, b));
      const onRim = y <= bounds.minY + 1 || y >= bounds.maxY - 1 || x <= bounds.minX + 1 || x >= bounds.maxX - 1;
      if (onRim) rim.push(luma(r, g, b));
    }
  }
  return { all, rim };
}

function detectAutoMode(values: number[], separability: number): 'bicolor' | 'grayscale' {
  if (values.length <= 20) return 'bicolor';
  const sorted = sortAsc(values);
  const p05 = percentile(sorted, 0.05);
  const p95 = percentile(sorted, 0.95);
  const span = p95 - p05;
  if (span < 40) return 'bicolor';
  const midtones = sorted.filter((v) => v > p05 + span * 0.2 && v < p95 - span * 0.2).length;
  return midtones / sorted.length >= 0.22 || (separability < 0.38 && span >= 55) ? 'grayscale' : 'bicolor';
}

function sampleSingleCell(
  ctx: GridSampleContext,
  rect: { x0: number; x1: number; y0: number; y1: number }
): CellSample {
  let opaqueSum = 0;
  let opaqueCount = 0;
  let alphaSum = 0;
  let pixels = 0;

  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const [r, g, b, a] = rgbAt(ctx.data, (y * ctx.analysisW + x) * 4);
      alphaSum += a;
      pixels++;
      if (a >= 128) {
        opaqueSum += ctx.useDist ? 255 - colorDistance(r, g, b, ctx.bg) : luma(r, g, b);
        opaqueCount++;
      }
    }
  }
  const avgAlpha = pixels > 0 ? alphaSum / pixels : 0;
  const fallbackLum = ctx.foregroundIsDark ? 255 : 0;
  return {
    lum: opaqueCount > 0 ? Math.round(opaqueSum / opaqueCount) : fallbackLum,
    avgAlpha,
    effAlpha: Math.round(avgAlpha)
  };
}

function axisRange(index: number, total: number, start: number, span: number, limit: number): readonly [number, number] {
  const lo = start + Math.floor((index * span) / total);
  const hi = index === total - 1 ? limit : Math.min(limit, Math.max(lo + 1, start + Math.floor(((index + 1) * span) / total)));
  return [lo, hi];
}

function sampleGridCells(ctx: GridSampleContext, bounds: Bounds, width: number): CellSample[][] {
  const cropW = bounds.maxX - bounds.minX + 1;
  const cropH = bounds.maxY - bounds.minY + 1;

  return Array.from({ length: 7 }, (_r, row) => {
    const [y0, y1] = axisRange(row, 7, bounds.minY, cropH, bounds.maxY + 1);
    return Array.from({ length: width }, (_c, col) => {
      const [x0, x1] = axisRange(col, width, bounds.minX, cropW, bounds.maxX + 1);
      return sampleSingleCell(ctx, { x0, x1, y0, y1 });
    });
  });
}

function collectBicolorDensity(cells: CellSample[], threshold: number, useAlphaMask: boolean, invert: boolean) {
  const values: number[] = [];
  let active = 0;
  for (const cell of cells) {
    if (useAlphaMask) {
      values.push(cell.effAlpha);
      if ((cell.effAlpha >= 255 - threshold) !== invert) active++;
    } else if (cell.effAlpha < 128) {
      if (invert) active++;
    } else {
      values.push(cell.lum);
      if ((cell.lum < threshold) !== invert) active++;
    }
  }
  return { values, density: cells.length > 0 ? active / cells.length : 0 };
}

function adjustThresholdFromTarget(
  targetVal: number,
  threshold: number,
  useAlphaMask: boolean,
  invert: boolean
): number {
  const delta = invert ? -1 : 1;
  if (!useAlphaMask) return clamp(targetVal + delta, 15, 240);
  return targetVal > 0 ? clamp(255 - targetVal + delta, 15, 240) : threshold;
}

function rebalanceBicolorThreshold(cells: CellSample[][], threshold: number, useAlphaMask: boolean, invert: boolean): number {
  const { values, density } = collectBicolorDensity(cells.flat(), threshold, useAlphaMask, invert);
  if (values.length === 0 || (density >= 0.05 && density <= 0.9)) return threshold;
  const sorted = sortAsc(values);
  if ((sorted.at(-1) ?? 0) - (sorted[0] ?? 0) <= 4) return threshold;

  const targetRatio = density < 0.05 ? 0.15 : 0.78;
  const targetVal = percentile(sorted, useAlphaMask === invert ? targetRatio : 1 - targetRatio);
  return adjustThresholdFromTarget(targetVal, threshold, useAlphaMask, invert);
}

function quantizeLevel(value: number, cutoffs: number[], minLevel: 0 | 1): ContributionLevel {
  for (let i = cutoffs.length - 1; i >= 0; i--) {
    if (value >= (cutoffs[i] ?? 1)) return clampLevel(minLevel + i + 1);
  }
  return minLevel;
}

function quantizeOpaqueCell(
  cell: CellSample,
  strategy: Extract<QuantizeStrategy, { kind: 'bicolor' | 'grayscale' }>
): ContributionLevel {
  if (cell.effAlpha < 128) return strategy.invert ? 4 : 0;
  if (strategy.kind === 'bicolor') {
    return (cell.lum < strategy.threshold) !== strategy.invert ? 4 : 0;
  }
  const t = (cell.lum - strategy.minLum) / strategy.span;
  const adj = Math.pow(clamp(strategy.invert ? t : 1 - t, 0, 1), strategy.gamma);
  return quantizeLevel(adj, strategy.cutoffs, strategy.transparent ? 1 : 0);
}

function quantizeCell(cell: CellSample, strategy: QuantizeStrategy): ContributionLevel {
  if (strategy.kind === 'alpha-mask') {
    return (cell.effAlpha >= 255 - strategy.threshold) !== strategy.invert ? 4 : 0;
  }
  if (strategy.kind === 'alpha-coverage') {
    const raw = cell.avgAlpha / 255;
    const cov = Math.pow(clamp(strategy.invert ? 1 - raw : raw, 0, 1), strategy.gamma);
    return quantizeLevel(cov, [0.12, 0.3, 0.55, 0.8], 0);
  }
  return quantizeOpaqueCell(cell, strategy);
}

function resolveColorAnalysis(data: Uint8ClampedArray, polarity: Polarity) {
  const lumHist = computeLuminanceHistogram(data);
  const lumOtsu = calculateOtsu(lumHist);
  const nonZero = lumHist.reduce<number[]>((acc, count, idx) => (count > 0 ? (acc.push(idx), acc) : acc), []);
  const lumRange = nonZero.length > 0 ? (nonZero[nonZero.length - 1] ?? 0) - (nonZero[0] ?? 0) : 0;

  if (!polarity.hasAlphaBackground && polarity.hasUniformBorder) {
    const dist = computeDistanceHistogram(data, polarity.bgRgb);
    if (dist.range > 35) {
      const distOtsu = calculateOtsu(dist.histogram);
      if (dist.range > lumRange * 1.25 || distOtsu.separability > lumOtsu.separability + 0.08) {
        return { useColorDistance: true, otsu: distOtsu, lumOtsu, lumRange };
      }
    }
  }
  return { useColorDistance: false, otsu: lumOtsu, lumOtsu, lumRange };
}

function buildQuantizeStrategy(params: {
  useAlphaMask: boolean;
  useAlphaCoverage: boolean;
  activeMode: 'bicolor' | 'grayscale';
  threshold: number;
  invert: boolean;
  minLum: number;
  span: number;
  cells: CellSample[][];
  hasTransparency: boolean;
}): QuantizeStrategy {
  const { useAlphaMask, useAlphaCoverage, activeMode, threshold, invert, minLum, span, cells, hasTransparency } = params;
  if (useAlphaMask) return { kind: 'alpha-mask', threshold, invert };
  if (useAlphaCoverage) {
    const mid = clamp(1 - threshold / 255, 0.05, 0.95);
    return { kind: 'alpha-coverage', gamma: Math.log(0.5) / Math.log(mid), invert };
  }
  if (activeMode === 'bicolor') return { kind: 'bicolor', threshold, invert };

  const normMid = clamp((threshold - minLum) / span, 0.02, 0.98);
  const gamma = Math.log(0.5) / Math.log(invert ? normMid : 1 - normMid);
  const fallback = hasTransparency ? [0.25, 0.5, 0.75] : [0.15, 0.35, 0.55, 0.8];
  const norms = cells
    .flat()
    .filter((c) => c.effAlpha >= 128)
    .map((c) => {
      const t = (c.lum - minLum) / span;
      return invert ? t : 1 - t;
    });
  const cutoffs = computeKMeansCutoffs(norms, hasTransparency ? 4 : 5, fallback);
  return { kind: 'grayscale', minLum, span, gamma, invert, cutoffs, transparent: hasTransparency };
}

function computeLumaSpan(cells: CellSample[][]): { minLum: number; span: number } {
  const opaqueLums = cells.flat().filter((c) => c.effAlpha >= 128).map((c) => c.lum);
  const minLum = opaqueLums.length > 0 ? Math.min(...opaqueLums) : 0;
  const maxLum = opaqueLums.length > 0 ? Math.max(...opaqueLums) : 255;
  return { minLum, span: Math.max(1, maxLum - minLum) };
}

function isRimDark(polarity: Polarity, rim: number[]): boolean {
  if (polarity.hasAlphaBackground && rim.length > 0) {
    return percentile(sortAsc(rim), 0.5) < 120;
  }
  return polarity.perimeterIsDark;
}

function resolveInvertAndMode(params: {
  interior: { all: number[]; rim: number[] };
  polarity: Polarity;
  useColorDistance: boolean;
  lumRange: number;
  lumSep: number;
  otsuSep: number;
  options: ImageProcessingOptions;
}) {
  const { interior, polarity, useColorDistance, lumRange, lumSep, otsuSep, options } = params;
  const sorted = sortAsc(interior.all);
  const interiorSpan = sorted.length > 10 ? percentile(sorted, 0.95) - percentile(sorted, 0.05) : lumRange;
  const isSolidAlpha = polarity.hasAlphaBackground && (interiorSpan < 55 || lumSep < 0.35);
  const suggestedInvert = !isSolidAlpha && !useColorDistance && isRimDark(polarity, interior.rim);
  const invert = options.autoDetectInvert ? suggestedInvert : (options.invert ?? false);
  const activeMode = options.mode === 'auto' ? detectAutoMode(interior.all, otsuSep) : options.mode;
  return { isSolidAlpha, suggestedInvert, invert, activeMode };
}

function resolveFinalThreshold(params: {
  optionsThreshold: number | undefined;
  activeMode: 'bicolor' | 'grayscale';
  useAlphaMask: boolean;
  useAlphaCoverage: boolean;
  otsuThreshold: number;
  cells: CellSample[][];
  invert: boolean;
}): number {
  const { optionsThreshold, activeMode, useAlphaMask, useAlphaCoverage, otsuThreshold, cells, invert } = params;
  if (optionsThreshold !== undefined) return optionsThreshold;
  if (useAlphaCoverage) return 128;
  const base = useAlphaMask ? 128 : otsuThreshold;
  return activeMode === 'bicolor' ? rebalanceBicolorThreshold(cells, base, useAlphaMask, invert) : base;
}

export function processImageToMatrix(img: HTMLImageElement, options: ImageProcessingOptions): ProcessedImageResult {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const canvas = drawScaled(img, origW, origH);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not create analysis canvas context');

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  const hasTransparency = detectTransparency(imageData);
  const polarity = analyzePolarity(data, canvas.width, canvas.height);
  const bounds = detectBounds(data, canvas.width, canvas.height, polarity);

  const trimW = ((bounds.maxX - bounds.minX + 1) / Math.max(1, canvas.width)) * origW;
  const trimH = ((bounds.maxY - bounds.minY + 1) / Math.max(1, canvas.height)) * origH;
  const width = options.customWidth || clamp(Math.round(7 * (trimW / Math.max(1, trimH))), 1, 53);

  const { useColorDistance, otsu, lumOtsu, lumRange } = resolveColorAnalysis(data, polarity);
  const interior = sampleInteriorValues(data, canvas.width, bounds, useColorDistance, polarity.bgRgb);
  const { isSolidAlpha, suggestedInvert, invert, activeMode } = resolveInvertAndMode({
    interior,
    polarity,
    useColorDistance,
    lumRange,
    lumSep: lumOtsu.separability,
    otsuSep: otsu.separability,
    options
  });

  const cells = sampleGridCells(
    { data, analysisW: canvas.width, useDist: useColorDistance, bg: polarity.bgRgb, foregroundIsDark: !invert },
    bounds,
    width
  );
  const useAlphaMask = isSolidAlpha && activeMode === 'bicolor';
  const { minLum, span } = computeLumaSpan(cells);
  const useAlphaCoverage = isSolidAlpha && activeMode === 'grayscale' && span < 24;
  const threshold = resolveFinalThreshold({
    optionsThreshold: options.threshold,
    activeMode,
    useAlphaMask,
    useAlphaCoverage,
    otsuThreshold: otsu.threshold,
    cells,
    invert
  });

  const strategy = buildQuantizeStrategy({
    useAlphaMask,
    useAlphaCoverage,
    activeMode,
    threshold,
    invert,
    minLum,
    span,
    cells,
    hasTransparency
  });

  return {
    matrix: cells.map((row) => row.map((cell) => quantizeCell(cell, strategy))),
    detectedMode: activeMode,
    calculatedThreshold: threshold,
    hasTransparency,
    width,
    height: 7,
    separability: otsu.separability,
    suggestedInvert
  };
}
