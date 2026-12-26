const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const root = process.cwd();
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const port = Number(process.env.PROBE_PORT || 4193);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function fetchUrl(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { hostname: '127.0.0.1', port, path: urlPath, timeout: 4000 },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ urlPath, status: res.statusCode }));
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout fetching ${urlPath}`));
    });
  });
}

async function waitForServer(maxAttempts = 40) {
  for (let i = 0; i < maxAttempts; i += 1) {
    try {
      const res = await fetchUrl('/');
      if (res.status === 200) return;
    } catch {
      // retry until Vite binds
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for Vite dev server');
}

async function main() {
  const assetsDir = path.join(root, 'public', 'assets');
  const assetFiles = walk(assetsDir)
    .map((f) => '/' + path.relative(path.join(root, 'public'), f).split(path.sep).join('/'))
    .sort();

  const expectedPrecache = ['/', '/index.html', '/manifest.webmanifest', ...assetFiles];
  const probeUrls = ['/', '/index.html', '/manifest.webmanifest', '/sw.js', ...assetFiles];

  const swText = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
  const precacheMatch = swText.match(/const PRECACHE_URLS = \[([\s\S]*?)\];/);
  const precacheUrls = precacheMatch
    ? [...precacheMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    : [];
  const cacheNameMatch = swText.match(/const CACHE_NAME = '([^']+)';/);

  const closedSize = readPngSize(path.join(assetsDir, 'env', 'companion_box_closed.png'));
  const openSize = readPngSize(path.join(assetsDir, 'env', 'companion_box_open.png'));
  const greatswordWeaponSize = readPngSize(path.join(assetsDir, 'weapons', 'greatsword.png'));
  const arcaneStaffWeaponSize = readPngSize(path.join(assetsDir, 'weapons', 'arcane_staff.png'));
  const greatswordIconSize = readPngSize(path.join(assetsDir, 'items', 'greatsword.png'));
  const arcaneStaffIconSize = readPngSize(path.join(assetsDir, 'items', 'arcane_staff.png'));

  const child = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  try {
    await waitForServer();
    const results = [];
    for (const u of probeUrls) {
      results.push(await fetchUrl(u));
    }
    const ok = results.filter((r) => r.status === 200).length;
    const failed = results.filter((r) => r.status !== 200);
    const missingFromSw = expectedPrecache.filter((u) => !precacheUrls.includes(u));
    const extraInSw = precacheUrls.filter((u) => !expectedPrecache.includes(u));

    console.log(
      JSON.stringify(
        {
          totalProbedUrls: probeUrls.length,
          http200Count: ok,
          assetCount: assetFiles.length,
          failed,
          swCacheName: cacheNameMatch ? cacheNameMatch[1] : null,
          swPrecacheCount: precacheUrls.length,
          missingFromSw,
          extraInSw,
          companionBoxClosedPng: closedSize,
          companionBoxOpenPng: openSize,
          greatswordWeaponPng: greatswordWeaponSize,
          arcaneStaffWeaponPng: arcaneStaffWeaponSize,
          greatswordIconPng: greatswordIconSize,
          arcaneStaffIconPng: arcaneStaffIconSize,
        },
        null,
        2,
      ),
    );
    if (failed.length > 0 || missingFromSw.length > 0 || extraInSw.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    child.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
