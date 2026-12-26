import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function walkTsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

const engineForbiddenPattern =
  /from\s+['"](react|react-dom|zustand)['"/]|window\.|document\.|localStorage|AudioContext|HTMLCanvasElement/;
const shadowBlurPattern = /ctx\.shadowBlur\b/;

const violations = [];

// 1. Check strict purity of src/engine/ (non-test modules)
const engineFiles = walkTsFiles(path.join(root, 'src', 'engine')).filter(
  (f) => !f.includes(`${path.sep}__tests__${path.sep}`),
);
for (const file of engineFiles) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (engineForbiddenPattern.test(line)) {
      violations.push({
        rule: 'engine-purity',
        file: path.relative(root, file).replace(/\\/g, '/'),
        line: idx + 1,
        text: line.trim(),
      });
    }
  });
}

// 2. Check zero ctx.shadowBlur calls across src/renderer/ and src/ui/
const gpuCheckedFiles = [
  ...walkTsFiles(path.join(root, 'src', 'renderer')),
  ...walkTsFiles(path.join(root, 'src', 'ui')),
];
for (const file of gpuCheckedFiles) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const codeOnly = line.replace(/\/\/.*$/, '');
    if (shadowBlurPattern.test(codeOnly)) {
      violations.push({
        rule: 'no-canvas-shadowBlur',
        file: path.relative(root, file).replace(/\\/g, '/'),
        line: idx + 1,
        text: line.trim(),
      });
    }
  });
}

console.log(
  JSON.stringify(
    {
      engineFilesChecked: engineFiles.length,
      rendererAndUiFilesChecked: gpuCheckedFiles.length,
      enginePurityViolations: violations.filter((v) => v.rule === 'engine-purity').length,
      shadowBlurViolations: violations.filter((v) => v.rule === 'no-canvas-shadowBlur').length,
      violations,
    },
    null,
    2,
  ),
);

if (violations.length > 0) {
  process.exitCode = 1;
}
