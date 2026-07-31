import { OpenCodeSession } from './opencodeCli';
import { formatLocalDateTime } from './markdown';
import { formatStats, getTagColor } from './sessionProvider';

/**
 * Renders a session detail HTML document for VSCode Webview.
 * @author linxm
 */
export function sessionDetailsToHtml(session: OpenCodeSession, favorite: boolean, tags: string[]): string {
  const tagHtml = tags.map((tag, index) => `<span class="tag" style="--tag-color: ${getTagColor(index)}">${escapeHtml(tag)}</span>`).join('');
  const stats = formatStats(session);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(session.title || session.id)}</title>
<style>
body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); padding: 20px; line-height: 1.5; }
.header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
h1 { margin: 0 0 8px; font-size: 24px; }
.meta { color: var(--vscode-descriptionForeground); word-break: break-all; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.card { border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 14px; background: var(--vscode-editorWidget-background); }
.card h2 { margin: 0 0 10px; font-size: 14px; color: var(--vscode-descriptionForeground); text-transform: uppercase; letter-spacing: .04em; }
.row { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px solid var(--vscode-panel-border); padding: 6px 0; }
.row:last-child { border-bottom: 0; }
.value { text-align: right; word-break: break-word; }
.badge { display: inline-flex; border: 1px solid var(--vscode-badge-background); color: var(--vscode-badge-foreground); background: var(--vscode-badge-background); border-radius: 999px; padding: 2px 8px; font-size: 12px; margin-left: 6px; }
.tag { display: inline-flex; border: 1px solid var(--tag-color); color: var(--tag-color); border-radius: 999px; padding: 2px 8px; font-size: 12px; margin: 4px 6px 0 0; }
code { color: var(--vscode-textPreformat-foreground); }
</style>
</head>
<body>
  <section class="header">
    <div>
      <h1>${escapeHtml(session.title || session.id)}${favorite ? '<span class="badge">Favorite</span>' : ''}${session.archived ? '<span class="badge">Archived</span>' : ''}</h1>
      <div class="meta"><code>${escapeHtml(session.id)}</code></div>
      <div>${tagHtml}</div>
    </div>
  </section>
  <section class="grid">
    <div class="card">
      <h2>Session</h2>
      ${row('Directory', session.directory)}
      ${row('Project ID', session.projectId)}
      ${session.worktree ? row('Worktree', session.worktree) : ''}
      ${row('Created', formatLocalDateTime(session.created))}
      ${row('Updated', formatLocalDateTime(session.updated))}
    </div>
    <div class="card">
      <h2>Model</h2>
      ${row('Agent', session.agent || '-')}
      ${row('Model', session.model || '-')}
    </div>
    <div class="card">
      <h2>Usage</h2>
      ${row('Cost', String(session.cost))}
      ${row('Input tokens', String(session.tokensInput))}
      ${row('Output tokens', String(session.tokensOutput))}
    </div>
    <div class="card">
      <h2>Changes</h2>
      ${row('Files', String(session.summaryFiles))}
      ${row('Additions', `+${session.summaryAdditions}`)}
      ${row('Deletions', `-${session.summaryDeletions}`)}
      ${stats ? row('Summary', stats) : ''}
    </div>
  </section>
</body>
</html>`;
}

function row(label: string, value: string): string {
  return `<div class="row"><span>${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
