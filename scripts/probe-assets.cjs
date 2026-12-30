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

  // Enforce custom pixel-art biome backdrop (320x160) & roadside prop (48x64) contract across all 5 Biomes
  const BIOME_IDS = [
    'twilight_road',
    'blighted_mire',
    'ashen_wastes',
    'frostspire_keep',
    'iron_citadel',
  ];
  const envDir = path.join(assetsDir, 'env');
  const biomeBackdropChecks = [];
  const biomePropChecks = [];
  const biomeEnvContractFailures = [];

  for (const biomeId of BIOME_IDS) {
    const bgFile = `bg_${biomeId}.png`;
    const bgPath = path.join(envDir, bgFile);
    if (!fs.existsSync(bgPath)) {
      biomeEnvContractFailures.push(`${bgFile} missing`);
    } else {
      const bgSize = readPngSize(bgPath);
      if (bgSize.width !== 320 || bgSize.height !== 160) {
        biomeEnvContractFailures.push(
          `${bgFile}: expected 320x160, got ${bgSize.width}x${bgSize.height}`,
        );
      } else {
        biomeBackdropChecks.push({ id: biomeId, width: bgSize.width, height: bgSize.height });
      }
    }

    const propFile = `prop_${biomeId}.png`;
    const propPath = path.join(envDir, propFile);
    if (!fs.existsSync(propPath)) {
      biomeEnvContractFailures.push(`${propFile} missing`);
    } else {
      const propSize = readPngSize(propPath);
      if (propSize.width !== 48 || propSize.height !== 64) {
        biomeEnvContractFailures.push(
          `${propFile}: expected 48x64, got ${propSize.width}x${propSize.height}`,
        );
      } else {
        biomePropChecks.push({ id: biomeId, width: propSize.width, height: propSize.height });
      }
    }
  }

  // Enforce 48x48 pixel-art Road Fork vignette PNG contract across all 4 RoadChoiceKind events
  const ROAD_FORK_KINDS = ['standard', 'elite_ambush', 'blood_shrine', 'wandering_tinker'];
  const uiDir = path.join(assetsDir, 'ui');
  const roadVignetteChecks = [];
  const roadVignetteContractFailures = [];

  for (const kind of ROAD_FORK_KINDS) {
    const file = `road_${kind}.png`;
    const fullPath = path.join(uiDir, file);
    if (!fs.existsSync(fullPath)) {
      roadVignetteContractFailures.push(`${file} missing`);
    } else {
      const size = readPngSize(fullPath);
      if (size.width !== 48 || size.height !== 48) {
        roadVignetteContractFailures.push(
          `${file}: expected 48x48, got ${size.width}x${size.height}`,
        );
      } else {
        roadVignetteChecks.push({ id: kind, width: size.width, height: size.height });
      }
    }
  }

  // Enforce expanded per-tier sprite sheet contract across all 15 enemies & Road Bosses:
  // - 10 standard enemies: 1088x64 (17 frames, 9 tags)
  // - 5 Road Bosses (*_boss): 1408x64 (22 frames, 11 tags)
  const REQUIRED_STANDARD_ENEMY_TAGS = [
    'idle',
    'approach',
    'telegraph',
    'strike',
    'stagger',
    'hit',
    'death',
    'telegraph_alt',
    'strike_alt',
  ];
  const REQUIRED_BOSS_ENEMY_TAGS = [
    ...REQUIRED_STANDARD_ENEMY_TAGS,
    'telegraph_sig',
    'strike_sig',
  ];
  const enemiesDir = path.join(assetsDir, 'enemies');
  const enemyPngFiles = fs
    .readdirSync(enemiesDir)
    .filter((f) => f.endsWith('.png'))
    .sort();
  const standardSheetChecks = [];
  const bossSheetChecks = [];
  const enemyContractFailures = [];

  if (enemyPngFiles.length !== 15) {
    enemyContractFailures.push(`Expected 15 enemy PNGs, found ${enemyPngFiles.length}`);
  }

  for (const pngFile of enemyPngFiles) {
    const base = pngFile.replace(/\.png$/, '');
    const isBossSheet = base.endsWith('_boss');
    const expectedWidth = isBossSheet ? 1408 : 1088;
    const expectedFrames = isBossSheet ? 22 : 17;
    const requiredTags = isBossSheet ? REQUIRED_BOSS_ENEMY_TAGS : REQUIRED_STANDARD_ENEMY_TAGS;
    const pngPath = path.join(enemiesDir, pngFile);
    const jsonPath = path.join(enemiesDir, `${base}.json`);
    const size = readPngSize(pngPath);
    if (size.width !== expectedWidth || size.height !== 64) {
      enemyContractFailures.push(
        `${pngFile}: expected ${expectedWidth}x64, got ${size.width}x${size.height}`,
      );
    }
    if (!fs.existsSync(jsonPath)) {
      enemyContractFailures.push(`${base}.json missing`);
      continue;
    }
    const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const frameCount = Array.isArray(json.frames) ? json.frames.length : 0;
    const tagNames = Array.isArray(json.meta?.frameTags)
      ? json.meta.frameTags.map((t) => t.name)
      : [];
    const missingTags = requiredTags.filter((t) => !tagNames.includes(t));
    if (frameCount !== expectedFrames || missingTags.length > 0) {
      enemyContractFailures.push(
        `${base}.json: frames=${frameCount} (expected ${expectedFrames}), missingTags=[${missingTags.join(',')}]`,
      );
    }
    const check = {
      id: base,
      width: size.width,
      height: size.height,
      frames: frameCount,
      tags: tagNames.length,
    };
    if (isBossSheet) {
      bossSheetChecks.push(check);
    } else {
      standardSheetChecks.push(check);
    }
  }

  if (standardSheetChecks.length !== 10) {
    enemyContractFailures.push(`Expected 10 standard enemy sheets, found ${standardSheetChecks.length}`);
  }
  if (bossSheetChecks.length !== 5) {
    enemyContractFailures.push(`Expected 5 Road Boss sheets, found ${bossSheetChecks.length}`);
  }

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
          standardSheetsVerified1088x64: standardSheetChecks.length,
          bossSheetsVerified1408x64: bossSheetChecks.length,
          enemyContractFailures,
          biomeBackdropsVerified320x160: biomeBackdropChecks.length,
          biomePropsVerified48x64: biomePropChecks.length,
          biomeEnvContractFailures,
          roadVignettesVerified48x48: roadVignetteChecks.length,
          roadVignetteContractFailures,
        },
        null,
        2,
      ),
    );
    if (
      failed.length > 0 ||
      missingFromSw.length > 0 ||
      extraInSw.length > 0 ||
      enemyContractFailures.length > 0 ||
      biomeEnvContractFailures.length > 0 ||
      roadVignetteContractFailures.length > 0
    ) {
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
