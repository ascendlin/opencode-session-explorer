import { OpenCodeSession } from './opencodeCli';
import { formatLocalDateTime } from './markdown';

/**
 * Renders a session detail document as Markdown.
 * @author linxm
 */
export function sessionDetailsToMarkdown(session: OpenCodeSession, favorite: boolean): string {
  const lines = [
    `# ${session.title || session.id}`,
    '',
    `- Session ID: \`${session.id}\``,
    `- Favorite: ${favorite ? 'Yes' : 'No'}`,
    `- Directory: \`${session.directory}\``,
    `- Project ID: \`${session.projectId}\``,
    session.worktree ? `- Worktree: \`${session.worktree}\`` : undefined,
    session.agent ? `- Agent: ${session.agent}` : undefined,
    session.model ? `- Model: ${session.model}` : undefined,
    `- Created: ${formatLocalDateTime(session.created)}`,
    `- Updated: ${formatLocalDateTime(session.updated)}`,
    '',
    '## Change Summary',
    '',
    `- Files: ${session.summaryFiles}`,
    `- Additions: ${session.summaryAdditions}`,
    `- Deletions: ${session.summaryDeletions}`,
    formatStats(session) ? `- Summary: ${formatStats(session)}` : undefined,
    '',
    '## Usage',
    '',
    `- Cost: ${session.cost}`,
    `- Input tokens: ${session.tokensInput}`,
    `- Output tokens: ${session.tokensOutput}`
  ].filter((line): line is string => line !== undefined);

  return `${lines.join('\n')}\n`;
}

/**
 * Builds the resume command for an OpenCode session.
 * @author linxm
 */
export function buildResumeCommand(session: OpenCodeSession): string {
  return `opencode --session ${session.id}`;
}

/**
 * Classifies a session's health based on its metadata.
 * @author linxm
 */
export function classifySessionHealth(
  session: OpenCodeSession,
  now = Date.now(),
  messageCount?: number
): SessionHealth {
  const ageDays = (now - session.updated) / (1000 * 60 * 60 * 24);
  const emptyTitle = !session.title || session.title === session.id;

  if (messageCount === 0) {
    return { status: 'empty', reason: 'No messages in this session.' };
  }

  if (emptyTitle && ageDays > 30) {
    return { status: 'stale', reason: `Default title and not updated for ${Math.floor(ageDays)} days.` };
  }

  if (ageDays > 90) {
    return { status: 'stale', reason: `Not updated for ${Math.floor(ageDays)} days.` };
  }

  return { status: 'healthy', reason: '' };
}

export interface SessionHealth {
  status: 'healthy' | 'empty' | 'stale';
  reason: string;
}

function formatStats(session: OpenCodeSession): string {
  const parts = [];

  if (session.summaryFiles > 0) {
    parts.push(`${session.summaryFiles} files`);
  }

  if (session.summaryAdditions > 0 || session.summaryDeletions > 0) {
    parts.push(`+${session.summaryAdditions} -${session.summaryDeletions}`);
  }

  return parts.join(' · ');
}
