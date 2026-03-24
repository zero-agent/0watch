import { describe, expect, it } from '@jest/globals';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IndexerDB } from '../../src/indexer/db.js';

describe('IndexerDB', () => {
  it('creates missing parent directories for file-backed databases', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), '0watch-db-'));
    const dbPath = join(tempRoot, 'nested', '0watch.db');

    try {
      const db = new IndexerDB(dbPath);
      db.close();

      expect(existsSync(dbPath)).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
