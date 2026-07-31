import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPathComparisonKey, isSameOrChildDirectory, normalizePath } from '../utils/path';

test('normalizePath normalizes separators and trailing slashes', () => {
  assert.equal(normalizePath('C:\\work\\\\project\\'), 'C:/work/project');
  assert.equal(normalizePath('/work/project///'), '/work/project');
});

test('isSameOrChildDirectory respects directory boundaries', () => {
  assert.equal(isSameOrChildDirectory('/work/project', '/work/project'), true);
  assert.equal(isSameOrChildDirectory('/work/project', '/work/project/src'), true);
  assert.equal(isSameOrChildDirectory('/work/project', '/work/project-old'), false);
});

test('path comparison uses platform case sensitivity', () => {
  const left = getPathComparisonKey('/Work/Project');
  const right = getPathComparisonKey('/work/project');
  assert.equal(left === right, process.platform === 'win32');
});
