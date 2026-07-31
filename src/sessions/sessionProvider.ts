import * as vscode from 'vscode';
import { getConfig } from '../utils/config';
import { getPathComparisonKey, isSameOrChildDirectory, normalizePath } from '../utils/path';
import { formatLocalDateTime } from './markdown';
import { listOpenCodeSessions, OpenCodeSession } from './opencodeCli';

export type DateFilter = 'all' | 'today' | 'week' | 'month';
export type GroupByMode = 'directory' | 'date' | 'agent' | 'model' | 'favoriteColor';
export type FavoriteColor = 'yellow' | 'red' | 'blue' | 'green' | 'purple' | 'orange';

export type SessionTreeNode = FolderNode | PropertyGroupNode | DirectoryGroupNode | DateGroupNode | SessionNode | MessageNode;

/**
 * Tree node representing an opened VSCode workspace folder.
 * @author linxm
 */
export interface FolderNode {
  type: 'folder';
  folder: vscode.WorkspaceFolder;
  sessions: OpenCodeSession[];
}

/**
 * Tree node representing a directory group under a workspace folder.
 * @author linxm
 */
export interface DirectoryGroupNode {
  type: 'directoryGroup';
  label: string;
  directory: string;
  folder: vscode.WorkspaceFolder;
  sessions: OpenCodeSession[];
}

/**
 * Tree node representing a property-based group (by agent, model, or date).
 * @author linxm
 */
export interface PropertyGroupNode {
  type: 'propertyGroup';
  label: string;
  property: GroupByMode;
  sessions: OpenCodeSession[];
}

/**
 * Tree node representing a date group under a directory group.
 * @author linxm
 */
export interface DateGroupNode {
  type: 'dateGroup';
  label: string;
  sessions: OpenCodeSession[];
}

/**
 * Tree node representing a single OpenCode session.
 * @author linxm
 */
export interface SessionNode {
  type: 'session';
  session: OpenCodeSession;
}

interface MessageNode {
  type: 'message';
  message: string;
}

const TAG_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16'
];

const FAVORITE_THEME_COLORS: Record<FavoriteColor, string> = {
  yellow: 'charts.yellow',
  red: 'charts.red',
  blue: 'charts.blue',
  green: 'charts.green',
  purple: 'charts.purple',
  orange: 'charts.orange'
};

/**
 * Provides project-scoped OpenCode sessions for the Activity Bar TreeView.
 * @author linxm
 */
export class SessionTreeDataProvider implements vscode.TreeDataProvider<SessionTreeNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<SessionTreeNode | undefined | null | void>();
  private readonly onDidChangeStatusEmitter = new vscode.EventEmitter<number>();
  private searchText = '';
  private dateFilter: DateFilter = 'all';
  private groupBy: GroupByMode = 'directory';
  private favoriteColors = new Map<string, FavoriteColor>();
  private tagMap = new Map<string, string[]>();
  private visibleFolders: FolderNode[] = [];
  private refreshVersion = 0;
  private sessionsRequest?: { key: string; promise: Promise<OpenCodeSession[]> };

  readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
  readonly onDidChangeStatus = this.onDidChangeStatusEmitter.event;

  /**
   * Refreshes all visible workspace folder session groups.
   * @author linxm
   */
  refresh(): void {
    this.refreshVersion++;
    this.onDidChangeTreeDataEmitter.fire();
  }

  /**
   * Updates the title search text used by the session tree.
   * @author linxm
   */
  setSearchText(value: string): void {
    this.searchText = value.trim().toLowerCase();
    this.refresh();
  }

  /**
   * Clears the title search text used by the session tree.
   * @author linxm
   */
  clearSearchText(): void {
    this.searchText = '';
    this.refresh();
  }

  /**
   * Updates the date filter used by the session tree.
   * @author linxm
   */
  setDateFilter(value: DateFilter): void {
    this.dateFilter = value;
    this.refresh();
  }

  /**
   * Updates the group-by mode used by the session tree.
   * @author linxm
   */
  setGroupBy(value: GroupByMode): void {
    this.groupBy = value;
    this.refresh();
  }

  /**
   * Updates the favorite session ids used by the session tree.
   * @author linxm
   */
  setFavoriteColors(values: Map<string, FavoriteColor>): void {
    this.favoriteColors = new Map(values);
    this.refresh();
  }

  /**
   * Updates the session tag map used by the session tree.
   * @author linxm
   */
  setTagMap(values: Map<string, string[]>): void {
    this.tagMap = new Map(values);
    this.refresh();
  }

  /**
   * Returns the latest visible workspace folders and sessions.
   * @author linxm
   */
  getVisibleFolders(): FolderNode[] {
    return this.visibleFolders;
  }

  /**
   * Builds the visible TreeItem for a folder, group, session, or status message.
   * @author linxm
   */
  getTreeItem(element: SessionTreeNode): vscode.TreeItem {
    if (element.type === 'folder') {
      const item = new vscode.TreeItem(element.folder.name, vscode.TreeItemCollapsibleState.Expanded);
      item.description = `${element.sessions.length} session${element.sessions.length === 1 ? '' : 's'}`;
      item.tooltip = element.folder.uri.fsPath;
      item.iconPath = new vscode.ThemeIcon('folder');
      item.contextValue = 'opencodeSessionExplorer.folder';
      return item;
    }

    if (element.type === 'directoryGroup') {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.Expanded);
      item.description = `${element.sessions.length}`;
      item.tooltip = element.directory;
      item.iconPath = new vscode.ThemeIcon('folder-library');
      item.contextValue = 'opencodeSessionExplorer.directoryGroup';
      return item;
    }

    if (element.type === 'propertyGroup') {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.Expanded);
      item.description = `${element.sessions.length}`;
      item.iconPath = new vscode.ThemeIcon(getPropertyGroupIcon(element.property));
      item.contextValue = 'opencodeSessionExplorer.propertyGroup';
      return item;
    }

    if (element.type === 'dateGroup') {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.Expanded);
      item.description = `${element.sessions.length}`;
      item.iconPath = new vscode.ThemeIcon('calendar');
      item.contextValue = 'opencodeSessionExplorer.dateGroup';
      return item;
    }

    if (element.type === 'message') {
      const item = new vscode.TreeItem(element.message, vscode.TreeItemCollapsibleState.None);
      item.iconPath = new vscode.ThemeIcon('info');
      return item;
    }

    const session = element.session;
    const favoriteColor = this.favoriteColors.get(session.id);
    const favorite = Boolean(favoriteColor);
    const tags = this.tagMap.get(session.id) ?? [];
    const tagBadge = tags.length > 0 ? `[${tags.join(',')}] ` : '';
    const archiveBadge = session.archived ? '(archived) ' : '';
    const label = `${archiveBadge}${tagBadge}${session.title || session.id}`;
    const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
    item.description = [formatStats(session), formatLocalDateTime(session.updated)].filter(Boolean).join(' · ');
    item.tooltip = [
      session.title,
      session.id,
      session.directory,
      session.archived ? 'Archived' : undefined,
      formatStats(session),
      session.model ? `Model: ${session.model}` : undefined,
      session.agent ? `Agent: ${session.agent}` : undefined,
      favoriteColor ? `Favorite: ${formatFavoriteColor(favoriteColor)}` : undefined,
      tags.length > 0 ? `Tags: ${tags.join(', ')}` : undefined,
      `Created: ${formatLocalDateTime(session.created)}`,
      `Updated: ${formatLocalDateTime(session.updated)}`
    ].filter(Boolean).join('\n');
    item.iconPath = favoriteColor
      ? new vscode.ThemeIcon('star-full', new vscode.ThemeColor(FAVORITE_THEME_COLORS[favoriteColor]))
      : new vscode.ThemeIcon(session.archived ? 'archive' : 'comment-discussion');
    item.contextValue = buildSessionContextValue(favorite, session.archived, tags.length > 0);
    item.command = { command: 'opencodeSessionExplorer.openSession', title: 'Open Session', arguments: [session] };
    return item;
  }

  /**
   * Loads workspace folder groups, directory groups, date groups, or child session rows for the tree.
   * @author linxm
   */
  async getChildren(element?: SessionTreeNode): Promise<SessionTreeNode[]> {
    if (element?.type === 'folder') {
      if (element.sessions.length === 0) {
        return [{ type: 'message', message: 'No sessions found.' }];
      }

      return this.groupFolderChildren(element.folder, element.sessions);
    }

    if (element?.type === 'directoryGroup') {
      return groupSessionsByDate(element.sessions).map((group) => ({ type: 'dateGroup', ...group }));
    }

    if (element?.type === 'propertyGroup') {
      return groupSessionsByDate(element.sessions).map((group) => ({ type: 'dateGroup', ...group }));
    }

    if (element?.type === 'dateGroup') {
      return element.sessions.map((session) => ({ type: 'session', session }));
    }

    if (element) {
      return [];
    }

    const folders = vscode.workspace.workspaceFolders ?? [];

    if (folders.length === 0) {
      this.visibleFolders = [];
      this.onDidChangeStatusEmitter.fire(0);
      return [{ type: 'message', message: 'Open a workspace folder to view sessions.' }];
    }

    const requestVersion = this.refreshVersion;

    try {
      const visibleFolders = await this.loadVisibleFolders(folders);

      if (requestVersion !== this.refreshVersion) {
        return this.visibleFolders;
      }

      this.visibleFolders = visibleFolders;
      this.onDidChangeStatusEmitter.fire(visibleFolders.reduce((total, folder) => total + folder.sessions.length, 0));
      return visibleFolders;
    } catch (error) {
      this.visibleFolders = [];
      this.onDidChangeStatusEmitter.fire(0);
      return [{ type: 'message', message: `Unable to load sessions: ${getErrorMessage(error)}` }];
    }
  }

  /**
   * Loads all matching workspace sessions without max visible row truncation.
   * @author linxm
   */
  async loadAllWorkspaceSessions(): Promise<OpenCodeSession[]> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const sessions = await this.loadSessions();

    return sessions.filter((session) => folders.some((folder) => isSameOrChildDirectory(folder.uri.fsPath, session.directory)));
  }

  /**
   * Loads all sessions assigned to a specific workspace folder.
   * @author linxm
   */
  async loadAllFolderSessions(folder: vscode.WorkspaceFolder): Promise<OpenCodeSession[]> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const sessions = await this.loadSessions();

    return this.sortSessions(sessions.filter((session) => getOwningWorkspaceFolder(folders, session.directory) === folder));
  }

  private groupFolderChildren(folder: vscode.WorkspaceFolder, sessions: OpenCodeSession[]): SessionTreeNode[] {
    if (this.groupBy === 'directory') {
      return groupSessionsByDirectory(folder, sessions);
    }

    if (this.groupBy === 'date') {
      return groupSessionsByDate(sessions).map((group) => ({ type: 'dateGroup', ...group }));
    }

    return groupSessionsByProperty(sessions, this.groupBy, this.favoriteColors);
  }

  private async loadVisibleFolders(folders: readonly vscode.WorkspaceFolder[]): Promise<FolderNode[]> {
    const config = getConfig();
    const sessions = await this.loadSessions();

    return folders.map((folder) => ({
      type: 'folder',
      folder,
      sessions: this.sortSessions(sessions
        .filter((session) => getOwningWorkspaceFolder(folders, session.directory) === folder)
        .filter((session) => this.matchesSearch(session))
        .filter((session) => matchesDateFilter(session, this.dateFilter)))
        .slice(0, config.maxSessionsPerFolder)
    }));
  }

  private loadSessions(): Promise<OpenCodeSession[]> {
    const config = getConfig();
    const key = `${config.cliPath}\u0000${config.includeArchived}`;

    if (this.sessionsRequest?.key === key) {
      return this.sessionsRequest.promise;
    }

    const promise = listOpenCodeSessions(config.cliPath, config.includeArchived);
    const request = { key, promise };
    this.sessionsRequest = request;
    const clearRequest = () => {
      if (this.sessionsRequest === request) {
        this.sessionsRequest = undefined;
      }
    };
    promise.then(clearRequest, clearRequest);
    return promise;
  }

  private matchesSearch(session: OpenCodeSession): boolean {
    if (!this.searchText) {
      return true;
    }

    return [session.title, session.id, session.directory, session.model, session.agent]
      .filter((value): value is string => Boolean(value))
      .some((value) => value.toLowerCase().includes(this.searchText));
  }

  private sortSessions(sessions: OpenCodeSession[]): OpenCodeSession[] {
    return [...sessions].sort((left, right) => {
      const leftFavorite = this.favoriteColors.has(left.id) ? 1 : 0;
      const rightFavorite = this.favoriteColors.has(right.id) ? 1 : 0;

      if (leftFavorite !== rightFavorite) {
        return rightFavorite - leftFavorite;
      }

      return right.updated - left.updated;
    });
  }
}

/**
 * Returns the tag color for a given tag name index.
 * @author linxm
 */
export function getTagColor(index: number): string {
  return TAG_COLORS[index % TAG_COLORS.length];
}

/**
 * Formats a favorite color label for display.
 * @author linxm
 */
export function formatFavoriteColor(color: FavoriteColor): string {
  return color.slice(0, 1).toUpperCase() + color.slice(1);
}

/**
 * Creates a concise modified-file summary for a session.
 * @author linxm
 */
export function formatStats(session: OpenCodeSession): string {
  const parts = [];

  if (session.summaryFiles > 0) {
    parts.push(`${session.summaryFiles} files`);
  }

  if (session.summaryAdditions > 0 || session.summaryDeletions > 0) {
    parts.push(`+${session.summaryAdditions} -${session.summaryDeletions}`);
  }

  return parts.join(' · ');
}

function buildSessionContextValue(favorite: boolean, archived: boolean, tagged: boolean): string {
  return [
    'opencodeSessionExplorer.session',
    favorite ? 'opencodeSessionExplorer.session.favorite' : undefined,
    archived ? 'opencodeSessionExplorer.session.archived' : 'opencodeSessionExplorer.session.unarchived',
    tagged ? 'opencodeSessionExplorer.session.tagged' : undefined
  ].filter((value): value is string => Boolean(value)).join(' ');
}

function getPropertyGroupIcon(property: GroupByMode): string {
  if (property === 'agent') return 'symbol-event';
  if (property === 'model') return 'symbol-keyword';
  if (property === 'favoriteColor') return 'star-full';
  return 'calendar';
}

function groupSessionsByDirectory(folder: vscode.WorkspaceFolder, sessions: OpenCodeSession[]): DirectoryGroupNode[] {
  const groups = new Map<string, DirectoryGroupNode>();

  for (const session of sessions) {
    const label = getDirectoryLabel(folder.uri.fsPath, session.directory);
    const key = getPathComparisonKey(label);
    const existing = groups.get(key);

    if (existing) {
      existing.sessions.push(session);
      continue;
    }

    groups.set(key, {
      type: 'directoryGroup',
      label,
      directory: session.directory,
      folder,
      sessions: [session]
    });
  }

  return [...groups.values()].sort((left, right) => left.label.localeCompare(right.label));
}

function groupSessionsByProperty(
  sessions: OpenCodeSession[],
  property: GroupByMode,
  favoriteColors: Map<string, FavoriteColor>
): PropertyGroupNode[] {
  const groups = new Map<string, OpenCodeSession[]>();

  for (const session of sessions) {
    const key = getPropertyKey(session, property, favoriteColors);
    const existing = groups.get(key);

    if (existing) {
      existing.push(session);
    } else {
      groups.set(key, [session]);
    }
  }

  return [...groups.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([label, groupSessions]) => ({
      type: 'propertyGroup' as const,
      label,
      property,
      sessions: groupSessions
    }));
}

function getPropertyKey(
  session: OpenCodeSession,
  property: GroupByMode,
  favoriteColors: Map<string, FavoriteColor>
): string {
  if (property === 'agent') return session.agent || 'No Agent';
  if (property === 'model') return session.model || 'No Model';
  if (property === 'favoriteColor') {
    const color = favoriteColors.get(session.id);
    return color ? formatFavoriteColor(color) : 'Not Favorite';
  }
  return 'Unknown';
}

function getDirectoryLabel(folderPath: string, directory: string): string {
  const base = normalizePath(folderPath);
  const target = normalizePath(directory);
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const baseKey = getPathComparisonKey(base);
  const targetKey = getPathComparisonKey(target);
  const prefixKey = baseKey.endsWith('/') ? baseKey : `${baseKey}/`;

  if (targetKey === baseKey) {
    return '.';
  }

  if (targetKey.startsWith(prefixKey)) {
    return target.slice(prefix.length) || '.';
  }

  return target;
}

function getOwningWorkspaceFolder(
  folders: readonly vscode.WorkspaceFolder[],
  directory: string
): vscode.WorkspaceFolder | undefined {
  return folders
    .filter((folder) => isSameOrChildDirectory(folder.uri.fsPath, directory))
    .sort((left, right) => normalizePath(right.uri.fsPath).length - normalizePath(left.uri.fsPath).length)[0];
}

function groupSessionsByDate(sessions: OpenCodeSession[]): Array<{ label: string; sessions: OpenCodeSession[] }> {
  const groups = [
    { label: 'Today', sessions: [] as OpenCodeSession[] },
    { label: 'Yesterday', sessions: [] as OpenCodeSession[] },
    { label: 'This Week', sessions: [] as OpenCodeSession[] },
    { label: 'This Month', sessions: [] as OpenCodeSession[] },
    { label: 'Older', sessions: [] as OpenCodeSession[] }
  ];

  for (const session of sessions) {
    groups[getDateGroupIndex(session.updated)].sessions.push(session);
  }

  return groups.filter((group) => group.sessions.length > 0);
}

function getDateGroupIndex(timestamp: number): number {
  if (isToday(timestamp)) {
    return 0;
  }

  if (isYesterday(timestamp)) {
    return 1;
  }

  if (isThisWeek(timestamp)) {
    return 2;
  }

  if (isThisMonth(timestamp)) {
    return 3;
  }

  return 4;
}

function matchesDateFilter(session: OpenCodeSession, filter: DateFilter): boolean {
  if (filter === 'today') {
    return isToday(session.updated);
  }

  if (filter === 'week') {
    return isThisWeek(session.updated);
  }

  if (filter === 'month') {
    return isThisMonth(session.updated);
  }

  return true;
}

function isToday(timestamp: number): boolean {
  return new Date(timestamp).toDateString() === new Date().toDateString();
}

function isYesterday(timestamp: number): boolean {
  const date = new Date(timestamp);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  return date.toDateString() === yesterday.toDateString();
}

function isThisWeek(timestamp: number): boolean {
  const date = new Date(timestamp);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());

  return date >= start;
}

function isThisMonth(timestamp: number): boolean {
  const date = new Date(timestamp);
  const now = new Date();

  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
