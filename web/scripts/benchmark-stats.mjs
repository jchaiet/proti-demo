/** HTTP benchmark statistics. Keep legacy percentile and median conventions distinct. */
export const roundTenth = (number) => Math.round(number * 10) / 10;

// Accept a nonempty sorted array. Nearest rank differs from the arithmetic median.
export function nearestRank(sorted, proportion) {
  return sorted[Math.max(0, Math.ceil(sorted.length * proportion) - 1)];
}

export function medianOfSorted(sorted) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function distribution(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    min: roundTenth(sorted[0]),
    median: roundTenth(medianOfSorted(sorted)),
    p95: roundTenth(nearestRank(sorted, 0.95)),
    p99: roundTenth(nearestRank(sorted, 0.99)),
    max: roundTenth(sorted.at(-1)),
  };
}
