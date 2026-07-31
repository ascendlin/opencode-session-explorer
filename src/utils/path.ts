/**
 * Normalizes a filesystem path for cross-platform OpenCode database comparisons.
 * @author linxm
 */
export function normalizePath(input: string): string {
  let normalized = input.replace(/\\/g, '/').replace(/\/+/g, '/');

  while (normalized.length > 1 && normalized.endsWith('/') && !/^[A-Za-z]:\/$/.test(normalized)) {
    normalized = normalized.slice(0, -1);
  }

  return normalized;
}

/**
 * Builds a platform-aware comparison key for a filesystem path.
 * Windows paths are case-insensitive, while Unix paths retain their casing.
 * @author linxm
 */
export function getPathComparisonKey(input: string): string {
  const normalized = normalizePath(input);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * Checks whether candidate is the same directory as parent or nested below it.
 * @author linxm
 */
export function isSameOrChildDirectory(parent: string, candidate: string): boolean {
  const base = getPathComparisonKey(parent);
  const target = getPathComparisonKey(candidate);
  const prefix = base.endsWith('/') ? base : `${base}/`;

  return target === base || target.startsWith(prefix);
}
