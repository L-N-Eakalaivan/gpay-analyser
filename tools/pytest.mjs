/**
 * Runs the backend test suite with the project's virtualenv when one exists,
 * so `npm test` works without activating the venv first.
 */
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const candidates = [
  join('backend', '.venv', 'Scripts', 'python.exe'),
  join('backend', '.venv', 'bin', 'python'),
];

const python = candidates.find((path) => existsSync(path)) ?? 'python';
const result = spawnSync(python, ['-m', 'pytest', 'backend/tests', '-q'], {
  stdio: 'inherit',
  env: { ...process.env, GPAY_DATA_DIR: process.env.GPAY_DATA_DIR ?? '' },
});

if (result.error) {
  console.error(`Could not start ${python}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
