const path = require('path');
const esbuild = require('esbuild');

const entry = path.join(process.cwd(), 'scripts', 'probe.ts');
const out = esbuild.buildSync({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});

// Execute bundled probe with current process.argv (supports --full, etc.)
const run = new Function('require', 'module', 'exports', '__filename', '__dirname', out.outputFiles[0].text);
const mod = { exports: {} };
run(require, mod, mod.exports, entry, path.dirname(entry));
