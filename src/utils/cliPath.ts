import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

const DEFAULT_CLI_NAME = 'opencode';
const WINDOWS_EXECUTABLE = path.join('node_modules', 'opencode-ai', 'bin', 'opencode.exe');
const resolvedCache = new Map<string, string>();

/**
 * Resolves the OpenCode CLI to a concrete executable path when possible.
 * @author linxm
 */
export async function resolveOpenCodeCliPath(cliPath: string): Promise<string> {
  const requested = cliPath.trim() || DEFAULT_CLI_NAME;
  const cacheKey = requested.toLowerCase();
  const cached = resolvedCache.get(cacheKey);

  if (cached) {
    return cached;
  }

  const resolved = isPathLike(requested)
    ? await resolvePathLikeCli(requested)
    : await resolveCommandCli(requested);

  if (resolved) {
    resolvedCache.set(cacheKey, resolved);
    return resolved;
  }

  throw new Error(
    'OpenCode CLI not found. Set opencodeSessionExplorer.cliPath to the full opencode.exe path.'
  );
}

async function resolveCommandCli(command: string): Promise<string | undefined> {
  const fromPath = await findOnPath(command);

  if (fromPath) {
    const resolvedShim = await resolveNpmShimExecutable(fromPath);
    return resolvedShim ?? fromPath;
  }

  if (isDefaultOpenCodeCommand(command)) {
    for (const candidate of await getOpenCodeCandidates()) {
      const resolved = await resolvePathLikeCli(candidate);
      if (resolved) {
        return resolved;
      }
    }
  }

  return undefined;
}

async function resolvePathLikeCli(input: string): Promise<string | undefined> {
  const expanded = expandHome(input);
  const candidates = getExecutableCandidates(expanded);

  for (const candidate of candidates) {
    if (!(await isFile(candidate))) {
      continue;
    }

    const resolvedShim = await resolveNpmShimExecutable(candidate);
    if (resolvedShim) {
      return resolvedShim;
    }

    if (process.platform === 'win32' && isWindowsCommandScript(candidate)) {
      continue;
    }

    return candidate;
  }

  return undefined;
}

async function findOnPath(command: string): Promise<string | undefined> {
  const pathValue = process.env.PATH || process.env.Path || '';
  const directories = pathValue.split(path.delimiter).filter(Boolean);
  const names = getExecutableNames(command);

  for (const directory of directories) {
    for (const name of names) {
      const candidate = path.join(directory, name);
      if (await isFile(candidate)) {
        return candidate;
      }
    }
  }

  return undefined;
}

async function resolveNpmShimExecutable(shimPath: string): Promise<string | undefined> {
  if (process.platform !== 'win32') {
    return undefined;
  }

  const directory = path.dirname(shimPath);
  const candidates = [
    path.join(directory, WINDOWS_EXECUTABLE),
    path.join(directory, '..', 'opencode-ai', 'bin', 'opencode.exe')
  ];

  for (const candidate of candidates) {
    if (await isFile(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

async function getOpenCodeCandidates(): Promise<string[]> {
  if (process.platform === 'win32') {
    return getWindowsOpenCodeCandidates();
  }

  return getUnixOpenCodeCandidates();
}

async function getWindowsOpenCodeCandidates(): Promise<string[]> {
  const roots = uniqueStrings([
    process.env.NVM_SYMLINK,
    process.env.NVM_HOME,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'nvm') : undefined,
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : undefined,
    path.join(os.homedir(), 'AppData', 'Local', 'nvm'),
    path.join(os.homedir(), 'AppData', 'Roaming', 'npm')
  ]);
  const candidates = new Set<string>();

  for (const root of roots) {
    candidates.add(path.join(root, WINDOWS_EXECUTABLE));
    candidates.add(path.join(root, 'opencode.exe'));
    candidates.add(path.join(root, 'opencode.cmd'));

    for (const child of await readDirectories(root)) {
      candidates.add(path.join(root, child, WINDOWS_EXECUTABLE));
      candidates.add(path.join(root, child, 'opencode.exe'));
      candidates.add(path.join(root, child, 'opencode.cmd'));
    }
  }

  return [...candidates];
}

async function getUnixOpenCodeCandidates(): Promise<string[]> {
  const home = os.homedir();
  const candidates = new Set<string>([
    '/opt/homebrew/bin/opencode',
    '/usr/local/bin/opencode',
    '/usr/bin/opencode',
    '/bin/opencode',
    '/home/linuxbrew/.linuxbrew/bin/opencode',
    path.join(home, '.local', 'bin', 'opencode'),
    path.join(home, '.bun', 'bin', 'opencode'),
    path.join(home, '.npm-global', 'bin', 'opencode'),
    path.join(home, '.local', 'share', 'pnpm', 'opencode'),
    path.join(home, '.asdf', 'shims', 'opencode'),
    path.join(home, '.local', 'share', 'mise', 'shims', 'opencode')
  ]);
  const nvmRoots = uniqueStrings([
    process.env.NVM_DIR,
    path.join(home, '.nvm')
  ]);

  for (const root of nvmRoots) {
    const versionsDirectory = path.join(root, 'versions', 'node');
    for (const version of await readDirectories(versionsDirectory)) {
      candidates.add(path.join(versionsDirectory, version, 'bin', 'opencode'));
    }
  }

  return [...candidates];
}

async function readDirectories(directory: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

function getExecutableCandidates(input: string): string[] {
  if (process.platform !== 'win32' || path.extname(input)) {
    return [input];
  }

  return [`${input}.exe`, `${input}.cmd`, `${input}.bat`, input];
}

function getExecutableNames(command: string): string[] {
  if (process.platform !== 'win32' || path.extname(command)) {
    return [command];
  }

  const pathExt = (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean);
  const names = pathExt.map((extension) => `${command}${extension.toLowerCase()}`);

  return [command, ...names];
}

function isDefaultOpenCodeCommand(command: string): boolean {
  const normalized = command.toLowerCase();
  return normalized === DEFAULT_CLI_NAME || normalized === 'opencode.exe' || normalized === 'opencode.cmd';
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function isPathLike(input: string): boolean {
  return path.isAbsolute(input) || input.includes('/') || input.includes('\\');
}

function expandHome(input: string): string {
  if (input === '~') {
    return os.homedir();
  }

  if (input.startsWith(`~${path.sep}`) || input.startsWith('~/')) {
    return path.join(os.homedir(), input.slice(2));
  }

  return input;
}

function isWindowsCommandScript(input: string): boolean {
  const extension = path.extname(input).toLowerCase();
  return extension === '.cmd' || extension === '.bat';
}

async function isFile(input: string): Promise<boolean> {
  try {
    const stat = await fs.stat(input);
    return stat.isFile();
  } catch {
    return false;
  }
}
