import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { resolveOpenCodeCliPath } from '../utils/cliPath';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const EXPORT_TIMEOUT_MS = 120_000;
const EXPORT_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

type OpenCodeCliLogger = (message: string) => void;

interface RunOpenCodeOptions {
  operation: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

let cliLogger: OpenCodeCliLogger = () => {};

/**
 * OpenCode session metadata used by the session explorer tree.
 * @author linxm
 */
export interface OpenCodeSession {
  /** Stable OpenCode session id, for example `ses_...`. */
  id: string;
  /** Session title shown by OpenCode. */
  title: string;
  /** Directory where the session was created. */
  directory: string;
  /** OpenCode project id recorded in the database. */
  projectId: string;
  /** OpenCode project worktree when available. */
  worktree?: string;
  /** Millisecond timestamp when the session was created. */
  created: number;
  /** Millisecond timestamp when the session was last updated. */
  updated: number;
  /** Number of files changed in the session summary. */
  summaryFiles: number;
  /** Number of added lines in the session summary. */
  summaryAdditions: number;
  /** Number of deleted lines in the session summary. */
  summaryDeletions: number;
  /** Agent recorded on the session when available. */
  agent?: string;
  /** Model recorded on the session when available. */
  model?: string;
  /** Cost recorded on the session. */
  cost: number;
  /** Input tokens recorded on the session. */
  tokensInput: number;
  /** Output tokens recorded on the session. */
  tokensOutput: number;
  /** Whether the session is archived. */
  archived: boolean;
}

/**
 * Configures diagnostic logging for OpenCode CLI operations.
 * @author linxm
 */
export function setOpenCodeCliLogger(logger: OpenCodeCliLogger): void {
  cliLogger = logger;
}

interface OpenCodeSessionRow {
  id: string;
  title: string;
  directory: string;
  projectId: string;
  worktree: string | null;
  created: number;
  updated: number;
  summaryFiles: number | null;
  summaryAdditions: number | null;
  summaryDeletions: number | null;
  agent: string | null;
  model: string | null;
  cost: number | null;
  tokensInput: number | null;
  tokensOutput: number | null;
  timeArchived: number | null;
}

/**
 * Reads root sessions from OpenCode's database through the installed CLI.
 * @author linxm
 */
export async function listOpenCodeSessions(cliPath: string, includeArchived: boolean): Promise<OpenCodeSession[]> {
  const resolvedCliPath = await resolveOpenCodeCliPath(cliPath);
  const archivedCondition = includeArchived ? '' : ' and s.time_archived is null';
  const query = [
    'select',
    's.id as id,',
    's.title as title,',
    's.directory as directory,',
    's.project_id as projectId,',
    'p.worktree as worktree,',
    's.time_created as created,',
    's.time_updated as updated,',
    's.summary_files as summaryFiles,',
    's.summary_additions as summaryAdditions,',
    's.summary_deletions as summaryDeletions,',
    's.agent as agent,',
    's.model as model,',
    's.cost as cost,',
    's.tokens_input as tokensInput,',
    's.tokens_output as tokensOutput,',
    's.time_archived as timeArchived',
    'from session s',
    'left join project p on p.id = s.project_id',
    `where s.parent_id is null${archivedCondition}`,
    'order by s.time_updated desc'
  ].join(' ');
  const output = await runOpenCode(resolvedCliPath, ['db', query, '--format', 'json'], {
    operation: 'list sessions'
  });
  const rows = parseJsonOutput<OpenCodeSessionRow[]>(output, 'list sessions');

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    directory: row.directory,
    projectId: row.projectId,
    worktree: row.worktree ?? undefined,
    created: row.created,
    updated: row.updated,
    summaryFiles: row.summaryFiles ?? 0,
    summaryAdditions: row.summaryAdditions ?? 0,
    summaryDeletions: row.summaryDeletions ?? 0,
    agent: row.agent ?? undefined,
    model: formatModel(row.model),
    cost: row.cost ?? 0,
    tokensInput: row.tokensInput ?? 0,
    tokensOutput: row.tokensOutput ?? 0,
    archived: row.timeArchived !== null && row.timeArchived > 0
  }));
}

function formatModel(value: string | null): string | undefined {
  if (!value) {
    return undefined;
  }

  try {
    const model = JSON.parse(value) as { id?: unknown; providerID?: unknown; variant?: unknown };
    const id = typeof model.id === 'string' ? model.id : undefined;
    const providerID = typeof model.providerID === 'string' ? model.providerID : undefined;
    const variant = typeof model.variant === 'string' ? model.variant : undefined;

    if (id && providerID) {
      return `${providerID}/${id}${variant ? ` (${variant})` : ''}`;
    }
  } catch {
    return value;
  }

  return value;
}

/**
 * Deletes an OpenCode session through the installed CLI.
 * @author linxm
 */
export async function deleteOpenCodeSession(cliPath: string, sessionId: string): Promise<void> {
  const resolvedCliPath = await resolveOpenCodeCliPath(cliPath);
  await runOpenCode(resolvedCliPath, ['session', 'delete', sessionId], {
    operation: 'delete session'
  });
}

/**
 * Renames an OpenCode session by updating its title in the database.
 * @author linxm
 */
export async function renameOpenCodeSession(cliPath: string, sessionId: string, newTitle: string): Promise<void> {
  const resolvedCliPath = await resolveOpenCodeCliPath(cliPath);
  await runOpenCode(
    resolvedCliPath,
    ['db', `update session set title = ${sqlString(newTitle)} where id = ${sqlString(sessionId)}`],
    { operation: 'rename session' }
  );
}

/**
 * Archives an OpenCode session by setting time_archived to current timestamp.
 * @author linxm
 */
export async function archiveOpenCodeSession(cliPath: string, sessionId: string): Promise<void> {
  const resolvedCliPath = await resolveOpenCodeCliPath(cliPath);
  await runOpenCode(
    resolvedCliPath,
    ['db', `update session set time_archived = ${Date.now()} where id = ${sqlString(sessionId)}`],
    { operation: 'archive session' }
  );
}

/**
 * Unarchives an OpenCode session by clearing time_archived.
 * @author linxm
 */
export async function unarchiveOpenCodeSession(cliPath: string, sessionId: string): Promise<void> {
  const resolvedCliPath = await resolveOpenCodeCliPath(cliPath);
  await runOpenCode(
    resolvedCliPath,
    ['db', `update session set time_archived = null where id = ${sqlString(sessionId)}`],
    { operation: 'unarchive session' }
  );
}

/**
 * Exports an OpenCode session as raw JSON through the installed CLI.
 * @author linxm
 */
export async function exportOpenCodeSession(
  cliPath: string,
  sessionId: string,
  sanitized = false
): Promise<unknown> {
  const resolvedCliPath = await resolveOpenCodeCliPath(cliPath);
  const options = {
    operation: sanitized ? 'export sanitized session' : 'export session',
    timeoutMs: EXPORT_TIMEOUT_MS,
    maxOutputBytes: EXPORT_MAX_OUTPUT_BYTES
  };
  let output: string;

  try {
    output = await runOpenCode(
      resolvedCliPath,
      sanitized ? ['export', sessionId, '--sanitize'] : ['export', sessionId],
      options
    );
  } catch (error) {
    if (!sanitized || !isUnsupportedSanitizeOption(error)) {
      throw error;
    }

    cliLogger('OpenCode CLI: --sanitize is unavailable; using extension-side sanitization.');
    output = await runOpenCode(resolvedCliPath, ['export', sessionId], {
      ...options,
      operation: 'export session for local sanitization'
    });
  }

  return parseJsonOutput<unknown>(output, options.operation);
}

/**
 * Resolves the OpenCode CLI path for external command composition.
 * @author linxm
 */
export async function resolveConfiguredOpenCodeCli(cliPath: string): Promise<string> {
  return resolveOpenCodeCliPath(cliPath);
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function runOpenCode(cliPath: string, args: string[], options: RunOpenCodeOptions): Promise<string> {
  const tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'opencode-session-explorer-'));
  const stdoutPath = path.join(tempDirectory, 'stdout.txt');
  const stdoutHandle = await fs.open(stdoutPath, 'w');

  try {
    const result = await new Promise<{ code: number | null; error?: Error }>((resolve) => {
      const started = Date.now();
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
      const child = spawn(cliPath, args, {
        cwd: os.homedir(),
        shell: false,
        windowsHide: true,
        // OpenCode's Bun CLI can truncate large stdout writes when stdout is a pipe.
        // A file-backed descriptor lets the process flush the complete JSON payload.
        stdio: ['ignore', stdoutHandle.fd, 'pipe']
      });

      let stderr = '';
      let stderrBytes = 0;
      let failure: Error | undefined;
      let timeout: NodeJS.Timeout | undefined;
      let sizeCheck: NodeJS.Timeout | undefined;
      let settled = false;

      cliLogger(`OpenCode CLI: ${options.operation} started.`);

      const finish = (code: number | null, error?: Error): void => {
        if (settled) {
          return;
        }

        settled = true;
        if (timeout) {
          clearTimeout(timeout);
        }
        if (sizeCheck) {
          clearInterval(sizeCheck);
        }

        const finalError = error ?? failure;
        const elapsed = Date.now() - started;
        resolve({ code, error: finalError });
        cliLogger(
          `OpenCode CLI: ${options.operation} ${finalError ? 'failed' : 'completed'} after ${elapsed} ms.`
          + (finalError ? ` ${finalError.message}` : '')
        );
      };

      const failAndKill = (error: Error): void => {
        if (!failure) {
          failure = error;
        }
        child.kill();
      };

      child.stderr?.on('data', (data: Buffer) => {
        if (settled) {
          return;
        }

        stderrBytes += data.byteLength;
        if (stderrBytes > maxOutputBytes) {
          failAndKill(new Error(`OpenCode CLI output exceeded the ${formatByteLimit(maxOutputBytes)} limit.`));
          return;
        }

        stderr += data.toString();
      });

      timeout = setTimeout(() => {
        failAndKill(new Error(`OpenCode CLI timed out after ${Math.ceil(timeoutMs / 1000)} seconds.`));
      }, timeoutMs);

      sizeCheck = setInterval(() => {
        void fs.stat(stdoutPath).then((stat) => {
          if (stat.size > maxOutputBytes) {
            failAndKill(new Error(`OpenCode CLI output exceeded the ${formatByteLimit(maxOutputBytes)} limit.`));
          }
        }).catch(() => {
          // The child may exit before the first output file stat succeeds.
        });
      }, 250);

      child.on('error', (error) => finish(-1, error));
      child.on('close', (code) => {
        if (failure) {
          finish(code, failure);
        } else if (code === 0) {
          finish(code);
        } else {
          finish(code, new Error((stderr || `OpenCode CLI exited with code ${code}`).trim()));
        }
      });
    });

    await stdoutHandle.close();

    if (result.error) {
      throw result.error;
    }

    const stat = await fs.stat(stdoutPath);
    if (stat.size > (options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES)) {
      throw new Error(`OpenCode CLI output exceeded the ${formatByteLimit(options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES)} limit.`);
    }

    return (await fs.readFile(stdoutPath, 'utf8')).trim();
  } finally {
    await stdoutHandle.close().catch(() => {});
    await fs.rm(tempDirectory, { recursive: true, force: true }).catch(() => {});
  }
}

function parseJsonOutput<T>(output: string, operation: string): T {
  const normalized = output.replace(/^\uFEFF/, '').trim();

  try {
    return JSON.parse(normalized) as T;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`OpenCode CLI returned invalid JSON for ${operation} (${normalized.length} characters). ${detail}`);
  }
}

function formatByteLimit(bytes: number): string {
  return `${Math.floor(bytes / (1024 * 1024))} MB`;
}

function isUnsupportedSanitizeOption(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /unknown (argument|option).*sanitize|sanitize.*unknown (argument|option)/i.test(message);
}
