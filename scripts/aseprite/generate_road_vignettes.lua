-- Handcrafted 48x48 Dark-Fantasy Pixel-Art Road Fork Vignettes (Obsidian & Gold)
-- Generates:
--   public/assets/ui/road_standard.png
--   public/assets/ui/road_elite_ambush.png
--   public/assets/ui/road_blood_shrine.png
--   public/assets/ui/road_wandering_tinker.png

local OUT_DIR = "c:/Users/theos/Dev/mergeblade/public/assets/ui/"
app.fs.makeAllDirectories(OUT_DIR)

local function rgba(r, g, b, a)
  return app.pixelColor.rgba(r, g, b, a or 255)
end

local TRANSPARENT = rgba(0, 0, 0, 0)
local KEYLINE = rgba(8, 5, 14, 255) -- #08050e strict 1px outer silhouette

local function put(img, x, y, col)
  if x >= 0 and x < img.width and y >= 0 and y < img.height then
    img:drawPixel(x, y, col)
  end
end

local function getp(img, x, y)
  if x >= 0 and x < img.width and y >= 0 and y < img.height then
    return img:getPixel(x, y)
  end
  return TRANSPARENT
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

local function drawLine(img, x0, y0, x1, y1, col, thick)
  local t = thick or 1
  local dx = math.abs(x1 - x0)
  local sx = x0 < x1 and 1 or -1
  local dy = -math.abs(y1 - y0)
  local sy = y0 < y1 and 1 or -1
  local err = dx + dy
  local x, y = x0, y0
  while true do
    if t <= 1 then
      put(img, x, y, col)
    else
      local r = math.floor(t / 2)
      fillRect(img, x - r, y - r, t, t, col)
    end
    if x == x1 and y == y1 then break end
    local e2 = 2 * err
    if e2 >= dy then
      err = err + dy
      x = x + sx
    end
    if e2 <= dx then
      err = err + dx
      y = y + sy
    end
  end
end

-- Applies a crisp 1px #08050e dark-obsidian outer keyline around all opaque pixels
local function applyOuterKeyline(img)
  local toOutline = {}
  for y = 0, img.height - 1 do
    for x = 0, img.width - 1 do
      if app.pixelColor.rgbaA(getp(img, x, y)) == 0 then
        local touchesOpaque = false
        local dirs = { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 } }
        for _, d in ipairs(dirs) do
          local nx, ny = x + d[1], y + d[2]
          if nx >= 0 and nx < img.width and ny >= 0 and ny < img.height then
            if app.pixelColor.rgbaA(getp(img, nx, ny)) > 0 then
              touchesOpaque = true
              break
            end
          end
        end
        if touchesOpaque then
          table.insert(toOutline, { x, y })
        end
      end
    end
  end
  for _, pt in ipairs(toOutline) do
    put(img, pt[1], pt[2], KEYLINE)
  end
end

local function createVignette(filename, drawFn)
  local spr = Sprite(48, 48, ColorMode.RGB)
  local cel = spr.cels[1]
  local img = Image(48, 48, ColorMode.RGB)
  img:clear(TRANSPARENT)

  drawFn(img)

  cel.image = img
  cel.position = Point(0, 0)
  local fullPath = OUT_DIR .. filename
  spr:saveCopyAs(fullPath)
  spr:close()
  print("SAVED " .. fullPath)
end

-- ============================================================================
-- 1. STANDARD ROAD: Obsidian Waystone Milepost & Gilded Road Lantern
-- ============================================================================
createVignette("road_standard.png", function(img)
  local obsDark = rgba(20, 13, 33)
  local obsMid = rgba(36, 25, 58)
  local obsHi = rgba(59, 43, 92)
  local slateEdge = rgba(96, 82, 133)
  local ironDark = rgba(30, 35, 48)
  local ironHi = rgba(100, 116, 139)
  local goldShadow = rgba(161, 98, 7)
  local goldMid = rgba(234, 179, 8)
  local goldBright = rgba(254, 240, 138)
  local flameOrange = rgba(245, 158, 11)
  local flameCore = rgba(255, 251, 235)

  -- Stepped flagstone plinth base
  fillRect(img, 7, 40, 26, 4, obsDark)
  hline(img, 8, 31, 40, obsHi)
  fillRect(img, 10, 36, 20, 4, obsMid)
  hline(img, 11, 28, 36, slateEdge)
  vline(img, 19, 40, 43, KEYLINE)

  -- Carved obsidian obelisk / waystone shaft (x=13..25, y=9..36)
  fillRect(img, 13, 11, 13, 25, obsDark)
  fillRect(img, 14, 11, 8, 25, obsMid)
  vline(img, 14, 12, 35, obsHi)
  vline(img, 15, 12, 24, slateEdge)

  -- Pointed obelisk capstone (y=5..10)
  for row = 0, 5 do
    local y = 5 + row
    local hw = 1 + row
    hline(img, 19 - hw, 19 + hw, y, obsMid)
    put(img, 19 - hw, y, slateEdge)
    put(img, 19 + hw, y, obsDark)
  end

  -- Chiseled gold directional road chevron & vertical gold vein on the obelisk
  vline(img, 19, 17, 32, goldShadow)
  vline(img, 18, 18, 31, goldMid)
  -- Gold chevron pointing up-forward
  drawLine(img, 15, 20, 19, 16, goldBright, 1)
  drawLine(img, 19, 16, 23, 20, goldMid, 1)
  drawLine(img, 15, 21, 19, 17, goldMid, 1)
  drawLine(img, 19, 17, 23, 21, goldShadow, 1)
  put(img, 19, 15, flameCore)

  -- Wrought-iron lantern bracket extending right (x=26..37, y=13..18)
  hline(img, 26, 37, 14, ironDark)
  hline(img, 26, 36, 13, ironHi)
  drawLine(img, 26, 19, 32, 14, ironDark, 1)
  vline(img, 36, 15, 18, ironHi)

  -- Hanging gilded iron road lantern (center x=36, y=19..32)
  -- Lantern roof
  hline(img, 34, 38, 19, ironHi)
  hline(img, 32, 40, 20, goldMid)
  hline(img, 31, 41, 21, ironDark)
  -- Glass chamber glowing warm amber-gold
  fillRect(img, 33, 22, 7, 8, flameOrange)
  fillRect(img, 34, 23, 5, 6, goldBright)
  fillRect(img, 35, 24, 3, 4, flameCore)
  -- Iron cage bars & base
  vline(img, 32, 22, 29, ironDark)
  vline(img, 40, 22, 29, ironDark)
  vline(img, 36, 22, 29, goldShadow)
  hline(img, 32, 40, 30, goldMid)
  hline(img, 34, 38, 31, ironDark)
  put(img, 36, 32, goldMid)

  -- Crisp 4-point star glints around lantern (drawn BEFORE applyOuterKeyline for 1px #08050e silhouette)
  put(img, 43, 25, flameCore)
  put(img, 9, 23, goldBright)

  applyOuterKeyline(img)
end)

-- ============================================================================
-- 2. ELITE AMBUSH: Crossed Notched War-Blades & Horned Champion War-Helm
-- ============================================================================
createVignette("road_elite_ambush.png", function(img)
  local steelDark = rgba(30, 36, 52)
  local steelMid = rgba(71, 85, 105)
  local steelBright = rgba(148, 163, 184)
  local steelEdge = rgba(226, 232, 240)
  local helmObs = rgba(25, 18, 38)
  local helmMid = rgba(48, 36, 71)
  local helmHi = rgba(82, 65, 115)
  local goldDark = rgba(161, 98, 7)
  local goldMid = rgba(234, 179, 8)
  local goldHi = rgba(254, 240, 138)
  local crimDark = rgba(153, 27, 27)
  local crimMid = rgba(239, 68, 68)
  local crimHot = rgba(254, 202, 202)
  local ember = rgba(249, 115, 22)

  -- Crossed diagonal broad-blades behind the helm
  -- Blade 1: bottom-left hilt -> top-right tip
  drawLine(img, 8, 40, 40, 8, steelDark, 4)
  drawLine(img, 8, 39, 39, 8, steelMid, 2)
  drawLine(img, 10, 36, 40, 6, steelEdge, 1)
  -- Hilt & pommel bottom-left
  drawLine(img, 6, 42, 11, 37, goldDark, 2)
  drawLine(img, 9, 33, 15, 39, goldHi, 2)
  fillCircle(img, 6, 42, 2, goldMid)

  -- Blade 2: bottom-right hilt -> top-left tip
  drawLine(img, 40, 40, 8, 8, steelDark, 4)
  drawLine(img, 39, 39, 8, 8, steelMid, 2)
  drawLine(img, 38, 36, 8, 6, steelEdge, 1)
  -- Hilt & pommel bottom-right
  drawLine(img, 42, 42, 37, 37, goldDark, 2)
  drawLine(img, 39, 33, 33, 39, goldHi, 2)
  fillCircle(img, 42, 42, 2, goldMid)

  -- Sweeping gilded Champion horns curving wide outside the sword blades
  -- Left horn
  drawLine(img, 14, 23, 7, 20, goldDark, 3)
  drawLine(img, 7, 20, 4, 14, goldMid, 2)
  drawLine(img, 4, 14, 5, 10, goldHi, 1)
  -- Right horn
  drawLine(img, 34, 23, 41, 20, goldDark, 3)
  drawLine(img, 41, 20, 44, 14, goldMid, 2)
  drawLine(img, 44, 14, 43, 10, goldHi, 1)

  -- Central Champion War-Helm dome & cheekplates (x=14..34, y=13..37)
  fillCircle(img, 24, 22, 9, helmObs)
  fillRect(img, 15, 21, 19, 15, helmObs)
  fillRect(img, 16, 17, 15, 17, helmMid)
  -- Dome highlight left-top
  fillRect(img, 17, 15, 6, 5, helmHi)
  hline(img, 18, 23, 14, steelBright)

  -- Gilded crown ridge & nasal guard T-bar
  vline(img, 24, 12, 33, goldMid)
  vline(img, 23, 13, 32, goldHi)
  hline(img, 16, 32, 23, goldDark)
  hline(img, 16, 32, 22, goldHi)

  -- Recessed dark visor & glowing crimson ambush eyes
  fillRect(img, 17, 24, 6, 3, KEYLINE)
  fillRect(img, 26, 24, 6, 3, KEYLINE)
  hline(img, 18, 22, 25, crimMid)
  hline(img, 27, 31, 25, crimMid)
  put(img, 20, 25, crimHot)
  put(img, 29, 25, crimHot)
  hline(img, 18, 21, 26, crimDark)
  hline(img, 28, 31, 26, crimDark)

  -- Vented iron mouthguard & jaw bevels
  for vx = 18, 30, 3 do
    if vx ~= 24 then
      vline(img, vx, 30, 34, KEYLINE)
      vline(img, vx + 1, 30, 33, steelMid)
    end
  end
  hline(img, 17, 22, 36, goldDark)
  hline(img, 26, 31, 36, goldDark)

  -- Battle ember spark above crown (outlined cleanly by applyOuterKeyline)
  put(img, 24, 7, goldHi)
  put(img, 24, 8, ember)

  applyOuterKeyline(img)
end)

-- ============================================================================
-- 3. BLOOD SHRINE: Obsidian Sacrificial Altar Chalice & Levitating Blood-Ruby
-- ============================================================================
createVignette("road_blood_shrine.png", function(img)
  local obsBase = rgba(19, 10, 26)
  local obsMid = rgba(39, 19, 52)
  local obsHi = rgba(68, 35, 89)
  local goldDark = rgba(161, 98, 7)
  local goldMid = rgba(234, 179, 8)
  local goldHi = rgba(254, 240, 138)
  local bloodDeep = rgba(105, 12, 38)
  local bloodMid = rgba(190, 18, 60)
  local bloodBright = rgba(244, 63, 94)
  local bloodGleam = rgba(255, 228, 230)

  -- Stepped sacrificial altar plinth (y=36..43)
  fillRect(img, 9, 40, 30, 4, obsBase)
  hline(img, 10, 37, 40, obsHi)
  fillRect(img, 13, 36, 22, 4, obsMid)
  hline(img, 14, 33, 36, goldMid)

  -- Fluted pedestal stem with gold collar (y=28..35)
  fillRect(img, 20, 28, 8, 8, obsBase)
  fillRect(img, 21, 28, 5, 8, obsMid)
  vline(img, 21, 29, 35, obsHi)
  hline(img, 19, 28, 31, goldDark)
  hline(img, 20, 27, 30, goldHi)

  -- Wide sculpted obsidian basin / chalice bowl (y=20..28, x=9..38)
  for row = 0, 7 do
    local y = 21 + row
    local inset = math.floor(row * 0.9)
    hline(img, 10 + inset, 37 - inset, y, obsBase)
    hline(img, 11 + inset, 34 - inset, y, obsMid)
    put(img, 11 + inset, y, obsHi)
  end
  -- Gilded bowl lip & horned rim finials
  hline(img, 9, 38, 20, goldMid)
  hline(img, 10, 37, 19, goldHi)
  put(img, 8, 18, goldHi)
  put(img, 39, 18, goldHi)
  put(img, 8, 19, goldDark)
  put(img, 39, 19, goldDark)

  -- Brimming crimson pool & spilling ichor drips over the golden lip
  hline(img, 11, 36, 20, bloodDeep)
  hline(img, 12, 35, 19, bloodMid)
  hline(img, 15, 31, 18, bloodBright)
  hline(img, 19, 26, 18, bloodGleam)
  -- Spilling crimson rivulets down bowl front
  vline(img, 16, 21, 26, bloodMid)
  put(img, 16, 27, bloodBright)
  vline(img, 29, 21, 24, bloodDeep)
  put(img, 29, 25, bloodMid)

  -- Levitating faceted Blood-Ruby diamond above the shrine (center x=24, y=10)
  for dy = -6, 6 do
    local span = 6 - math.abs(dy)
    local rx1 = 24 - span
    local rx2 = 24 + span
    for rx = rx1, rx2 do
      local col = bloodMid
      if rx < 24 and dy <= 0 then
        col = bloodBright
      elseif rx > 24 and dy >= 0 then
        col = bloodDeep
      end
      put(img, rx, 10 + dy, col)
    end
  end
  -- Inner specular ruby facet
  put(img, 22, 8, bloodGleam)
  put(img, 23, 8, bloodGleam)
  put(img, 22, 9, bloodGleam)
  vline(img, 24, 5, 15, bloodBright)

  -- Orbiting sacrificial blood droplets left & right
  fillRect(img, 13, 11, 2, 3, bloodBright)
  put(img, 13, 10, bloodGleam)
  fillRect(img, 33, 12, 2, 3, bloodMid)
  put(img, 33, 11, bloodBright)

  applyOuterKeyline(img)
end)

-- ============================================================================
-- 4. WANDERING TINKER: Gilded Brass Cogwheel, Smith's Anvil & Forge Hammer
-- ============================================================================
createVignette("road_wandering_tinker.png", function(img)
  local woodDark = rgba(42, 25, 16)
  local woodMid = rgba(74, 46, 30)
  local woodHi = rgba(107, 68, 45)
  local anvilDark = rgba(23, 29, 43)
  local anvilMid = rgba(51, 65, 85)
  local anvilHi = rgba(100, 116, 139)
  local anvilSpec = rgba(203, 213, 225)
  local brassDark = rgba(146, 84, 12)
  local brassMid = rgba(217, 155, 22)
  local brassHi = rgba(254, 240, 138)
  local cyanDeep = rgba(3, 105, 161)
  local cyanMid = rgba(56, 189, 248)
  local cyanHot = rgba(224, 242, 254)

  -- Background gilded brass Tinker's Cogwheel (center x=20, y=16, r=9)
  local cogCx, cogCy = 19, 16
  local teeth = {
    { 0, -11 }, { 8, -8 }, { 11, 0 }, { 8, 8 },
    { 0, 11 }, { -8, 8 }, { -11, 0 }, { -8, -8 },
  }
  for _, t in ipairs(teeth) do
    fillRect(img, cogCx + t[1] - 1, cogCy + t[2] - 1, 3, 3, brassDark)
    put(img, cogCx + t[1], cogCy + t[2], brassHi)
  end
  fillCircle(img, cogCx, cogCy, 9, brassDark)
  fillCircle(img, cogCx, cogCy, 7, brassMid)
  -- Glowing arcane-cyan core inside the cog
  fillCircle(img, cogCx, cogCy, 4, cyanDeep)
  fillCircle(img, cogCx, cogCy, 2, cyanMid)
  put(img, cogCx - 1, cogCy - 1, cyanHot)

  -- Iron-bound oak anvil stump base (x=13..33, y=35..43)
  fillRect(img, 14, 35, 19, 8, woodDark)
  fillRect(img, 15, 35, 14, 8, woodMid)
  vline(img, 16, 35, 42, woodHi)
  vline(img, 22, 36, 42, woodDark)
  -- Gilded iron hoop binding the stump
  hline(img, 13, 33, 38, brassDark)
  hline(img, 14, 32, 37, brassHi)

  -- Classic dark-steel Blacksmith's Anvil (y=23..34, horn extending left x=6..15)
  -- Anvil base foot
  fillRect(img, 15, 32, 17, 3, anvilDark)
  hline(img, 16, 30, 32, anvilHi)
  -- Narrow anvil waist
  fillRect(img, 18, 28, 11, 4, anvilDark)
  fillRect(img, 19, 28, 7, 4, anvilMid)
  -- Flat hardened steel anvil face & heel (x=13..37, y=23..27)
  fillRect(img, 13, 23, 24, 5, anvilMid)
  hline(img, 13, 36, 23, anvilSpec)
  hline(img, 13, 36, 24, anvilHi)
  hline(img, 14, 36, 27, anvilDark)
  -- Tapered anvil horn pointing left (x=6..13, y=24..27)
  hline(img, 6, 13, 25, anvilHi)
  hline(img, 8, 13, 24, anvilSpec)
  hline(img, 8, 13, 26, anvilMid)
  hline(img, 10, 13, 27, anvilDark)

  -- Angled Smith's Hammer striking the anvil face from upper-right
  -- Wooden handle
  drawLine(img, 42, 7, 29, 20, woodDark, 3)
  drawLine(img, 41, 7, 29, 19, woodHi, 1)
  -- Forged steel hammerhead (around x=25..33, y=14..21)
  drawLine(img, 25, 15, 32, 22, anvilDark, 4)
  drawLine(img, 25, 14, 31, 20, anvilHi, 2)
  drawLine(img, 24, 14, 27, 17, anvilSpec, 1)
  put(img, 28, 18, brassHi)

  -- Crisp cyan & gold forge-discount spark glints (outlined cleanly by applyOuterKeyline)
  put(img, 36, 18, cyanHot)
  put(img, 37, 18, cyanMid)
  put(img, 39, 15, brassHi)

  applyOuterKeyline(img)
end)
