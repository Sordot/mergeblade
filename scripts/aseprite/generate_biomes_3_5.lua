-- Handcrafted Dark-Fantasy Pixel-Art Generator: Biomes 3, 4 & 5
-- (Ashen Wastes, Frostspire Keep, Iron Citadel)
-- Outputs:
--   public/assets/env/bg_ashen_wastes.png      (320x160 opaque)
--   public/assets/env/prop_ashen_wastes.png    (48x64 transparent)
--   public/assets/env/bg_frostspire_keep.png   (320x160 opaque)
--   public/assets/env/prop_frostspire_keep.png (48x64 transparent)
--   public/assets/env/bg_iron_citadel.png      (320x160 opaque)
--   public/assets/env/prop_iron_citadel.png    (48x64 transparent)

local ENV_DIR = "c:/Users/theos/Dev/mergeblade/public/assets/env/"

local function rgba(r, g, b, a)
  return app.pixelColor.rgba(r, g, b, a or 255)
end

local BAYER2 = {
  { 0, 2 },
  { 3, 1 },
}

local function bayerThreshold(x, y)
  local bx = (x % 2) + 1
  local by = (y % 2) + 1
  return (BAYER2[by][bx] + 0.5) / 4.0
end

local function put(img, x, y, col)
  if x >= 0 and x < img.width and y >= 0 and y < img.height then
    img:drawPixel(x, y, col)
  end
end

local function getp(img, x, y)
  if x >= 0 and x < img.width and y >= 0 and y < img.height then
    return img:getPixel(x, y)
  end
  return 0
end

local function hline(img, x1, x2, y, col)
  if y < 0 or y >= img.height then return end
  local a = math.max(0, math.min(x1, x2))
  local b = math.min(img.width - 1, math.max(x1, x2))
  for x = a, b do
    img:drawPixel(x, y, col)
  end
end

local function vline(img, x, y1, y2, col)
  if x < 0 or x >= img.width then return end
  local a = math.max(0, math.min(y1, y2))
  local b = math.min(img.height - 1, math.max(y1, y2))
  for y = a, b do
    img:drawPixel(x, y, col)
  end
end

local function fillRect(img, x, y, w, h, col)
  for py = y, y + h - 1 do
    hline(img, x, x + w - 1, py, col)
  end
end

local function fillCircle(img, cx, cy, r, col)
  local r2 = r * r
  for dy = -r, r do
    for dx = -r, r do
      if dx * dx + dy * dy <= r2 then
        put(img, cx + dx, cy + dy, col)
      end
    end
  end
end

local function ditherCircle(img, cx, cy, rInner, rOuter, col)
  for dy = -rOuter, rOuter do
    for dx = -rOuter, rOuter do
      local d = math.sqrt(dx * dx + dy * dy)
      if d >= rInner and d <= rOuter then
        local t = 1.0 - (d - rInner) / math.max(0.001, (rOuter - rInner))
        if t > bayerThreshold(cx + dx, cy + dy) then
          put(img, cx + dx, cy + dy, col)
        end
      end
    end
  end
end

local function drawLine(img, x0, y0, x1, y1, col, thickness)
  local steps = math.max(1, math.max(math.abs(x1 - x0), math.abs(y1 - y0)))
  local r = math.max(0, (thickness or 1) - 1)
  for i = 0, steps do
    local t = i / steps
    local px = math.floor(x0 + (x1 - x0) * t + 0.5)
    local py = math.floor(y0 + (y1 - y0) * t + 0.5)
    if r == 0 then
      put(img, px, py, col)
    else
      fillRect(img, px - math.floor(r / 2), py - math.floor(r / 2), r + 1, r + 1, col)
    end
  end
end

local function fillSkyRamp(img, stops)
  local w = img.width
  for i = 1, #stops - 1 do
    local y0, c0 = stops[i][1], stops[i][2]
    local y1, c1 = stops[i + 1][1], stops[i + 1][2]
    local span = math.max(1, y1 - y0)
    for y = y0, y1 do
      local t = (y - y0) / span
      for x = 0, w - 1 do
        local useNext = t > bayerThreshold(x, y)
        put(img, x, y, useNext and c1 or c0)
      end
    end
  end
end

local function hash2(x, y)
  local n = math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - math.floor(n)
end

local function ridgeHeight(x, seed, amp1, freq1, amp2, freq2, amp3, freq3)
  return math.sin(x * freq1 + seed) * amp1
       + math.sin(x * freq2 + seed * 1.7) * amp2
       + math.cos(x * freq3 + seed * 2.3) * amp3
end

local function applyRollingHorizonMist(img, startY, mistMidCol, groundCol, waveAmp)
  for x = 0, img.width - 1 do
    local wave = math.sin(x * 0.045) * waveAmp + math.cos(x * 0.11 + 1.3) * (waveAmp * 0.5)
    local topY = math.floor(startY + wave)
    local span = math.max(1, 159 - topY)
    for y = topY, 159 do
      local t = (y - topY) / span
      if t > 0.58 then
        local gt = (t - 0.58) / 0.42
        if gt > bayerThreshold(x, y) * 0.92 then
          put(img, x, y, groundCol)
        elseif t > bayerThreshold(x + 1, y) * 0.45 then
          put(img, x, y, mistMidCol)
        end
      else
        local mt = t / 0.58
        if mt > bayerThreshold(x, y) then
          put(img, x, y, mistMidCol)
        end
      end
    end
  end
  hline(img, 0, img.width - 1, 158, groundCol)
  hline(img, 0, img.width - 1, 159, groundCol)
end

local function saveImageAsPng(w, h, drawFn, outPath)
  local spr = Sprite(w, h, ColorMode.RGB)
  app.command.ChangePixelFormat { format = "rgb" }
  local cel = spr.cels[1]
  local img = Image(w, h, ColorMode.RGB)
  img:clear(rgba(0, 0, 0, 0))
  drawFn(img)
  cel.image = img
  cel.position = Point(0, 0)
  spr:saveCopyAs(outPath)
  spr:close()
  print("SAVED: " .. outPath .. " (" .. w .. "x" .. h .. ")")
end

local function applyOutline(img, outlineCol)
  local w, h = img.width, img.height
  local toDraw = {}
  local dirs = { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 } }
  for y = 0, h - 1 do
    for x = 0, w - 1 do
      if app.pixelColor.rgbaA(getp(img, x, y)) == 0 then
        for _, d in ipairs(dirs) do
          local nx, ny = x + d[1], y + d[2]
          if nx >= 0 and nx < w and ny >= 0 and ny < h then
            if app.pixelColor.rgbaA(getp(img, nx, ny)) > 0 then
              table.insert(toDraw, { x, y })
              break
            end
          end
        end
      end
    end
  end
  for _, pt in ipairs(toDraw) do
    put(img, pt[1], pt[2], outlineCol)
  end
end

-- ============================================================================
-- 1. BIOME 3 VISTA: ASHEN WASTES (320x160)
-- ============================================================================
saveImageAsPng(320, 160, function(img)
  -- Restrained dark charcoal-violet volcanic sky (keeps center sky dark for white/gold UI contrast)
  local cZenith  = rgba(11, 6, 13)
  local cUpper   = rgba(22, 11, 20)
  local cMidSky  = rgba(35, 15, 21)
  local cLowSky  = rgba(50, 20, 19)
  local cAshHaze = rgba(39, 19, 16)
  local cGround  = rgba(30, 17, 13) -- Matches ashen_wastes palette.groundTop (#1e110d)

  fillSkyRamp(img, {
    { 0,   cZenith },
    { 36,  cUpper },
    { 80,  cMidSky },
    { 122, cLowSky },
    { 159, cGround },
  })

  -- Smoldering ash cloud banks with broken, dithered ember-lit undersides
  local cAshCloud = rgba(19, 10, 16)
  local cEmberRim = rgba(88, 29, 21)
  local ashClouds = {
    { 18, 22, 88, 7 }, { 114, 16, 94, 8 }, { 216, 26, 86, 6 },
    { 40, 48, 70, 6 }, { 214, 46, 76, 6 },
  }
  for _, ac in ipairs(ashClouds) do
    local bx, by, bw, bh = ac[1], ac[2], ac[3], ac[4]
    for dy = 0, bh - 1 do
      local ins = math.abs(dy - math.floor(bh / 2)) * 5
      local xStart = bx + ins
      local xEnd = bx + bw - ins
      for x = xStart, xEnd do
        local undulate = math.floor(math.sin(x * 0.14 + by) * 1.2)
        if dy == bh - 1 then
          if bayerThreshold(x, by + dy) < 0.65 then
            put(img, x, by + dy + undulate, cEmberRim)
          end
        else
          put(img, x, by + dy + undulate, cAshCloud)
        end
      end
    end
  end

  -- Subtle warm caldera sky-glow dither behind central volcano peak (rInner = 0 so no dark core hole)
  ditherCircle(img, 160, 74, 0, 36, rgba(64, 24, 18))
  ditherCircle(img, 160, 74, 0, 18, rgba(96, 36, 20))

  -- Far jagged volcanic mountain range (record summitY so crater & lava veins anchor seamlessly)
  local cFarBasalt = rgba(23, 11, 14)
  local cFarRim    = rgba(58, 24, 20)
  local summitY    = {}
  for x = 0, 319 do
    -- Central twin-horned obsidian volcano caldera rises dramatically inside x = 96..224
    local calderaLift = 0
    local dist = math.abs(x - 160)
    if dist < 74 then
      local norm = 1.0 - (dist / 74.0)
      calderaLift = math.floor(norm * norm * 48)
      -- Carve jagged sunken crater notch right at the summit (x = 151..169)
      if dist < 10 then
        calderaLift = calderaLift - math.floor((1.0 - dist / 10.0) * 9)
      end
    end
    local py = math.floor(108 - calderaLift + ridgeHeight(x, 0.7, 9, 0.04, 4, 0.11, 2, 0.25))
    summitY[x] = py
    vline(img, x, py, 158, cFarBasalt)
    if dist >= 10 and dist <= 56 and (x % 2 == 0) then
      put(img, x, py, cFarRim)
    end
  end

  -- Thin glowing molten-gold & ember-orange lava fissures spidering down the central caldera (x = 136..184)
  local cLavaDeep  = rgba(136, 42, 16)
  local cLavaMid   = rgba(220, 88, 20)
  local cLavaGold  = rgba(245, 188, 66)
  local cLavaCore  = rgba(255, 236, 166)

  -- Crater rim glow nestled directly along the carved summit notch (zero floating gap)
  for x = 152, 168 do
    local sy = summitY[x]
    put(img, x, sy + 2, cLavaDeep)
    put(img, x, sy + 1, cLavaDeep)
    if x >= 154 and x <= 166 then
      put(img, x, sy, cLavaMid)
    end
    if x >= 157 and x <= 163 then
      put(img, x, sy, cLavaGold)
      put(img, x, sy + 1, cLavaMid)
    end
    if x >= 159 and x <= 161 then
      put(img, x, sy, cLavaCore)
    end
  end

  -- Main branching magma veins (kept thin 1-2px and clamped inside dark volcano silhouette)
  local yCraterL = summitY[159] + 1
  local yCraterR = summitY[162] + 1
  local veins = {
    { 159, yCraterL, 153, 88, true },
    { 153, 88, 144, 110, false },
    { 153, 88, 157, 114, false },
    { 162, yCraterR, 168, 90, true },
    { 168, 90, 177, 112, false },
    { 168, 90, 163, 108, false },
  }
  for _, vn in ipairs(veins) do
    local x0, y0, x1, y1, bright = vn[1], vn[2], vn[3], vn[4], vn[5]
    local steps = math.max(1, math.abs(y1 - y0))
    for i = 0, steps do
      local t = i / steps
      local jitter = math.floor(math.sin(i * 0.7 + x0) * 1.3)
      local vx = math.floor(x0 + (x1 - x0) * t) + jitter
      local vy = y0 + i
      if vx >= 1 and vx < 319 and vy >= (summitY[vx] or 0) then
        if vy >= (summitY[vx - 1] or 0) then put(img, vx - 1, vy, cLavaDeep) end
        if vy >= (summitY[vx + 1] or 0) then put(img, vx + 1, vy, cLavaDeep) end
        put(img, vx, vy, (bright and t < 0.65) and cLavaGold or cLavaMid)
      end
    end
  end

  -- Foreground jagged dark basalt crag foothills flanking left & right
  local cNearBasalt = rgba(16, 9, 10)
  local cNearEdge   = rgba(34, 18, 18)
  for x = 0, 319 do
    local valleyDip = (math.abs(x - 160) < 42) and 10 or 0
    local fy = math.floor(124 + valleyDip + ridgeHeight(x, 4.1, 8, 0.055, 5, 0.14, 2, 0.31))
    vline(img, x, fy, 158, cNearBasalt)
    if x % 3 == 0 then put(img, x, fy, cNearEdge) end
  end

  -- Sparse drifting ember motes
  for i = 1, 18 do
    local ex = 70 + math.floor(hash2(i, 41) * 180)
    local ey = 46 + math.floor(hash2(i, 83) * 74)
    put(img, ex, ey, (i % 3 == 0) and cLavaGold or cLavaDeep)
  end

  -- Rolling volcanic ash haze melting into #1e110d groundTop
  applyRollingHorizonMist(img, 138, cAshHaze, cGround, 3.2)
end, ENV_DIR .. "bg_ashen_wastes.png")

-- ============================================================================
-- 2. BIOME 3 PROP: ASHEN WASTES MAGMA-VEINED BASALT MONOLITH (48x64 transparent)
-- ============================================================================
saveImageAsPng(48, 64, function(img)
  local cOutline    = rgba(10, 5, 8)
  local cBasaltDark = rgba(23, 14, 18)
  local cBasaltMid  = rgba(39, 24, 29)
  local cBasaltLit  = rgba(62, 38, 44)
  local cLavaCrust  = rgba(124, 42, 18)
  local cLavaOrange = rgba(234, 88, 12)
  local cLavaGold   = rgba(245, 200, 76)
  local cLavaWhite  = rgba(255, 243, 196)

  -- Main jagged obsidian-basalt spire (y = 7..62, asymmetric fractured silhouette)
  for y = 7, 62 do
    local t = (y - 7) / 55.0
    local leftX  = math.floor(22 - t * 9 + math.sin(y * 0.22) * 1.2)
    local rightX = math.floor(24 + t * 10 + math.cos(y * 0.19) * 1.2)
    -- Stepped fracture notches on upper flanks
    if y > 18 and y < 24 then rightX = rightX - 2 end
    if y > 31 and y < 36 then leftX = leftX + 2 end
    hline(img, leftX, rightX, y, cBasaltDark)
    local midSplit = leftX + math.max(1, math.floor((rightX - leftX) * 0.48))
    hline(img, leftX, midSplit, y, cBasaltMid)
    put(img, leftX, y, cBasaltLit)
    if rightX - leftX > 4 then put(img, leftX + 1, y, cBasaltLit) end
  end

  -- Flanking side basalt shards anchored at base (y = 44..62)
  for y = 44, 62 do
    local wL = math.floor((y - 43) * 0.35)
    hline(img, 10 - math.floor(wL * 0.4), 12 + wL, y, cBasaltMid)
    put(img, 10 - math.floor(wL * 0.4), y, cBasaltLit)
  end
  for y = 47, 62 do
    local wR = math.floor((y - 46) * 0.38)
    hline(img, 33 - wR, 36 + math.floor(wR * 0.4), y, cBasaltDark)
    put(img, 33 - wR, y, cBasaltMid)
  end

  -- Branching glowing ember-gold magma cracks at the monolith's core
  for y = 17, 56 do
    local cx = 23 + math.floor(math.sin(y * 0.27) * 1.8)
    put(img, cx - 1, y, cLavaCrust)
    put(img, cx + 1, y, cLavaCrust)
    put(img, cx, y, (y % 5 == 0) and cLavaGold or cLavaOrange)
    if y == 26 or y == 38 or y == 48 then
      fillRect(img, cx - 1, y - 1, 3, 2, cLavaGold)
      put(img, cx, y, cLavaWhite)
    end
  end
  -- Secondary diagonal magma branches strictly clamped inside existing basalt pixels
  local function drawCrackInside(x0, y0, x1, y1, col, thickness)
    local steps = math.max(1, math.max(math.abs(x1 - x0), math.abs(y1 - y0)))
    local r = math.max(0, (thickness or 1) - 1)
    for i = 0, steps do
      local t = i / steps
      local px = math.floor(x0 + (x1 - x0) * t + 0.5)
      local py = math.floor(y0 + (y1 - y0) * t + 0.5)
      for dy = -math.floor(r / 2), r - math.floor(r / 2) do
        for dx = -math.floor(r / 2), r - math.floor(r / 2) do
          if app.pixelColor.rgbaA(getp(img, px + dx, py + dy)) > 0 then
            put(img, px + dx, py + dy, col)
          end
        end
      end
    end
  end
  drawCrackInside(24, 27, 29, 23, cLavaCrust, 2)
  drawCrackInside(24, 27, 28, 24, cLavaGold, 1)
  drawCrackInside(22, 41, 16, 48, cLavaCrust, 2)
  drawCrackInside(22, 41, 17, 47, cLavaOrange, 1)

  applyOutline(img, cOutline)
end, ENV_DIR .. "prop_ashen_wastes.png")

-- ============================================================================
-- 3. BIOME 4 VISTA: FROSTSPIRE KEEP (320x160)
-- ============================================================================
saveImageAsPng(320, 160, function(img)
  -- Deep midnight-blue & dark-indigo sky (deliberately dark for crisp combat HUD/reticle contrast)
  local cZenith   = rgba(6, 9, 22)
  local cUpper    = rgba(10, 18, 38)
  local cMidSky   = rgba(15, 29, 54)
  local cLowSky   = rgba(19, 39, 68)
  local cIceMist  = rgba(22, 46, 73)
  local cGround   = rgba(19, 39, 61) -- Matches frostspire_keep palette.groundTop (#13273d)

  fillSkyRamp(img, {
    { 0,   cZenith },
    { 36,  cUpper },
    { 82,  cMidSky },
    { 124, cLowSky },
    { 159, cGround },
  })

  -- Crisp distant winter stars
  for i = 1, 42 do
    local sx = math.floor(hash2(i, 13) * 316) + 2
    local sy = math.floor(hash2(i, 29) * 68) + 3
    put(img, sx, sy, (i % 5 == 0) and rgba(165, 216, 255) or rgba(76, 108, 158))
  end

  -- Moody, restrained pale-cyan & royal-violet aurora curtains undulating across upper sky
  local cAuroraViolet = rgba(42, 34, 86)
  local cAuroraTeal   = rgba(24, 68, 92)
  local cAuroraCyan   = rgba(42, 104, 128)
  for x = 18, 302 do
    local baseWave = math.floor(32 + math.sin(x * 0.035) * 9 + math.cos(x * 0.08) * 4)
    local curtainH = 12 + math.floor((math.sin(x * 0.06 + 1.1) + 1.0) * 7)
    if (x % 3 ~= 0) then
      for dy = 0, curtainH do
        local py = baseWave - dy
        local t = dy / math.max(1, curtainH)
        if py >= 6 and py < 72 then
          if t < 0.28 and bayerThreshold(x, py) < 0.75 then
            put(img, x, py, cAuroraCyan)
          elseif t < 0.65 and bayerThreshold(x, py) < 0.65 then
            put(img, x, py, cAuroraTeal)
          elseif bayerThreshold(x, py) < 0.5 then
            put(img, x, py, cAuroraViolet)
          end
        end
      end
    end
  end

  -- Razor-sharp shadowed permafrost mountain peaks (left & right framing wings)
  local cPeakShadow = rgba(10, 21, 38)
  local cPeakMid    = rgba(18, 37, 62)
  local cPeakIce    = rgba(48, 86, 124)
  local cPeakSnow   = rgba(108, 158, 198)

  local mountainPeaks = {
    { 36, 74, 52 }, { 88, 68, 56 }, { 126, 86, 40 },
    { 196, 84, 42 }, { 236, 66, 58 }, { 286, 72, 54 },
  }
  for _, pk in ipairs(mountainPeaks) do
    local px, topY, halfBase = pk[1], pk[2], pk[3]
    for y = topY, 154 do
      local frac = (y - topY) / math.max(1, (154 - topY))
      local span = math.floor(frac * halfBase)
      local ridgeShift = math.floor(math.sin((y - topY) * 0.12 + px) * 2)
      -- Left lit glacial facet + right deep shadow facet
      hline(img, px - span, px + ridgeShift, y, cPeakMid)
      hline(img, px + ridgeShift, px + span, y, cPeakShadow)
      -- Crisp snow highlight along left razor crest & center ridge spine
      put(img, px - span, y, (y < topY + 22) and cPeakSnow or cPeakIce)
      put(img, px + ridgeShift, y, cPeakIce)
    end
  end

  -- Central Hero Landmark: Gothic Ice-and-Slate Frostspire Citadel (x = 128..192, y = 48..146)
  local cKeepDark  = rgba(11, 20, 36)
  local cKeepSlate = rgba(21, 38, 64)
  local cKeepIce   = rgba(56, 98, 138)
  local cKeepSnow  = rgba(142, 196, 232)
  local cWinWarm   = rgba(194, 120, 24)
  local cWinBright = rgba(255, 231, 147)

  -- Citadel base bastion & curtain walls
  fillRect(img, 130, 106, 60, 42, cKeepDark)
  fillRect(img, 132, 106, 26, 40, cKeepSlate)
  hline(img, 130, 189, 106, cKeepSnow)

  -- Helper to draw needle-sharp Gothic spire towers
  local function drawFrostSpire(cx, spireTopY, baseTopY, halfW)
    -- Steep pointed ice-roofed spire cone
    for y = spireTopY, baseTopY do
      local t = (y - spireTopY) / math.max(1, baseTopY - spireTopY)
      local w = math.floor(t * (halfW + 1))
      hline(img, cx - w, cx + w, y, cKeepDark)
      hline(img, cx - w, cx, y, cKeepIce)
      put(img, cx - w, y, cKeepSnow)
    end
    -- Vertical slate tower shaft
    fillRect(img, cx - halfW, baseTopY + 1, halfW * 2 + 1, 146 - baseTopY, cKeepDark)
    fillRect(img, cx - halfW, baseTopY + 1, halfW, 146 - baseTopY, cKeepSlate)
    vline(img, cx - halfW, baseTopY + 1, 142, cKeepIce)
    hline(img, cx - halfW - 1, cx + halfW + 1, baseTopY + 1, cKeepSnow)
  end

  drawFrostSpire(138, 68, 88, 5)  -- Left flank spire
  drawFrostSpire(182, 70, 90, 5)  -- Right flank spire
  drawFrostSpire(160, 46, 74, 8)  -- Grand central Frostspire Keep

  -- Flying ice buttresses linking flank spires to central keep
  drawLine(img, 143, 94, 152, 84, cKeepIce, 2)
  drawLine(img, 177, 94, 168, 84, cKeepSlate, 2)

  -- Tiny warm golden slit windows along the spires
  local windows = {
    { 158, 81, 4 }, { 162, 81, 4 },
    { 160, 93, 5 }, { 138, 95, 4 }, { 182, 96, 4 },
    { 154, 114, 4 }, { 166, 114, 4 },
  }
  for _, wn in ipairs(windows) do
    vline(img, wn[1], wn[2], wn[2] + wn[3], cWinWarm)
    vline(img, wn[1], wn[2] + 1, wn[2] + wn[3] - 1, cWinBright)
  end

  -- Rolling glacial mist melting seamlessly into #13273d groundTop
  applyRollingHorizonMist(img, 137, cIceMist, cGround, 3.4)
end, ENV_DIR .. "bg_frostspire_keep.png")

-- ============================================================================
-- 4. BIOME 4 PROP: FROSTSPIRE KEEP CRYSTAL OBELISK (48x64 transparent)
-- ============================================================================
saveImageAsPng(48, 64, function(img)
  local cOutline   = rgba(7, 13, 26)
  local cObsBase   = rgba(17, 26, 44)
  local cObsMid    = rgba(31, 47, 74)
  local cCrystDeep = rgba(16, 42, 72)
  local cCrystDark = rgba(26, 68, 108)
  local cCrystMid  = rgba(48, 116, 168)
  local cCrystLit  = rgba(108, 188, 236)
  local cSnowEdge  = rgba(224, 242, 254)
  local cPureWhite = rgba(255, 255, 255)

  -- Helper to draw a 3-facet crystalline shard with snow-dusted upper ridges
  local function drawCrystalShard(cx, topY, botY, maxHalfW, tilt)
    local h = math.max(1, botY - topY)
    for y = topY, botY do
      local t = (y - topY) / h
      local shift = math.floor(t * tilt)
      local hw
      if t < 0.24 then
        hw = math.max(0, math.floor((t / 0.24) * maxHalfW))
      else
        hw = math.max(1, math.floor(maxHalfW * (1.0 - (t - 0.24) * 0.16)))
      end
      local xL = cx + shift - hw
      local xR = cx + shift + hw
      local xMid = cx + shift - math.floor(hw * 0.15)

      -- Right deep facet, middle cyan facet, left bright ice facet
      hline(img, xL, xR, y, cCrystDark)
      if xR > xMid + 1 then hline(img, xMid + 1, xR, y, cCrystDeep) end
      if xMid >= xL then hline(img, xL, xMid, y, cCrystMid) end
      if xMid > xL then put(img, xL + 1, y, cCrystLit) end

      -- Crisp snow dust along upper conical bevels & central facet spine
      if t <= 0.28 then
        put(img, xL, y, cSnowEdge)
        if t <= 0.14 then put(img, xMid, y, cPureWhite) end
      else
        put(img, xL, y, cCrystLit)
        if y % 3 ~= 0 then put(img, xMid, y, cCrystLit) end
      end
    end
  end

  -- Left & right angled flanking frost shards + tall central obelisk
  drawCrystalShard(14, 30, 58, 4, 3)
  drawCrystalShard(34, 33, 58, 4, -3)
  drawCrystalShard(24, 6,  58, 6, 0)

  -- Internal diagonal ice refraction glints across central obelisk
  drawLine(img, 20, 24, 27, 17, cSnowEdge, 1)
  drawLine(img, 20, 38, 28, 30, cCrystLit, 1)

  -- Carved dark-obsidian & snow-dusted stone socket plinth anchored at y = 62
  fillRect(img, 10, 56, 28, 7, cObsBase)
  fillRect(img, 11, 57, 16, 5, cObsMid)
  hline(img, 11, 25, 56, cSnowEdge)
  hline(img, 26, 36, 56, cCrystLit)
  put(img, 15, 55, cSnowEdge)
  put(img, 23, 55, cPureWhite)
  put(img, 31, 55, cCrystLit)

  applyOutline(img, cOutline)
end, ENV_DIR .. "prop_frostspire_keep.png")

-- ============================================================================
-- 5. BIOME 5 VISTA: IRON CITADEL (320x160) — MERGEBLADE CLIMAX
-- ============================================================================
saveImageAsPng(320, 160, function(img)
  -- Deep purplish-black obsidian storm sky
  local cZenith   = rgba(7, 4, 14)
  local cUpper    = rgba(14, 9, 28)
  local cMidSky   = rgba(23, 16, 45)
  local cLowSky   = rgba(32, 22, 58)
  local cCitMist  = rgba(26, 21, 44)
  local cGround   = rgba(21, 19, 36) -- Matches iron_citadel palette.groundTop (#151324)

  fillSkyRamp(img, {
    { 0,   cZenith },
    { 34,  cUpper },
    { 78,  cMidSky },
    { 122, cLowSky },
    { 159, cGround },
  })

  -- Brooding obsidian storm clouds with subtle royal-violet & burnished-gold edges
  local cStormDark = rgba(12, 8, 24)
  local cStormRim  = rgba(52, 34, 88)
  for _, sc in ipairs({
    { 12, 20, 92, 7 }, { 216, 18, 92, 7 },
    { 32, 46, 74, 5 }, { 214, 44, 78, 5 },
  }) do
    for dy = 0, sc[4] - 1 do
      local ins = math.abs(dy - 3) * 5
      hline(img, sc[1] + ins, sc[1] + sc[3] - ins, sc[2] + dy, cStormDark)
      if dy == sc[4] - 1 then
        hline(img, sc[1] + ins + 4, sc[1] + sc[3] - ins - 4, sc[2] + dy, cStormRim)
      end
    end
  end

  -- Dramatic Eclipsed Shining-Gold Halo Ring high behind the central spire (cx = 160, cy = 48)
  local ex, ey = 160, 48
  ditherCircle(img, ex, ey, 19, 32, rgba(48, 32, 74))
  ditherCircle(img, ex, ey, 17, 23, rgba(112, 78, 28))
  -- Crisp 2px shining-gold eclipse corona ring around pitch-black obsidian void disc
  for dy = -18, 18 do
    for dx = -18, 18 do
      local d = math.sqrt(dx * dx + dy * dy)
      if d <= 14.2 then
        put(img, ex + dx, ey + dy, rgba(8, 5, 16))
      elseif d <= 16.0 then
        put(img, ex + dx, ey + dy, rgba(255, 235, 156))
      elseif d <= 17.6 then
        put(img, ex + dx, ey + dy, rgba(245, 200, 76))
      end
    end
  end
  -- Subtle cardinal corona diamond glints on the eclipse ring
  hline(img, ex - 21, ex - 18, ey, rgba(255, 231, 147))
  hline(img, ex + 18, ex + 21, ey, rgba(255, 231, 147))
  vline(img, ex, ey - 21, ey - 18, rgba(255, 231, 147))

  -- Panoramic Fortified Viaduct Arches spanning outer left & right wings (0..319)
  local cViaDark = rgba(12, 9, 24)
  local cViaRim  = rgba(34, 25, 58)
  fillRect(img, 0, 114, 320, 42, cViaDark)
  hline(img, 0, 319, 114, cViaRim)
  for ax = 16, 304, 24 do
    if math.abs(ax - 160) > 54 then
      for y = 121, 150 do
        local aw = math.min(7, math.floor((y - 119) * 0.7))
        hline(img, ax - aw, ax + aw, y, cLowSky)
        put(img, ax - aw - 1, y, cViaRim)
      end
    end
  end

  -- Colossal Dark-Steel & Obsidian Cathedral Spires, Flying Buttresses & Luminous Gold Veins (x = 84..236)
  local cObsBody  = rgba(10, 7, 20)
  local cObsMid   = rgba(20, 14, 38)
  local cObsEdge  = rgba(44, 31, 76)
  local cGoldDim  = rgba(154, 108, 28)
  local cGoldCore = rgba(245, 200, 76)
  local cGoldLit  = rgba(255, 236, 158)

  local function drawCathedralSpire(cx, topY, shoulderY, halfW, isMain)
    -- Razor Gothic pinnacle spire
    for y = topY, shoulderY do
      local t = (y - topY) / math.max(1, shoulderY - topY)
      local w = math.floor(t * halfW)
      hline(img, cx - w, cx + w, y, cObsBody)
      if w >= 1 then
        hline(img, cx - w, cx, y, cObsMid)
        put(img, cx - w, y, cObsEdge)
        put(img, cx + w, y, cObsEdge)
      end
      if isMain and y > topY + 4 and (y % 2 == 0) then
        put(img, cx, y, cGoldDim)
      end
    end
    -- Buttressed cathedral tower shaft
    fillRect(img, cx - halfW, shoulderY + 1, halfW * 2 + 1, 154 - shoulderY, cObsBody)
    fillRect(img, cx - halfW, shoulderY + 1, halfW, 154 - shoulderY, cObsMid)
    vline(img, cx - halfW, shoulderY + 1, 150, cObsEdge)
    vline(img, cx + halfW, shoulderY + 1, 150, cObsEdge)
    hline(img, cx - halfW - 1, cx + halfW + 1, shoulderY + 1, cGoldDim)
  end

  -- Outer & inner flanking cathedral towers + grand central eclipse spire
  drawCathedralSpire(94,  78, 100, 5, false)
  drawCathedralSpire(226, 78, 100, 5, false)
  drawCathedralSpire(124, 60, 88,  7, false)
  drawCathedralSpire(196, 60, 88,  7, false)
  drawCathedralSpire(160, 34, 72, 11, true)

  -- Flying buttress arches linking the 5 spires into a unified cathedral silhouette
  drawLine(img, 99,  104, 117, 92, cObsEdge, 2)
  drawLine(img, 221, 104, 203, 92, cObsEdge, 2)
  drawLine(img, 131, 92,  149, 76, cObsEdge, 2)
  drawLine(img, 189, 92,  171, 76, cObsEdge, 2)
  drawLine(img, 131, 104, 149, 88, cObsMid,  2)
  drawLine(img, 189, 104, 171, 88, cObsMid,  2)

  -- Luminous shining-gold fracture veins & tall gilded lancet slits on the obsidian cathedral
  vline(img, 160, 78, 126, cGoldDim)
  vline(img, 160, 82, 114, cGoldCore)
  put(img, 160, 88, cGoldLit)
  put(img, 160, 98, cGoldLit)

  -- Branching gold veins across the central citadel breastwork
  drawLine(img, 160, 98,  153, 108, cGoldCore, 1)
  drawLine(img, 160, 104, 167, 115, cGoldCore, 1)
  vline(img, 124, 94, 108, cGoldCore)
  vline(img, 196, 94, 108, cGoldCore)

  -- Rolling abyssal obsidian mist melting into #151324 groundTop
  applyRollingHorizonMist(img, 138, cCitMist, cGround, 3.2)
end, ENV_DIR .. "bg_iron_citadel.png")

-- ============================================================================
-- 6. BIOME 5 PROP: IRON CITADEL OBSIDIAN PILLAR & GOLD WAR BANNER (48x64 transparent)
-- ============================================================================
saveImageAsPng(48, 64, function(img)
  local cOutline     = rgba(8, 5, 15)
  local cObsDark     = rgba(17, 11, 31)
  local cObsMid      = rgba(31, 21, 56)
  local cObsLight    = rgba(52, 36, 90)
  local cGoldShadow  = rgba(150, 104, 24)
  local cGoldCore    = rgba(245, 200, 76)
  local cGoldGleam   = rgba(255, 236, 162)
  local cBannerDark  = rgba(28, 13, 48)
  local cBannerMid   = rgba(48, 22, 82)
  local cBannerLight = rgba(70, 34, 114)

  -- Stepped purplish-black obsidian plinth anchored at y = 62
  fillRect(img, 10, 57, 20, 6, cObsDark)
  fillRect(img, 11, 57, 12, 5, cObsMid)
  hline(img, 11, 28, 57, cObsLight)
  hline(img, 12, 27, 56, cGoldShadow)

  -- Sculpted obsidian pillar shaft (x = 14..25, y = 10..55) with gold-inlaid capital & base trim
  fillRect(img, 14, 10, 12, 46, cObsDark)
  fillRect(img, 15, 11, 6, 44, cObsMid)
  vline(img, 14, 11, 55, cObsLight)
  -- Crown capital & sharp obsidian finial crest
  fillRect(img, 12, 8, 16, 3, cObsMid)
  hline(img, 12, 27, 8, cGoldCore)
  hline(img, 13, 26, 11, cGoldShadow)
  fillRect(img, 17, 5, 6, 3, cObsMid)
  fillRect(img, 19, 3, 2, 2, cGoldGleam)
  -- Subtle shining-gold fracture vein inlaid down the obsidian shaft
  drawLine(img, 19, 15, 17, 29, cGoldShadow, 1)
  drawLine(img, 17, 29, 20, 44, cGoldCore, 1)
  put(img, 18, 29, cGoldGleam)
  hline(img, 14, 25, 51, cGoldShadow)

  -- Gilded iron banner crossbar extending right from the upper pillar (x = 26..41, y = 14..15)
  fillRect(img, 26, 14, 16, 2, cGoldShadow)
  hline(img, 26, 41, 14, cGoldCore)
  put(img, 41, 14, cGoldGleam)

  -- Tattered dark-violet & shining-gold bordered Citadel War Banner (x = 27..40, y = 16..50)
  for y = 16, 49 do
    -- Tattered swallowtail V-cut & frayed notches at bottom (y >= 42)
    for x = 27, 40 do
      local centerDist = math.abs(x - 33.5)
      local swallowCut = (y > 41 + math.floor(centerDist * 1.2))
      local frayHole = (y == 39 and x == 39) or (y == 44 and x == 28)
      if not swallowCut and not frayHole then
        local col = (x < 33) and cBannerMid or cBannerDark
        if x == 29 then col = cBannerLight end
        put(img, x, y, col)
        -- Shining-gold vertical border trim on left & right edges of the banner
        if x == 27 or x == 40 then
          put(img, x, y, (y < 32) and cGoldCore or cGoldShadow)
        end
      end
    end
  end
  hline(img, 27, 40, 16, cGoldCore)

  -- Shining-gold obsidian diamond-blade crest emblazoned on the war banner (cx = 33, cy = 28)
  vline(img, 33, 22, 34, cGoldCore)
  vline(img, 34, 23, 33, cGoldShadow)
  hline(img, 30, 37, 28, cGoldCore)
  fillRect(img, 32, 27, 3, 3, cGoldGleam)

  applyOutline(img, cOutline)
end, ENV_DIR .. "prop_iron_citadel.png")
