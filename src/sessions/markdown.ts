import { OpenCodeSession } from './opencodeCli';

type JsonObject = Record<string, unknown>;

/**
 * Converts OpenCode export JSON into a readable Markdown transcript.
 * @author linxm
 */
export function sessionExportToMarkdown(data: unknown, fallback: OpenCodeSession, sanitized = false): string {
  const source = sanitized ? sanitizeExportData(data) : data;
  const root = asObject(source);
  const info = asObject(root.info);
  const messages = Array.isArray(root.messages) ? root.messages : [];
  const title = stringValue(info.title) || fallback.title || fallback.id;
  const sessionId = stringValue(info.id) || fallback.id;
  const directory = stringValue(info.directory) || fallback.directory;
  const time = asObject(info.time);
  const lines = [
    `# ${escapeMarkdownHeading(title)}`,
    '',
    `- Session ID: \`${sessionId}\``,
    `- Directory: \`${directory}\``,
    `- Created: ${formatLocalDateTime(numberValue(time.created) ?? fallback.created)}`,
    `- Updated: ${formatLocalDateTime(numberValue(time.updated) ?? fallback.updated)}`,
    '',
    '---',
    ''
  ];

  for (const item of messages) {
    appendMessage(lines, item);
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

/**
 * Converts OpenCode export JSON into pretty JSON text.
 * @author linxm
 */
export function sessionExportToJson(data: unknown, sanitized = false): string {
  return `${JSON.stringify(sanitized ? sanitizeExportData(data) : data, null, 2)}\n`;
}

/**
 * Removes common sensitive fields from exported session data.
 * @author linxm
 */
export function sanitizeExportData(data: unknown): unknown {
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeExportData(item));
  }

  if (!data || typeof data !== 'object') {
    return typeof data === 'string' ? redactSensitiveText(data) : data;
  }

  const output: JsonObject = {};

  for (const [key, value] of Object.entries(data as JsonObject)) {
    if (isSensitiveKey(key)) {
      output[key] = '[REDACTED]';
      continue;
    }

    output[key] = sanitizeExportData(value);
  }

  return output;
}

/**
 * Extracts a compact message timeline from exported session data.
 * @author linxm
 */
export function extractTimelineMarkdown(data: unknown): string {
  const messages = Array.isArray(asObject(data).messages) ? asObject(data).messages as unknown[] : [];
  const lines = ['## Timeline', ''];

  for (const item of messages) {
    const message = asObject(item);
    const info = asObject(message.info);
    const role = stringValue(info.role) || 'message';
    const created = numberValue(asObject(info.time).created);
    const summary = getMessageSummary(message);

    lines.push(`- ${created ? formatLocalDateTime(created) : 'Unknown time'} · ${formatRole(role)}${summary ? ` · ${summary}` : ''}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Extracts file references from exported session data.
 * @author linxm
 */
export function extractFileReferences(data: unknown): string[] {
  const text = JSON.stringify(data);
  const matches = text.match(/@[A-Za-z0-9._~\-/\\]+/g) ?? [];

  return [...new Set(matches.map((value) => value.slice(1).replace(/\\/g, '/')))].sort();
}

/**
 * Returns the exported session message count when the payload contains one.
 * @author linxm
 */
export function getSessionMessageCount(data: unknown): number | undefined {
  const messages = asObject(data).messages;
  return Array.isArray(messages) ? messages.length : undefined;
}

/**
 * Formats epoch milliseconds with the user's local timezone.
 * @author linxm
 */
export function formatLocalDateTime(timestamp: number): string {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return String(timestamp);
  }

  const parts = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return [
    `${values.year}-${values.month}-${values.day}`,
    `${values.hour}:${values.minute}:${values.second}`,
    values.timeZoneName
  ].filter(Boolean).join(' ');
}

function appendMessage(lines: string[], item: unknown): void {
  const message = asObject(item);
  const info = asObject(message.info);
  const parts = Array.isArray(message.parts) ? message.parts : [];
  const role = stringValue(info.role) || 'message';
  const created = numberValue(asObject(info.time).created);
  const heading = created ? `## ${formatRole(role)} - ${formatLocalDateTime(created)}` : `## ${formatRole(role)}`;

  lines.push(heading, '');

  for (const part of parts) {
    appendPart(lines, part);
  }

  if (lines[lines.length - 1] !== '') {
    lines.push('');
  }
}

function appendPart(lines: string[], partValue: unknown): void {
  const part = asObject(partValue);
  const type = stringValue(part.type);

  if (type === 'text') {
    const text = stringValue(part.text);
    if (text) {
      lines.push(text.trimEnd(), '');
    }
    return;
  }

  if (type === 'tool') {
    const tool = stringValue(part.tool) || 'tool';
    const state = asObject(part.state);
    const status = stringValue(state.status);
    const title = stringValue(state.title);

    lines.push(`> Tool: ${title || tool}${status ? ` (${status})` : ''}`, '');
  }
}

function getMessageSummary(message: JsonObject): string {
  const parts = Array.isArray(message.parts) ? message.parts : [];

  for (const partValue of parts) {
    const part = asObject(partValue);
    const text = stringValue(part.text);

    if (text?.trim()) {
      return text.trim().replace(/\s+/g, ' ').slice(0, 120);
    }
  }

  return '';
}

function redactSensitiveText(value: string): string {
  return value.replace(/(api[_-]?key|token|password|secret|authorization)(\s*[=:]\s*)([^\s"'`]+)/gi, '$1$2[REDACTED]');
}

function isSensitiveKey(key: string): boolean {
  return /token|secret|password|api[_-]?key|authorization|credential/i.test(key);
}

function formatRole(role: string): string {
  return role.slice(0, 1).toUpperCase() + role.slice(1);
}

function escapeMarkdownHeading(value: string): string {
  return value.replace(/#/g, '\\#').trim();
}

function asObject(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}
