import { OpenCodeSession } from '../sessions/opencodeCli';

/**
 * Removes duplicate sessions while preserving their original order.
 * @author linxm
 */
export function deduplicateSessions(sessions: readonly OpenCodeSession[]): OpenCodeSession[] {
  const unique = new Map<string, OpenCodeSession>();

  for (const session of sessions) {
    if (!unique.has(session.id)) {
      unique.set(session.id, session);
    }
  }

  return [...unique.values()];
}

/**
 * Builds a collision-resistant export filename from a session title and id.
 * @author linxm
 */
export function buildSessionExportFilename(
  session: OpenCodeSession,
  extension: 'md' | 'json'
): string {
  const title = sanitizeFilename(session.title || session.id);
  const sanitizedId = sanitizeFilename(session.id);
  const shortId = sanitizedId.startsWith('ses_')
    ? `ses_${sanitizedId.slice(4).slice(-12)}`
    : sanitizedId.slice(-12);
  return `${title}-${shortId}.${extension}`;
}

/**
 * Produces a filesystem-safe filename segment.
 * @author linxm
 */
export function sanitizeFilename(value: string): string {
  return value
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 100) || 'opencode-session';
}
