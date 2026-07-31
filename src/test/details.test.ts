import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifySessionHealth } from '../sessions/details';
import { OpenCodeSession } from '../sessions/opencodeCli';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 6, 28);

function createSession(overrides: Partial<OpenCodeSession> = {}): OpenCodeSession {
  return {
    id: 'ses_test',
    title: 'Implemented feature',
    directory: '/workspace',
    projectId: 'project',
    created: NOW - DAY_MS,
    updated: NOW - DAY_MS,
    summaryFiles: 0,
    summaryAdditions: 0,
    summaryDeletions: 0,
    cost: 0,
    tokensInput: 0,
    tokensOutput: 0,
    archived: false,
    ...overrides
  };
}

test('zero token metadata alone does not mark a session empty', () => {
  assert.equal(classifySessionHealth(createSession(), NOW).status, 'healthy');
});

test('an exported session with zero messages is marked empty', () => {
  const health = classifySessionHealth(createSession(), NOW, 0);
  assert.equal(health.status, 'empty');
  assert.match(health.reason, /No messages/);
});

test('old sessions remain eligible for stale cleanup', () => {
  const health = classifySessionHealth(createSession({ updated: NOW - 91 * DAY_MS }), NOW, 3);
  assert.equal(health.status, 'stale');
});
