import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@jest/globals';

const ROOT = '/Users/0age/Desktop/0watch';
const WATCH_HTML = path.join(ROOT, 'dist', 'watch', 'index.html');

describe('site build', () => {
  it('emits the watch dashboard route', () => {
    execFileSync('npm', ['run', 'build:site'], { cwd: ROOT, stdio: 'pipe' });

    const html = readFileSync(WATCH_HTML, 'utf-8');
    expect(html).toContain('0watch live dashboard');
    expect(html).toContain('id="api-base"');
    expect(html).toContain('/api/wallets');
    expect(html).toContain('Risk alerts');
  });
});
