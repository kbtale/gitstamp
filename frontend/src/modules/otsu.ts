export interface OtsuResult {
  threshold: number;
  separability: number;
  isBimodal: boolean;
  histogram: number[];
}

export function computeLuminanceHistogram(rgbaData: Uint8ClampedArray): number[] {
  const histogram = Array.from({ length: 256 }, () => 0);
  for (let offset = 0; offset + 3 < rgbaData.length; offset += 4) {
    const alpha = rgbaData[offset + 3] ?? 0;
    if (alpha < 128) continue;
    const r = rgbaData[offset] ?? 0;
    const g = rgbaData[offset + 1] ?? 0;
    const b = rgbaData[offset + 2] ?? 0;
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    histogram[lum] = (histogram[lum] ?? 0) + 1;
  }
  return histogram;
}

function findPeak(histogram: number[], start: number, end: number): { val: number; idx: number } {
  let val = 0;
  let idx = start;
  for (let i = start; i <= end; i++) {
    const cur = histogram[i] ?? 0;
    if (cur > val) {
      val = cur;
      idx = i;
    }
  }
  return { val, idx };
}

function findOptimalThreshold(
  histogram: number[],
  totalPixels: number,
  totalSum: number
): { threshold: number; maxVariance: number } {
  let bgWeight = 0;
  let bgSum = 0;
  let maxVariance = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    const count = histogram[t] ?? 0;
    bgWeight += count;
    if (bgWeight === 0) continue;
    const fgWeight = totalPixels - bgWeight;
    if (fgWeight === 0) break;

    bgSum += t * count;
    const meanBg = bgSum / bgWeight;
    const meanFg = (totalSum - bgSum) / fgWeight;
    const variance = (bgWeight / totalPixels) * (fgWeight / totalPixels) * (meanBg - meanFg) ** 2;

    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = t;
    }
  }

  return { threshold, maxVariance };
}

function isBimodalHistogram(histogram: number[], threshold: number, totalPixels: number): boolean {
  const peak0 = findPeak(histogram, 0, threshold);
  const peak1 = findPeak(histogram, threshold + 1, 255);
  const minPeak = Math.min(peak0.val, peak1.val);
  const valleyRatio = minPeak > 0 ? (histogram[threshold] ?? 0) / minPeak : 1;
  if (minPeak > 0 && valleyRatio < 0.6 && Math.abs(peak1.idx - peak0.idx) > 30) return true;

  let extremeCount = 0;
  for (let i = 0; i < 50; i++) extremeCount += histogram[i] ?? 0;
  for (let i = 206; i < 256; i++) extremeCount += histogram[i] ?? 0;
  return extremeCount > totalPixels * 0.65;
}

export function calculateOtsu(histogram: number[]): OtsuResult {
  let totalPixels = 0;
  let totalSum = 0;
  for (let i = 0; i < 256; i++) {
    const count = histogram[i] ?? 0;
    totalPixels += count;
    totalSum += i * count;
  }

  if (totalPixels === 0) {
    return { threshold: 128, separability: 0, isBimodal: false, histogram };
  }

  const meanTotal = totalSum / totalPixels;
  let totalVariance = 0;
  for (let i = 0; i < 256; i++) {
    totalVariance += (i - meanTotal) ** 2 * ((histogram[i] ?? 0) / totalPixels);
  }

  const { threshold, maxVariance } = findOptimalThreshold(histogram, totalPixels, totalSum);
  return {
    threshold,
    separability: totalVariance > 0 ? maxVariance / totalVariance : 0,
    isBimodal: isBimodalHistogram(histogram, threshold, totalPixels),
    histogram
  };
}
