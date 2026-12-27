const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

const rootDir = path.resolve(__dirname, '..');
const entryFile = path.join(__dirname, 'bench-perf.ts');
const outFile = path.join(os.tmpdir(), `mergeblade-bench-${process.pid}.cjs`);

try {
  esbuild.buildSync({
    entryPoints: [entryFile],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outFile,
    absWorkingDir: rootDir,
    logLevel: 'silent',
  });

  execFileSync(process.execPath, [outFile], {
    cwd: rootDir,
    stdio: 'inherit',
  });
} finally {
  try {
    fs.unlinkSync(outFile);
  } catch {
    // Ignore cleanup errors
  }
}
