import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenCodeSession } from '../sessions/opencodeCli';
import { buildSessionExportFilename, deduplicateSessions, sanitizeFilename } from '../utils/export';

function createSession(id: string, title = 'Same title'): OpenCodeSession {
  return {
    id,
    title,
    directory: '/workspace',
    projectId: 'project',
    created: 1,
    updated: 1,
    summaryFiles: 0,
    summaryAdditions: 0,
    summaryDeletions: 0,
    cost: 0,
    tokensInput: 0,
    tokensOutput: 0,
    archived: false
  };
}

test('export filenames remain unique for sessions with the same title', () => {
  const first = buildSessionExportFilename(createSession('ses_1234567890'), 'md');
  const second = buildSessionExportFilename(createSession('ses_0987654321'), 'md');
  assert.notEqual(first, second);
  assert.match(first, /^Same title-ses_1234567890\.md$/);
});

test('deduplicateSessions keeps the first occurrence of each session', () => {
  const first = createSession('ses_first');
  const duplicate = createSession('ses_first', 'Changed');
  const second = createSession('ses_second');
  assert.deepEqual(deduplicateSessions([first, duplicate, second]), [first, second]);
});

test('sanitizeFilename removes reserved characters and trailing dots', () => {
  assert.equal(sanitizeFilename(' report: a/b?.  '), 'report- a-b-');
});
