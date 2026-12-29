import test from 'node:test';
import assert from 'node:assert/strict';
import { toCount, toPostgresPlaceholders } from '../src/db/query';

test('toPostgresPlaceholders converts positional ? while preserving quoted literals', () => {
  const sql = `SELECT * FROM assets WHERE organisation_id = ? AND notes != 'why?' AND status = ? AND title = 'it''s ok?' AND criticality = ?`;
  const expected = `SELECT * FROM assets WHERE organisation_id = $1 AND notes != 'why?' AND status = $2 AND title = 'it''s ok?' AND criticality = $3`;
  assert.equal(toPostgresPlaceholders(sql), expected);
});

test('toCount normalizes string BIGINT counts safely', () => {
  assert.equal(toCount('42'), 42);
  assert.equal(toCount(7), 7);
  assert.equal(toCount(null), 0);
  assert.equal(toCount(undefined), 0);
  assert.equal(toCount('not-a-number'), 0);
});
