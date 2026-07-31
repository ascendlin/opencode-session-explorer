import * as vscode from 'vscode';

/**
 * Extension settings resolved from VSCode configuration.
 * @author linxm
 */
export interface OpenCodeSessionExplorerConfig {
  /** OpenCode CLI executable used for database reads and session continuation. */
  cliPath: string;
  /** Maximum number of sessions shown for each workspace folder. */
  maxSessionsPerFolder: number;
  /** Whether archived sessions are included in the tree. */
  includeArchived: boolean;
  /** Auto-refresh interval in seconds. Zero disables auto-refresh. */
  autoRefreshInterval: number;
}

const CONFIG_SECTION = 'opencodeSessionExplorer';

/**
 * Reads the latest extension configuration from VSCode.
 * @author linxm
 */
export function getConfig(): OpenCodeSessionExplorerConfig {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);

  return {
    cliPath: config.get<string>('cliPath', 'opencode').trim() || 'opencode',
    maxSessionsPerFolder: Math.max(1, config.get<number>('maxSessionsPerFolder', 100)),
    includeArchived: config.get<boolean>('includeArchived', false),
    autoRefreshInterval: Math.max(0, config.get<number>('autoRefreshInterval', 0))
  };
}
