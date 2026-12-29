import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOTS = ['server', 'public/js', 'api', 'scripts', 'tests'];
const checked = [];

function collectJsFiles(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full);
    } else if (entry.isFile() && full.endsWith('.js')) {
      checked.push(full);
    }
  }
}

for (const root of ROOTS) {
  collectJsFiles(path.resolve(process.cwd(), root));
}

for (const file of checked) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

console.log(`Syntax check passed for ${checked.length} JS files.`);
