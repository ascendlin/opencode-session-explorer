import * as net from 'net';
import * as path from 'path';
import * as vscode from 'vscode';
import { getConfig } from './utils/config';
import { buildSessionExportFilename, deduplicateSessions, sanitizeFilename } from './utils/export';
import { resolveOpenCodeCliPath } from './utils/cliPath';
import { isSameOrChildDirectory, normalizePath } from './utils/path';
import {
  archiveOpenCodeSession,
  deleteOpenCodeSession,
  exportOpenCodeSession,
  OpenCodeSession,
  renameOpenCodeSession,
  setOpenCodeCliLogger,
  unarchiveOpenCodeSession
} from './sessions/opencodeCli';
import {
  extractFileReferences,
  extractTimelineMarkdown,
  getSessionMessageCount,
  sessionExportToJson,
  sessionExportToMarkdown
} from './sessions/markdown';
import {
  FavoriteColor,
  FolderNode,
  formatFavoriteColor,
  GroupByMode,
  SessionNode,
  SessionTreeDataProvider,
  DateFilter
} from './sessions/sessionProvider';
import { buildResumeCommand, classifySessionHealth, SessionHealth } from './sessions/details';
import { sessionDetailsToHtml } from './sessions/webview';

const FAVORITES_KEY = 'opencodeSessionExplorer.favoriteSessionIds';
const TAGS_KEY = 'opencodeSessionExplorer.sessionTags';
const EXTENSION_URI_AUTHORITY = 'ascendlin.opencode-session-explorer';
let diagnosticOutputChannel: vscode.OutputChannel | undefined;

const FAVORITE_COLOR_ITEMS: Array<{ label: string; value: FavoriteColor }> = [
  { label: 'Yellow', value: 'yellow' },
  { label: 'Red', value: 'red' },
  { label: 'Blue', value: 'blue' },
  { label: 'Green', value: 'green' },
  { label: 'Purple', value: 'purple' },
  { label: 'Orange', value: 'orange' }
];

type ExportFormat = 'markdown' | 'json';

/**
 * Activates the OpenCode session explorer view and commands.
 * @author linxm
 */
export function activate(context: vscode.ExtensionContext): void {
  const provider = new SessionTreeDataProvider();
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  const outputChannel = vscode.window.createOutputChannel('OpenCode Session Explorer');
  diagnosticOutputChannel = outputChannel;
  let refreshTimer: NodeJS.Timeout | undefined;
  let treeVisible = false;
  setOpenCodeCliLogger((message) => outputChannel.appendLine(`${new Date().toISOString()} ${message}`));
  provider.setFavoriteColors(getFavoriteColors(context));
  provider.setTagMap(getTagMap(context));
  updateStatusBar(statusBar, 0);
  const treeView = vscode.window.createTreeView('opencodeSessionExplorer.sessions', {
    treeDataProvider: provider,
    showCollapseAll: true
  });
  treeVisible = treeView.visible;
  const resetAutoRefresh = () => {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = undefined;
    }
    const configuredInterval = getConfig().autoRefreshInterval;
    if (treeVisible && configuredInterval > 0) {
      const interval = Math.max(5, configuredInterval);
      refreshTimer = setInterval(() => provider.refresh(), interval * 1000);
    }
  };

  resetAutoRefresh();

  context.subscriptions.push(
    treeView,
    statusBar,
    outputChannel,
    new vscode.Disposable(() => {
      diagnosticOutputChannel = undefined;
      setOpenCodeCliLogger(() => {});
    }),
    new vscode.Disposable(() => refreshTimer && clearInterval(refreshTimer)),
    treeView.onDidChangeVisibility((event) => {
      treeVisible = event.visible;
      resetAutoRefresh();
      if (event.visible) {
        provider.refresh();
      }
    }),
    vscode.window.registerUriHandler({
      handleUri: (uri) => openSessionUri(provider, uri)
    }),
    provider.onDidChangeStatus((count) => updateStatusBar(statusBar, count)),
    vscode.commands.registerCommand('opencodeSessionExplorer.refresh', () => provider.refresh()),
    vscode.commands.registerCommand('opencodeSessionExplorer.searchSessions', () => searchSessions(provider)),
    vscode.commands.registerCommand('opencodeSessionExplorer.clearSearch', () => provider.clearSearchText()),
    vscode.commands.registerCommand('opencodeSessionExplorer.setDateFilter', () => setDateFilter(provider)),
    vscode.commands.registerCommand('opencodeSessionExplorer.setGroupBy', () => setGroupBy(provider)),
    vscode.commands.registerCommand('opencodeSessionExplorer.openSession', openSession),
    vscode.commands.registerCommand('opencodeSessionExplorer.forkSession', forkSession),
    vscode.commands.registerCommand('opencodeSessionExplorer.renameSession', (input?: unknown) => renameSession(provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.archiveSession', (input?: unknown) => archiveSession(provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.unarchiveSession', (input?: unknown) => unarchiveSession(provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.showSessionDetails', (input?: unknown) => showSessionDetails(context, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.showSessionTimeline', showSessionTimeline),
    vscode.commands.registerCommand('opencodeSessionExplorer.showSessionFileReferences', showSessionFileReferences),
    vscode.commands.registerCommand('opencodeSessionExplorer.toggleFavorite', (input?: unknown) => toggleFavorite(context, provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.setFavoriteColor', (input?: unknown) => setFavoriteColor(context, provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.addSessionTag', (input?: unknown) => addSessionTag(context, provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.removeSessionTag', (input?: unknown) => removeSessionTag(context, provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.exportFolderMarkdown', (input?: unknown) => exportFolder(provider, input, 'markdown', false)),
    vscode.commands.registerCommand('opencodeSessionExplorer.exportAllMarkdown', () => exportAll(provider, 'markdown', false)),
    vscode.commands.registerCommand('opencodeSessionExplorer.deleteSession', (input?: unknown) => deleteSession(context, provider, input)),
    vscode.commands.registerCommand('opencodeSessionExplorer.deleteOldSessions', () => deleteOldSessions(context, provider)),
    vscode.commands.registerCommand('opencodeSessionExplorer.cleanUnhealthySessions', () => cleanUnhealthySessions(context, provider)),
    vscode.commands.registerCommand('opencodeSessionExplorer.exportSessionMarkdown', (input?: unknown) => exportSession(input, 'markdown', false)),
    vscode.commands.registerCommand('opencodeSessionExplorer.exportSessionSanitizedMarkdown', (input?: unknown) => exportSession(input, 'markdown', true)),
    vscode.commands.registerCommand('opencodeSessionExplorer.exportSessionJson', (input?: unknown) => exportSession(input, 'json', false)),
    vscode.commands.registerCommand('opencodeSessionExplorer.exportSessionSanitizedJson', (input?: unknown) => exportSession(input, 'json', true)),
    vscode.commands.registerCommand('opencodeSessionExplorer.copySessionId', copySessionId),
    vscode.commands.registerCommand('opencodeSessionExplorer.copyResumeCommand', copyResumeCommand),
    vscode.commands.registerCommand('opencodeSessionExplorer.copySessionMarkdownLink', copySessionMarkdownLink),
    vscode.commands.registerCommand('opencodeSessionExplorer.focusSessionsView', () => vscode.commands.executeCommand('opencodeSessionExplorer.sessions.focus')),
    vscode.workspace.onDidChangeWorkspaceFolders(() => provider.refresh()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('opencodeSessionExplorer')) {
        resetAutoRefresh();
        provider.refresh();
      }
    })
  );
}

/**
 * Deactivates the extension.
 * @author linxm
 */
export function deactivate(): void {}

async function searchSessions(provider: SessionTreeDataProvider): Promise<void> {
  const value = await vscode.window.showInputBox({
    prompt: 'Search OpenCode sessions by title, id, directory, model, or agent',
    placeHolder: 'Search sessions'
  });

  if (value !== undefined) {
    provider.setSearchText(value);
  }
}

async function setDateFilter(provider: SessionTreeDataProvider): Promise<void> {
  const selected = await vscode.window.showQuickPick([
    { label: 'All Sessions', value: 'all' as DateFilter },
    { label: 'Today', value: 'today' as DateFilter },
    { label: 'This Week', value: 'week' as DateFilter },
    { label: 'This Month', value: 'month' as DateFilter }
  ], { placeHolder: 'Filter sessions by updated time' });

  if (selected) {
    provider.setDateFilter(selected.value);
  }
}

async function setGroupBy(provider: SessionTreeDataProvider): Promise<void> {
  const selected = await vscode.window.showQuickPick([
    { label: 'Directory', value: 'directory' as GroupByMode },
    { label: 'Date', value: 'date' as GroupByMode },
    { label: 'Agent', value: 'agent' as GroupByMode },
    { label: 'Model', value: 'model' as GroupByMode },
    { label: 'Favorite Color', value: 'favoriteColor' as GroupByMode }
  ], { placeHolder: 'Group sessions by' });

  if (selected) {
    provider.setGroupBy(selected.value);
  }
}

async function openSession(input?: unknown): Promise<void> {
  await runSessionTerminal(input, false);
}

async function forkSession(input?: unknown): Promise<void> {
  await runSessionTerminal(input, true);
}

async function openSessionUri(provider: SessionTreeDataProvider, uri: vscode.Uri): Promise<void> {
  const segments = uri.path.split('/').filter(Boolean);

  if (segments.length !== 2 || segments[0] !== 'session') {
    vscode.window.showWarningMessage('OpenCode: unsupported session link.');
    return;
  }

  const sessionId = segments[1];

  try {
    const sessions = await provider.loadAllWorkspaceSessions();
    const session = sessions.find((candidate) => candidate.id === sessionId);

    if (!session) {
      vscode.window.showWarningMessage(
        `OpenCode: session ${sessionId} was not found in the opened workspace folders.`
      );
      return;
    }

    await openSession(session);
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to open session link. ${getErrorMessage(error)}`);
  }
}

async function runSessionTerminal(input: unknown, fork: boolean): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  let resolvedCliPath: string;

  try {
    resolvedCliPath = await resolveOpenCodeCliPath(getConfig().cliPath);
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: ${getErrorMessage(error)}`);
    return;
  }

  let port: number;

  try {
    port = await getAvailablePort();
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to allocate a local port. ${getErrorMessage(error)}`);
    return;
  }
  const iconPath = getOfficialOpenCodeIconPath();
  const shellArgs = ['--session', session.id];
  if (fork) {
    shellArgs.push('--fork');
  }
  shellArgs.push('--port', String(port));
  const terminal = vscode.window.createTerminal({
    name: fork ? 'opencode fork' : 'opencode',
    cwd: session.directory,
    shellPath: resolvedCliPath,
    shellArgs,
    iconPath,
    location: {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: false
    },
    env: {
      _EXTENSION_OPENCODE_PORT: String(port),
      OPENCODE_CALLER: 'vscode'
    }
  });

  terminal.show();
}

async function renameSession(provider: SessionTreeDataProvider, input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const value = await vscode.window.showInputBox({
    prompt: 'Rename OpenCode session',
    value: session.title || session.id,
    placeHolder: 'Session title'
  });

  if (!value?.trim()) {
    return;
  }

  try {
    await renameOpenCodeSession(getConfig().cliPath, session.id, value.trim());
    provider.refresh();
    vscode.window.showInformationMessage('OpenCode: session renamed.');
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to rename session. ${getErrorMessage(error)}`);
  }
}

async function archiveSession(provider: SessionTreeDataProvider, input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  try {
    await archiveOpenCodeSession(getConfig().cliPath, session.id);
    provider.refresh();
    vscode.window.showInformationMessage('OpenCode: session archived.');
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to archive session. ${getErrorMessage(error)}`);
  }
}

async function unarchiveSession(provider: SessionTreeDataProvider, input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  try {
    await unarchiveOpenCodeSession(getConfig().cliPath, session.id);
    provider.refresh();
    vscode.window.showInformationMessage('OpenCode: session unarchived.');
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to unarchive session. ${getErrorMessage(error)}`);
  }
}

async function showSessionDetails(context: vscode.ExtensionContext, input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    'opencodeSessionExplorer.sessionDetails',
    `OpenCode: ${session.title || session.id}`,
    vscode.ViewColumn.Beside,
    { enableScripts: false }
  );
  panel.webview.html = sessionDetailsToHtml(session, getFavoriteColors(context).has(session.id), getSessionTags(context, session.id));
}

async function showSessionTimeline(input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  try {
    const data = await exportOpenCodeSession(getConfig().cliPath, session.id);
    const document = await vscode.workspace.openTextDocument({
      content: `# ${session.title || session.id}\n\n${extractTimelineMarkdown(data)}`,
      language: 'markdown'
    });
    await vscode.window.showTextDocument(document, { preview: true });
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to show timeline. ${getErrorMessage(error)}`);
  }
}

async function showSessionFileReferences(input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  try {
    const data = await exportOpenCodeSession(getConfig().cliPath, session.id);
    const references = extractFileReferences(data);
    const document = await vscode.workspace.openTextDocument({
      content: [
        '# File References',
        '',
        ...references.map((file) => formatFileReferenceMarkdown(session.directory, file))
      ].join('\n'),
      language: 'markdown'
    });
    await vscode.window.showTextDocument(document, { preview: true });
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to show file references. ${getErrorMessage(error)}`);
  }
}

async function toggleFavorite(
  context: vscode.ExtensionContext,
  provider: SessionTreeDataProvider,
  input?: unknown
): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const favorites = getFavoriteColors(context);

  if (favorites.has(session.id)) {
    favorites.delete(session.id);
  } else {
    favorites.set(session.id, 'yellow');
  }

  await saveFavoriteColors(context, favorites);
  provider.setFavoriteColors(favorites);
}

async function setFavoriteColor(
  context: vscode.ExtensionContext,
  provider: SessionTreeDataProvider,
  input?: unknown
): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const selected = await vscode.window.showQuickPick(FAVORITE_COLOR_ITEMS, {
    placeHolder: 'Select favorite color'
  });

  if (!selected) {
    return;
  }

  const favorites = getFavoriteColors(context);
  favorites.set(session.id, selected.value);
  await saveFavoriteColors(context, favorites);
  provider.setFavoriteColors(favorites);
  vscode.window.showInformationMessage(`OpenCode: favorite color set to ${formatFavoriteColor(selected.value)}.`);
}

async function addSessionTag(context: vscode.ExtensionContext, provider: SessionTreeDataProvider, input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const value = await vscode.window.showInputBox({ prompt: 'Add tag to session', placeHolder: 'tag' });

  if (!value?.trim()) {
    return;
  }

  const tagMap = getTagMap(context);
  const tags = new Set(tagMap.get(session.id) ?? []);
  tags.add(value.trim());
  tagMap.set(session.id, [...tags]);
  await saveTagMap(context, tagMap);
  provider.setTagMap(tagMap);
}

async function removeSessionTag(context: vscode.ExtensionContext, provider: SessionTreeDataProvider, input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const tagMap = getTagMap(context);
  const tags = tagMap.get(session.id) ?? [];
  const selected = await vscode.window.showQuickPick(tags, { placeHolder: 'Remove session tag' });

  if (!selected) {
    return;
  }

  const next = tags.filter((tag) => tag !== selected);
  if (next.length === 0) {
    tagMap.delete(session.id);
  } else {
    tagMap.set(session.id, next);
  }
  await saveTagMap(context, tagMap);
  provider.setTagMap(tagMap);
}

async function deleteSession(
  context: vscode.ExtensionContext,
  provider: SessionTreeDataProvider,
  input?: unknown
): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const answer = await vscode.window.showWarningMessage(
    `Delete OpenCode session "${session.title || session.id}"?`,
    { modal: true },
    'Delete'
  );

  if (answer !== 'Delete') {
    return;
  }

  try {
    await deleteOpenCodeSession(getConfig().cliPath, session.id);
    await removeSessionMetadata(context, provider, [session.id]);
    vscode.window.showInformationMessage('OpenCode: session deleted.');
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to delete session. ${getErrorMessage(error)}`);
  }
}

async function deleteOldSessions(context: vscode.ExtensionContext, provider: SessionTreeDataProvider): Promise<void> {
  let sessions: OpenCodeSession[];

  try {
    sessions = await provider.loadAllWorkspaceSessions();
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to load sessions. ${getErrorMessage(error)}`);
    return;
  }

  if (sessions.length === 0) {
    vscode.window.showWarningMessage('OpenCode: no workspace sessions to delete.');
    return;
  }

  const selected = await vscode.window.showQuickPick([
    { label: 'Older than 30 days', days: 30 },
    { label: 'Older than 90 days', days: 90 },
    { label: 'Older than 180 days', days: 180 }
  ], { placeHolder: 'Select old session threshold' });

  if (!selected) {
    return;
  }

  const cutoff = Date.now() - selected.days * 24 * 60 * 60 * 1000;
  const targets = sessions.filter((session) => session.updated < cutoff);
  await deleteSessions(context, provider, targets, `Delete ${targets.length} sessions ${selected.label.toLowerCase()}?`);
}

async function cleanUnhealthySessions(
  context: vscode.ExtensionContext,
  provider: SessionTreeDataProvider
): Promise<void> {
  let sessions: OpenCodeSession[];

  try {
    sessions = await provider.loadAllWorkspaceSessions();
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to load sessions. ${getErrorMessage(error)}`);
    return;
  }

  const checked = await inspectSessionHealth(sessions);

  if (!checked) {
    vscode.window.showInformationMessage('OpenCode: session health check cancelled.');
    return;
  }

  if (checked.failedChecks > 0) {
    vscode.window.showWarningMessage(
      `OpenCode: skipped empty-session checks for ${checked.failedChecks} sessions that could not be exported.`
    );
  }

  if (checked.candidates.length === 0) {
    vscode.window.showInformationMessage('OpenCode: all sessions are healthy.');
    return;
  }

  const items = checked.candidates.map((candidate) => ({
    label: candidate.session.title || candidate.session.id,
    description: `${candidate.health.status} · ${candidate.session.directory}`,
    detail: `${candidate.health.reason} · ${candidate.session.id}`,
    candidate
  }));
  const picked = await vscode.window.showQuickPick(items, {
    canPickMany: true,
    placeHolder: `Select sessions to archive or delete (${checked.candidates.length} unhealthy)`
  });

  if (!picked?.length) {
    return;
  }

  const selectedSessions = picked.map((item) => item.candidate.session);
  const action = await vscode.window.showWarningMessage(
    `Archive ${selectedSessions.length} selected sessions? Permanent deletion is also available.`,
    { modal: true },
    'Archive',
    'Delete Permanently'
  );

  if (action === 'Archive') {
    await archiveSessions(provider, selectedSessions);
  } else if (action === 'Delete Permanently') {
    await deleteSessions(
      context,
      provider,
      selectedSessions,
      `Permanently delete ${selectedSessions.length} selected sessions?`
    );
  }
}

async function inspectSessionHealth(
  sessions: OpenCodeSession[]
): Promise<{ candidates: Array<{ session: OpenCodeSession; health: SessionHealth }>; failedChecks: number } | undefined> {
  const cliPath = getConfig().cliPath;

  return vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: 'Checking OpenCode session health',
    cancellable: true
  }, async (progress, token) => {
    const candidates: Array<{ session: OpenCodeSession; health: SessionHealth }> = [];
    let failedChecks = 0;

    for (let index = 0; index < sessions.length; index++) {
      if (token.isCancellationRequested) {
        return undefined;
      }

      const session = sessions[index];
      let messageCount: number | undefined;

      if (session.tokensInput === 0 && session.tokensOutput === 0) {
        try {
          messageCount = getSessionMessageCount(await exportOpenCodeSession(cliPath, session.id));
        } catch {
          failedChecks++;
        }
      }

      const health = classifySessionHealth(session, Date.now(), messageCount);
      if (health.status !== 'healthy') {
        candidates.push({ session, health });
      }

      progress.report({
        increment: 100 / Math.max(1, sessions.length),
        message: `${index + 1}/${sessions.length}`
      });
    }

    return { candidates, failedChecks };
  });
}

async function archiveSessions(provider: SessionTreeDataProvider, sessions: OpenCodeSession[]): Promise<void> {
  let count = 0;
  const cliPath = getConfig().cliPath;

  try {
    for (const session of sessions) {
      await archiveOpenCodeSession(cliPath, session.id);
      count++;
    }

    provider.refresh();
    vscode.window.showInformationMessage(`OpenCode: archived ${count} sessions.`);
  } catch (error) {
    provider.refresh();
    vscode.window.showErrorMessage(`OpenCode: archived ${count} sessions before failure. ${getErrorMessage(error)}`);
  }
}

async function deleteSessions(
  context: vscode.ExtensionContext,
  provider: SessionTreeDataProvider,
  sessions: OpenCodeSession[],
  message: string
): Promise<void> {
  if (sessions.length === 0) {
    vscode.window.showInformationMessage('OpenCode: no sessions matched.');
    return;
  }

  const answer = await vscode.window.showWarningMessage(message, { modal: true }, 'Delete');

  if (answer !== 'Delete') {
    return;
  }

  const deletedIds: string[] = [];
  const cliPath = getConfig().cliPath;

  try {
    for (const session of sessions) {
      await deleteOpenCodeSession(cliPath, session.id);
      deletedIds.push(session.id);
    }

    await removeSessionMetadata(context, provider, deletedIds);
    vscode.window.showInformationMessage(`OpenCode: deleted ${deletedIds.length} sessions.`);
  } catch (error) {
    await removeSessionMetadata(context, provider, deletedIds);
    vscode.window.showErrorMessage(
      `OpenCode: deleted ${deletedIds.length} sessions before failure. ${getErrorMessage(error)}`
    );
  }
}

async function exportSession(input: unknown, format: ExportFormat, sanitized: boolean): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  try {
    const target = await pickExportTarget(session.directory, session.title || session.id, format);

    if (!target) {
      return;
    }

    await writeSessionExport(session, target, format, sanitized);
    await openExportedDocument(target);
    vscode.window.showInformationMessage(`OpenCode: session exported to ${target.fsPath}.`);
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to export session. ${getErrorMessage(error)}`);
  }
}

async function exportFolder(provider: SessionTreeDataProvider, input: unknown, format: ExportFormat, sanitized: boolean): Promise<void> {
  const folder = getCommandFolder(input);

  if (!folder) {
    vscode.window.showWarningMessage('OpenCode: no workspace folder is selected.');
    return;
  }

  try {
    const sessions = await provider.loadAllFolderSessions(folder.folder);
    await exportSessionsToFolder(sessions, folder.folder.uri, format, sanitized);
  } catch (error) {
    vscode.window.showErrorMessage(`OpenCode: failed to load folder sessions. ${getErrorMessage(error)}`);
  }
}

async function exportAll(provider: SessionTreeDataProvider, format: ExportFormat, sanitized: boolean): Promise<void> {
  const folders = provider.getVisibleFolders();
  const sessions = deduplicateSessions(folders.flatMap((folder) => folder.sessions));

  if (sessions.length === 0) {
    vscode.window.showWarningMessage('OpenCode: no visible sessions to export.');
    return;
  }

  await exportSessionsToFolder(sessions, folders[0].folder.uri, format, sanitized);
}

async function exportSessionsToFolder(
  sessions: OpenCodeSession[],
  defaultUri: vscode.Uri,
  format: ExportFormat,
  sanitized: boolean
): Promise<void> {
  const uniqueSessions = deduplicateSessions(sessions);

  if (uniqueSessions.length === 0) {
    vscode.window.showWarningMessage('OpenCode: no sessions to export.');
    return;
  }

  const target = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri,
    openLabel: 'Export Sessions Here'
  });

  if (!target?.[0]) {
    return;
  }

  const result = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: 'Exporting OpenCode sessions',
    cancellable: true
  }, async (progress, token) => {
    let count = 0;
    const failures: string[] = [];

    for (let index = 0; index < uniqueSessions.length; index++) {
      if (token.isCancellationRequested) {
        return { count, failures, cancelled: true };
      }

      const session = uniqueSessions[index];

      try {
        const filename = buildSessionExportFilename(session, getExportExtension(format));
        const uri = await createAvailableExportUri(target[0], filename);
        await writeSessionExport(session, uri, format, sanitized);
        count++;
      } catch (error) {
        failures.push(`${session.title || session.id}: ${getErrorMessage(error)}`);
      }

      progress.report({
        increment: 100 / uniqueSessions.length,
        message: `${index + 1}/${uniqueSessions.length}`
      });
    }

    return { count, failures, cancelled: false };
  });

  if (result.cancelled) {
    vscode.window.showInformationMessage(`OpenCode: export cancelled after ${result.count} sessions.`);
  } else if (result.failures.length > 0) {
    vscode.window.showErrorMessage(
      `OpenCode: exported ${result.count} sessions; ${result.failures.length} failed. See the OpenCode Session Explorer output for details.`
    );
    diagnosticOutputChannel?.appendLine(`Export failures:\n${result.failures.join('\n')}`);
    diagnosticOutputChannel?.show(true);
  } else {
    vscode.window.showInformationMessage(`OpenCode: exported ${result.count} sessions.`);
  }
}

async function copySessionId(input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  await vscode.env.clipboard.writeText(session.id);
  vscode.window.showInformationMessage('OpenCode: session id copied.');
}

async function copyResumeCommand(input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  await vscode.env.clipboard.writeText(buildResumeCommand(session));
  vscode.window.showInformationMessage('OpenCode: resume command copied.');
}

async function copySessionMarkdownLink(input?: unknown): Promise<void> {
  const session = getCommandSession(input);

  if (!session) {
    vscode.window.showWarningMessage('OpenCode: no session is selected.');
    return;
  }

  const label = escapeMarkdownLinkLabel(session.title || session.id);
  const uri = `${vscode.env.uriScheme}://${EXTENSION_URI_AUTHORITY}/session/${encodeURIComponent(session.id)}`;
  await vscode.env.clipboard.writeText(`[${label}](${uri})`);
  vscode.window.showInformationMessage('OpenCode: markdown link copied.');
}

async function pickExportTarget(directory: string, title: string, format: ExportFormat): Promise<vscode.Uri | undefined> {
  const extension = getExportExtension(format);

  return vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(getDirectoryUri(directory), `${sanitizeFilename(title)}.${extension}`),
    filters: {
      [format === 'markdown' ? 'Markdown' : 'JSON']: [extension]
    },
    saveLabel: 'Export Session'
  });
}

async function writeSessionExport(
  session: OpenCodeSession,
  target: vscode.Uri,
  format: ExportFormat,
  sanitized: boolean
): Promise<void> {
  const data = await exportOpenCodeSession(getConfig().cliPath, session.id, sanitized);
  const content = format === 'markdown'
    ? sessionExportToMarkdown(data, session, sanitized)
    : sessionExportToJson(data, sanitized);

  await vscode.workspace.fs.writeFile(target, Buffer.from(content, 'utf8'));
}

async function openExportedDocument(target: vscode.Uri): Promise<void> {
  const document = await vscode.workspace.openTextDocument(target);
  await vscode.window.showTextDocument(document, { preview: true });
}

async function createAvailableExportUri(folder: vscode.Uri, filename: string): Promise<vscode.Uri> {
  const extension = path.extname(filename);
  const stem = filename.slice(0, filename.length - extension.length);

  for (let index = 0; index < 10_000; index++) {
    const candidateName = index === 0 ? filename : `${stem}-${index + 1}${extension}`;
    const candidate = vscode.Uri.joinPath(folder, candidateName);

    try {
      await vscode.workspace.fs.stat(candidate);
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
        return candidate;
      }

      throw error;
    }
  }

  throw new Error(`Unable to create a unique export filename for ${filename}.`);
}

function formatFileReferenceMarkdown(directory: string, reference: string): string {
  const absolutePath = path.resolve(directory, reference);
  const folder = getOwningWorkspaceFolder(absolutePath);
  const label = escapeMarkdownLinkLabel(reference);

  if (!folder) {
    return `- \`${reference.replace(/`/g, '\\`')}\``;
  }

  return `- [${label}](${getDirectoryUri(absolutePath).toString()})`;
}

function getDirectoryUri(directory: string): vscode.Uri {
  const folder = getOwningWorkspaceFolder(directory);

  if (!folder) {
    return vscode.Uri.file(directory);
  }

  const relativePath = normalizePath(path.relative(folder.uri.fsPath, directory));
  if (!relativePath || relativePath === '.') {
    return folder.uri;
  }

  return vscode.Uri.joinPath(folder.uri, ...relativePath.split('/').filter(Boolean));
}

function getOwningWorkspaceFolder(directory: string): vscode.WorkspaceFolder | undefined {
  return (vscode.workspace.workspaceFolders ?? [])
    .filter((folder) => isSameOrChildDirectory(folder.uri.fsPath, directory))
    .sort((left, right) => normalizePath(right.uri.fsPath).length - normalizePath(left.uri.fsPath).length)[0];
}

function escapeMarkdownLinkLabel(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}

/**
 * Extracts a session from either click-command arguments or TreeView context-menu nodes.
 * @author linxm
 */
function getCommandSession(input: unknown): OpenCodeSession | undefined {
  if (isOpenCodeSession(input)) {
    return input;
  }

  if (isSessionNode(input)) {
    return input.session;
  }

  return undefined;
}

function getCommandFolder(input: unknown): FolderNode | undefined {
  if (!input || typeof input !== 'object') {
    return undefined;
  }

  const folder = input as Partial<FolderNode>;

  if (folder.type === 'folder' && folder.folder && Array.isArray(folder.sessions)) {
    return folder as FolderNode;
  }

  return undefined;
}

function isOpenCodeSession(input: unknown): input is OpenCodeSession {
  if (!input || typeof input !== 'object') {
    return false;
  }

  const session = input as Partial<OpenCodeSession>;
  return typeof session.id === 'string' && session.id.startsWith('ses');
}

function isSessionNode(input: unknown): input is SessionNode {
  if (!input || typeof input !== 'object') {
    return false;
  }

  const node = input as Partial<SessionNode>;
  return node.type === 'session' && isOpenCodeSession(node.session);
}

function getFavoriteColors(context: vscode.ExtensionContext): Map<string, FavoriteColor> {
  const raw = context.globalState.get<unknown>(FAVORITES_KEY, []);

  if (Array.isArray(raw)) {
    return new Map(raw.filter((value): value is string => typeof value === 'string').map((id) => [id, 'yellow']));
  }

  if (raw && typeof raw === 'object') {
    return new Map(Object.entries(raw as Record<string, unknown>)
      .filter((entry): entry is [string, FavoriteColor] => isFavoriteColor(entry[1])));
  }

  return new Map();
}

async function saveFavoriteColors(context: vscode.ExtensionContext, favorites: Map<string, FavoriteColor>): Promise<void> {
  await context.globalState.update(FAVORITES_KEY, Object.fromEntries(favorites));
}

function isFavoriteColor(value: unknown): value is FavoriteColor {
  return value === 'yellow'
    || value === 'red'
    || value === 'blue'
    || value === 'green'
    || value === 'purple'
    || value === 'orange';
}

function getTagMap(context: vscode.ExtensionContext): Map<string, string[]> {
  const raw = context.globalState.get<unknown>(TAGS_KEY, {});

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return new Map();
  }

  return new Map(Object.entries(raw as Record<string, unknown>)
    .filter((entry): entry is [string, string[]] =>
      Array.isArray(entry[1]) && entry[1].every((tag) => typeof tag === 'string')
    ));
}

function getSessionTags(context: vscode.ExtensionContext, sessionId: string): string[] {
  return getTagMap(context).get(sessionId) ?? [];
}

async function saveTagMap(context: vscode.ExtensionContext, tagMap: Map<string, string[]>): Promise<void> {
  await context.globalState.update(TAGS_KEY, Object.fromEntries(tagMap));
}

async function removeSessionMetadata(
  context: vscode.ExtensionContext,
  provider: SessionTreeDataProvider,
  sessionIds: readonly string[]
): Promise<void> {
  if (sessionIds.length === 0) {
    provider.refresh();
    return;
  }

  const favorites = getFavoriteColors(context);
  const tagMap = getTagMap(context);

  for (const sessionId of sessionIds) {
    favorites.delete(sessionId);
    tagMap.delete(sessionId);
  }

  try {
    await Promise.all([
      saveFavoriteColors(context, favorites),
      saveTagMap(context, tagMap)
    ]);
  } catch (error) {
    diagnosticOutputChannel?.appendLine(`Failed to clean session metadata: ${getErrorMessage(error)}`);
    vscode.window.showWarningMessage('OpenCode: session data was removed, but local favorite or tag metadata could not be saved.');
  }

  provider.setFavoriteColors(favorites);
  provider.setTagMap(tagMap);
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getAvailablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, () => {
      const address = server.address();

      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Unable to determine the allocated port.'));
        return;
      }

      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve(address.port);
        }
      });
    });
  });
}

function getOfficialOpenCodeIconPath(): vscode.TerminalOptions['iconPath'] | undefined {
  const extension = vscode.extensions.getExtension('sst-dev.opencode');

  if (!extension) {
    return undefined;
  }

  return {
    light: vscode.Uri.file(path.join(extension.extensionPath, 'images', 'button-dark.svg')),
    dark: vscode.Uri.file(path.join(extension.extensionPath, 'images', 'button-light.svg'))
  };
}

function getExportExtension(format: ExportFormat): 'md' | 'json' {
  return format === 'markdown' ? 'md' : 'json';
}

function updateStatusBar(statusBar: vscode.StatusBarItem, count: number): void {
  statusBar.text = `OpenCode: ${count} sessions`;
  statusBar.command = 'opencodeSessionExplorer.focusSessionsView';
  statusBar.tooltip = 'Open OpenCode Sessions';
  statusBar.show();
}
