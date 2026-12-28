-- Handcrafted Dark-Fantasy Pixel-Art Generator: Biomes 1 & 2 (Twilight Road, Blighted Mire)
-- Refined Pass: organic crescent cutout, wavy Bayer mist banks, curved gnarled cypress canopies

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

-- Rolling organic Bayer-dithered horizon fog bank melting seamlessly into groundCol at y=159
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
  -- Guarantee bottom 2 rows match exact groundTop RGB for 0-seam road join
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
-- 1. BIOME 1 VISTA: TWILIGHT ROAD (320x160)
-- ============================================================================
saveImageAsPng(320, 160, function(img)
  local cZenith   = rgba(8, 6, 16)
  local cUpper    = rgba(14, 11, 28)
  local cMidSky   = rgba(22, 18, 43)
  local cLowSky   = rgba(31, 27, 56)
  local cMistMid  = rgba(23, 28, 46)
  local cGround   = rgba(19, 25, 38) -- #131926

  fillSkyRamp(img, {
    { 0,   cZenith },
    { 38,  cUpper },
    { 82,  cMidSky },
    { 126, cLowSky },
    { 159, cGround },
  })

  -- Sparse twilight stars
  local starDim  = rgba(92, 88, 138)
  local starGold = rgba(204, 170, 98)
  for i = 1, 36 do
    local sx = math.floor(hash2(i, 7) * 316) + 2
    local sy = math.floor(hash2(i, 19) * 64) + 3
    if math.abs(sx - 114) > 24 or math.abs(sy - 52) > 24 then
      put(img, sx, sy, (i % 6 == 0) and starGold or starDim)
    end
  end

  -- Soft sculpted twilight cloud banks
  local cCloudDark = rgba(16, 13, 33)
  local cCloudRim  = rgba(41, 34, 72)
  local cloudBands = {
    { 42, 30, 68, 6 }, { 196, 25, 84, 6 }, { 18, 62, 60, 5 },
    { 142, 54, 74, 5 }, { 236, 50, 70, 6 },
  }
  for _, cb in ipairs(cloudBands) do
    local bx, by, bw, bh = cb[1], cb[2], cb[3], cb[4]
    for dy = 0, bh - 1 do
      local waveOff = math.floor(math.sin(dy * 1.3 + bx) * 3)
      local rowInset = math.abs(dy - math.floor(bh / 2)) * 5
      hline(img, bx + rowInset + waveOff, bx + bw - rowInset + waveOff, by + dy, cCloudDark)
      if dy == 0 then
        hline(img, bx + rowInset + 4, bx + bw - rowInset - 8, by, cCloudRim)
      end
    end
  end

  -- True mathematical crescent moon with warm shining-gold rim at (114, 52) (no cutout circle seam!)
  local mx, my = 114, 52
  ditherCircle(img, mx - 2, my, 12, 22, rgba(36, 31, 65))
  ditherCircle(img, mx - 3, my, 10, 15, rgba(68, 55, 88))
  for dy = -13, 13 do
    for dx = -13, 13 do
      local dOuter = dx * dx + dy * dy
      local sdx, sdy = dx - 5, dy + 2
      local dShadow = sdx * sdx + sdy * sdy
      if dOuter <= 144 and dShadow > 100 then
        if dOuter >= 112 or dShadow <= 122 then
          put(img, mx + dx, my + dy, rgba(245, 200, 76)) -- Warm shining-gold rim
        else
          put(img, mx + dx, my + dy, rgba(255, 240, 188)) -- Soft moonlight ivory core
        end
      end
    end
  end

  -- Far jagged mountain range
  local cFarMtn      = rgba(18, 16, 36)
  local cFarMtnLight = rgba(34, 30, 60)
  for x = 0, 319 do
    local peakY = math.floor(103 + ridgeHeight(x, 1.2, 14, 0.032, 7, 0.075, 3, 0.16))
    vline(img, x, peakY, 159, cFarMtn)
    local nextY = math.floor(103 + ridgeHeight(x + 1, 1.2, 14, 0.032, 7, 0.075, 3, 0.16))
    if nextY > peakY then
      vline(img, x, peakY, peakY + 2, cFarMtnLight)
    end
  end

  -- Midground obsidian crag ridge + central watchtower bluff
  local cMidRidge = rgba(13, 11, 26)
  local cMidRim   = rgba(29, 24, 52)
  for x = 0, 319 do
    local bluff = 0
    if x >= 140 and x <= 216 then
      local dx = (x - 178) / 38.0
      bluff = math.floor((1.0 - dx * dx) * 19)
    end
    local ry = math.floor(120 - bluff + ridgeHeight(x, 3.8, 7, 0.05, 4, 0.12, 2, 0.24))
    vline(img, x, ry, 159, cMidRidge)
    if x < 178 and (x % 3 ~= 0) then
      put(img, x, ry, cMidRim)
    end
  end

  -- Central Hero Landmark: Ruined Obsidian Watchtower (x = 152..194, y = 66..120)
  local cObsDark  = rgba(10, 8, 20)
  local cObsMid   = rgba(20, 16, 37)
  local cObsLight = rgba(39, 32, 68)
  local cObsGold  = rgba(134, 100, 40)

  fillRect(img, 166, 72, 24, 46, cObsDark)
  fillRect(img, 167, 73, 10, 44, cObsMid)
  vline(img, 166, 73, 114, cObsLight)
  vline(img, 167, 74, 108, cObsLight)
  for myRow = 78, 110, 6 do
    hline(img, 168, 188, myRow, cObsDark)
    put(img, 167, myRow - 1, cObsGold)
  end
  fillRect(img, 163, 96, 29, 22, cObsDark)
  vline(img, 163, 96, 116, cObsLight)
  fillRect(img, 152, 100, 12, 17, cObsMid)
  hline(img, 152, 163, 100, cObsLight)
  fillRect(img, 155, 105, 5, 11, cFarMtn)
  -- Broken crenellations
  fillRect(img, 165, 67, 4, 5, cObsLight)
  fillRect(img, 172, 68, 4, 4, cObsMid)
  fillRect(img, 179, 69, 3, 3, cObsMid)
  fillRect(img, 186, 67, 4, 5, cObsDark)
  -- Warm amber/gold torch glints
  local cTorchGlow = rgba(186, 108, 20)
  local cTorchCore = rgba(255, 233, 152)
  fillRect(img, 172, 81, 3, 5, cTorchGlow)
  vline(img, 173, 82, 84, cTorchCore)
  fillRect(img, 182, 89, 3, 5, cTorchGlow)
  vline(img, 183, 90, 92, cTorchCore)

  -- Near jagged pine forest treeline extending all the way into the rolling mist base (y..158)
  local cPineDark = rgba(9, 11, 20)
  local cPineTip  = rgba(18, 24, 39)
  for tx = 4, 316, 6 do
    local centerClear = (tx > 148 and tx < 194) and 8 or 0
    local treeH = 14 + math.floor(hash2(tx, 91) * 15) - centerClear
    if treeH > 5 then
      local crownBaseY = 146
      local topY = crownBaseY - treeH
      for y = topY, 158 do
        local progress = math.min(1.0, (y - topY) / treeH)
        local halfW = math.floor(progress * 4.5)
        if y <= crownBaseY and (y - topY) % 3 == 0 and halfW > 0 then halfW = halfW - 1 end
        hline(img, tx - halfW, tx + halfW, y, cPineDark)
        if y <= crownBaseY and halfW >= 1 then put(img, tx - halfW, y, cPineTip) end
      end
    end
  end

  -- Soft rolling Bayer mist bank melting pines seamlessly into #131926 groundTop
  applyRollingHorizonMist(img, 139, cMistMid, cGround, 3.0)
end, ENV_DIR .. "bg_twilight_road.png")

-- ============================================================================
-- 2. BIOME 1 PROP: TWILIGHT ROAD LANTERN POST (48x64 transparent)
-- ============================================================================
saveImageAsPng(48, 64, function(img)
  local cOutline   = rgba(11, 7, 20)
  local cIronDark  = rgba(20, 16, 36)
  local cIronMid   = rgba(36, 30, 60)
  local cIronLight = rgba(62, 53, 96)
  local cIronWarm  = rgba(118, 88, 52)
  local cStoneDark = rgba(24, 21, 38)
  local cStoneMid  = rgba(42, 38, 64)
  local cStoneTop  = rgba(66, 60, 94)
  local cIvyDark   = rgba(18, 40, 31)
  local cIvyLight  = rgba(36, 74, 54)
  local cGoldDeep  = rgba(180, 102, 18)
  local cGoldCore  = rgba(245, 200, 76)
  local cGoldGleam = rgba(255, 244, 196)

  fillRect(img, 12, 58, 16, 5, cStoneDark)
  fillRect(img, 13, 58, 10, 4, cStoneMid)
  hline(img, 13, 26, 58, cStoneTop)
  fillRect(img, 14, 53, 12, 5, cStoneDark)
  fillRect(img, 15, 53, 7, 4, cStoneMid)
  hline(img, 15, 24, 53, cStoneTop)

  fillRect(img, 18, 8, 4, 45, cIronDark)
  vline(img, 19, 9, 52, cIronMid)
  vline(img, 18, 9, 52, cIronLight)
  vline(img, 21, 16, 36, cIronWarm)
  fillRect(img, 17, 36, 6, 2, cIronMid)
  put(img, 17, 36, cIronLight)
  fillRect(img, 17, 13, 6, 2, cIronMid)
  put(img, 17, 13, cIronLight)
  fillRect(img, 19, 5, 2, 3, cIronLight)
  put(img, 19, 4, cIronLight)

  fillRect(img, 22, 11, 16, 2, cIronMid)
  hline(img, 22, 37, 11, cIronLight)
  for i = 0, 7 do
    put(img, 22 + i, 18 - i, cIronMid)
    put(img, 22 + i, 19 - i, cIronWarm)
  end
  vline(img, 35, 13, 17, cIronLight)

  hline(img, 33, 37, 18, cIronLight)
  hline(img, 31, 39, 19, cIronMid)
  hline(img, 30, 40, 20, cIronDark)
  put(img, 31, 19, cIronLight)
  put(img, 30, 20, cIronWarm)

  fillRect(img, 31, 21, 9, 10, cGoldDeep)
  fillRect(img, 32, 22, 7, 8, cGoldCore)
  fillRect(img, 34, 24, 3, 5, cGoldGleam)
  put(img, 35, 23, rgba(255, 255, 255))

  vline(img, 31, 21, 30, cIronDark)
  vline(img, 39, 21, 30, cIronDark)
  vline(img, 35, 21, 22, cIronDark)
  hline(img, 31, 39, 31, cIronMid)
  hline(img, 33, 37, 32, cIronDark)
  put(img, 35, 33, cIronWarm)

  local ivyPts = {
    { 17, 49 }, { 18, 47 }, { 19, 45 }, { 21, 44 }, { 22, 42 },
    { 20, 40 }, { 18, 39 }, { 17, 33 }, { 19, 31 }, { 21, 29 },
  }
  for idx, p in ipairs(ivyPts) do
    put(img, p[1], p[2], (idx % 2 == 0) and cIvyLight or cIvyDark)
    put(img, p[1], p[2] + 1, cIvyDark)
  end

  applyOutline(img, cOutline)
end, ENV_DIR .. "prop_twilight_road.png")

-- ============================================================================
-- 3. BIOME 2 VISTA: BLIGHTED MIRE (320x160)
-- ============================================================================
saveImageAsPng(320, 160, function(img)
  local cZenith   = rgba(9, 8, 16)
  local cUpper    = rgba(14, 19, 24)
  local cMidSky   = rgba(16, 30, 30)
  local cLowSky   = rgba(20, 41, 36)
  local cBogFog   = rgba(24, 51, 42)
  local cGround   = rgba(18, 36, 29) -- #12241d

  fillSkyRamp(img, {
    { 0,   cZenith },
    { 34,  cUpper },
    { 78,  cMidSky },
    { 122, cLowSky },
    { 159, cGround },
  })

  -- Pale sickly bog moon at (202, 52) veiled behind organic shredded cloud wisps
  local mx, my = 202, 52
  ditherCircle(img, mx, my, 13, 24, rgba(24, 45, 39))
  fillCircle(img, mx, my, 11, rgba(142, 178, 156))
  fillCircle(img, mx - 1, my - 1, 8, rgba(196, 224, 202))
  for dx = -17, 17 do
    local w1 = math.floor(math.sin(dx * 0.25) * 1.4)
    put(img, mx + dx, my - 3 + w1, rgba(15, 27, 27))
    put(img, mx + dx, my - 2 + w1, rgba(21, 37, 34))
    put(img, mx + dx - 2, my + 4 - w1, rgba(15, 27, 27))
    put(img, mx + dx - 2, my + 5 - w1, rgba(21, 37, 34))
  end

  -- Overcast mire cloud strata
  for _, cb in ipairs({ { 24, 28, 86, 5 }, { 112, 38, 66, 4 }, { 232, 32, 74, 5 }, { 48, 58, 72, 4 } }) do
    for dy = 0, cb[4] - 1 do
      local ins = dy * 4
      hline(img, cb[1] + ins, cb[1] + cb[3] - ins, cb[2] + dy, rgba(12, 21, 23))
    end
  end

  -- Distant bog hills
  local cFarMarsh = rgba(12, 25, 22)
  for x = 0, 319 do
    local hy = math.floor(114 + ridgeHeight(x, 2.4, 8, 0.03, 4, 0.09, 2, 0.2))
    vline(img, x, hy, 158, cFarMarsh)
  end

  -- Central Hero Landmark: Sunken Mossy Gothic Stone Viaduct Arches (x = 110..210, y = 90..154)
  local cRuinDark   = rgba(10, 19, 17)
  local cRuinMid    = rgba(19, 34, 30)
  local cRuinRim    = rgba(36, 61, 51)
  local cMossBright = rgba(44, 112, 80)

  fillRect(img, 112, 91, 96, 62, cRuinDark)
  hline(img, 114, 206, 91, cRuinRim)
  fillRect(img, 114, 92, 92, 5, cRuinMid)
  fillRect(img, 134, 90, 9, 4, cMidSky)
  fillRect(img, 178, 90, 12, 5, cMidSky)

  local archCenters = { 130, 160, 190 }
  for _, ax in ipairs(archCenters) do
    for y = 103, 152 do
      local archHalf = math.min(9, math.floor((y - 100) * 0.78))
      hline(img, ax - archHalf, ax + archHalf, y, (y < 126) and cLowSky or cFarMarsh)
      put(img, ax + archHalf + 1, y, cRuinRim)
    end
  end
  for mxVine = 115, 205, 4 do
    local vLen = 3 + math.floor(hash2(mxVine, 33) * 9)
    vline(img, mxVine, 96, 96 + vLen, (mxVine % 8 == 0) and cMossBright or cRuinRim)
  end

  -- Organic Gnarled Dead Cypress & Weeping Willow Silhouettes (angled crooked boughs + clustered moss)
  local cTreeDark = rgba(8, 15, 13)
  local cTreeRim  = rgba(17, 34, 28)
  local cTreeMoss = rgba(24, 54, 42)
  local trees = {
    { 54, 72, 1.0 },
    { 88, 82, 0.82 },
    { 234, 80, 0.85 },
    { 270, 70, 1.05 },
  }
  for _, tr in ipairs(trees) do
    local tx, topY, sc = tr[1], tr[2], tr[3]
    for y = topY, 155 do
      local sway = math.floor(math.sin((y - topY) * 0.08 + tx) * 3)
      local flare = (y > 136) and math.floor((y - 136) * 0.45) or 0
      local rad = 1 + math.floor(((y - topY) / 76.0) * 3.8 * sc) + flare
      hline(img, tx + sway - rad, tx + sway + rad, y, cTreeDark)
      put(img, tx + sway + rad, y, cTreeRim)
    end
    -- Angled gnarled limbs arching upward & outward, draped in organic weeping moss clusters
    local limbs = {
      { -18 * sc, -4, 3 },
      { -11 * sc, -10, 6 },
      { 12 * sc, -9, 5 },
      { 19 * sc, -2, 10 },
    }
    for _, lb in ipairs(limbs) do
      local x1 = math.floor(tx + lb[1])
      local y1 = math.floor(topY + lb[3] + lb[2])
      local y0 = math.floor(topY + lb[3] + 6)
      drawLine(img, tx, y0, x1, y1, cTreeDark, 2)
      -- Clustered weeping foliage & moss strands along limb arc
      local minX, maxX = math.min(tx, x1), math.max(tx, x1)
      for hx = minX, maxX, 2 do
        local frac = (hx - minX) / math.max(1, maxX - minX)
        local hy = math.floor(y0 + (y1 - y0) * (x1 < tx and (1 - frac) or frac))
        fillCircle(img, hx, hy, 2, cTreeDark)
        local hangLen = 5 + math.floor(hash2(hx, hy) * 10)
        vline(img, hx, hy + 1, hy + hangLen, (hx % 4 == 0) and cMossBright or cTreeMoss)
      end
    end
  end

  -- Soft undulating Bayer marsh fog ribbons & glowing emerald will-o'-wisp motes
  applyRollingHorizonMist(img, 132, cBogFog, cGround, 3.8)

  local wisps = { { 98, 128 }, { 145, 123 }, { 176, 130 }, { 220, 125 } }
  for _, wp in ipairs(wisps) do
    ditherCircle(img, wp[1], wp[2], 1, 4, rgba(16, 94, 68))
    fillRect(img, wp[1] - 1, wp[2] - 1, 3, 3, rgba(52, 211, 153))
    put(img, wp[1], wp[2], rgba(220, 252, 231))
  end
end, ENV_DIR .. "bg_blighted_mire.png")

-- ============================================================================
-- 4. BIOME 2 PROP: BLIGHTED MIRE ROOT & FUNGAL WAYSTONE (48x64 transparent)
-- ============================================================================
saveImageAsPng(48, 64, function(img)
  local cOutline    = rgba(7, 12, 10)
  local cSlateDark  = rgba(19, 30, 27)
  local cSlateMid   = rgba(32, 48, 43)
  local cSlateLight = rgba(52, 74, 66)
  local cMossDark   = rgba(20, 56, 40)
  local cMossBright = rgba(44, 112, 78)
  local cRootDark   = rgba(24, 18, 16)
  local cRootMid    = rgba(42, 31, 27)
  local cRootLight  = rgba(64, 48, 40)
  local cFungusGill = rgba(6, 95, 70)
  local cFungusMid  = rgba(16, 185, 129)
  local cFungusRim  = rgba(110, 231, 183)
  local cFungusDot  = rgba(220, 252, 231)

  for y = 15, 61 do
    local taper = math.floor(math.max(0, (24 - y)) * 0.45)
    local x1 = 17 + taper
    local x2 = 30 - taper
    hline(img, x1, x2, y, cSlateDark)
    hline(img, x1, x1 + math.max(2, math.floor((x2 - x1) * 0.55)), y, cSlateMid)
    put(img, x1, y, cSlateLight)
  end
  hline(img, 24, 29, 28, rgba(0, 0, 0, 0))
  hline(img, 26, 29, 29, rgba(0, 0, 0, 0))
  vline(img, 23, 33, 43, cFungusGill)
  vline(img, 23, 35, 41, cFungusMid)
  put(img, 23, 38, cFungusDot)

  for x = 17, 28 do
    local drop = 3 + math.floor(hash2(x, 12) * 5)
    vline(img, x, 14, 14 + drop, cMossDark)
    put(img, x, 14, cMossBright)
    put(img, x, 15, cMossBright)
  end

  hline(img, 10, 37, 61, cRootDark)
  hline(img, 9, 38, 62, cRootDark)
  hline(img, 11, 35, 60, cRootMid)
  for i = 0, 16 do
    local rx = 12 + i
    local ry = 60 - math.floor(i * 0.9)
    fillRect(img, rx, ry, 3, 3, cRootDark)
    put(img, rx, ry, cRootLight)
    put(img, rx + 1, ry, cRootMid)
  end
  for i = 0, 11 do
    local rx = 35 - i
    local ry = 61 - math.floor(i * 0.75)
    fillRect(img, rx, ry, 3, 3, cRootDark)
    put(img, rx, ry, cRootMid)
  end

  local function drawGlowMushroom(cx, cy, rad)
    fillRect(img, cx - 1, cy + 1, 2, 4, cSlateLight)
    hline(img, cx - rad, cx + rad, cy, cFungusGill)
    for dy = 1, rad do
      local w = math.max(1, rad - dy + 1)
      hline(img, cx - w, cx + w, cy - dy, cFungusMid)
      put(img, cx - w, cy - dy, cFungusRim)
    end
    put(img, cx - 1, cy - math.max(1, rad - 1), cFungusDot)
    put(img, cx + 1, cy - 1, cFungusDot)
  end

  drawGlowMushroom(23, 13, 4)
  drawGlowMushroom(14, 42, 4)
  drawGlowMushroom(32, 48, 3)

  applyOutline(img, cOutline)
end, ENV_DIR .. "prop_blighted_mire.png")
