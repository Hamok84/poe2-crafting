-- Probiert in Path of Building einzelne Mods auf der Ausrüstung aus und sagt, was sie am Schaden ändern.
-- Laden und erste Rechnung übernimmt rechnen.lua aus POE1/pob-headless, danach steht der Build in `build`.
--
--   lua-wirt.py <pob> schaden.lua --kern <rechnen.lua> --auftrag <auftrag.json> --pob <pob> --node <node> --xml <build.xml>
--
-- Auftrag: { gruppe = Nummer oder nil, skill = Name statt Nummer oder nil, versuche = { { nr, platz, weg = {Zeilen}, dazu = {Zeilen}, leer = ja oder nein } } }
-- Ausgabe: eine Zeile, die mit "SCHADEN " beginnt, dahinter JSON.

local function argument(name)
  for i = 1, #arg do if arg[i] == "--" .. name then return arg[i + 1] end end
end
local kern, auftragPfad = argument("kern"), argument("auftrag")

-- rechnen.lua sucht seine Nachbardateien neben arg[0] und druckt am Ende sein eigenes Ergebnis.
arg[0] = kern
local drucken = print
print = function() end
assert(loadfile(kern))()
print = drucken

local json = require("dkjson")
local datei = assert(io.open(auftragPfad, "rb"))
local auftrag = json.decode(datei:read("*a"))
datei:close()

local function neuRechnen()
  build.buildFlag = true
  build:OnFrame({})
end

local function zahl(x) return type(x) == "number" and x == x and math.abs(x) ~= math.huge and x or 0 end
local function werte(o)
  return {
    schaden = zahl(o.CombinedDPS) + (o.Minion and zahl(o.Minion.CombinedDPS) or 0),
    leben = zahl(o.Life), schild = zahl(o.EnergyShield), ehp = zahl(o.TotalEHP),
    feuer = zahl(o.FireResist), kaelte = zahl(o.ColdResist), blitz = zahl(o.LightningResist), chaos = zahl(o.ChaosResist),
  }
end

-- ── Fertigkeiten: jede Gruppe einmal als Hauptgruppe ──
local gespeichert = build.mainSocketGroup
local gruppen = {}
for i, g in ipairs(build.skillsTab.socketGroupList or {}) do
  if g.enabled ~= false and g.displaySkillList and g.displaySkillList[1] then
    build.mainSocketGroup = i
    if pcall(neuRechnen) then
      local w = werte(build.calcsTab.mainOutput or {})
      local s = g.displaySkillList[g.mainActiveSkill or 1] or g.displaySkillList[1]
      if w.schaden > 0 then gruppen[#gruppen + 1] = { nr = i, name = s.activeEffect.grantedEffect.name, schaden = w.schaden } end
    end
  end
end
table.sort(gruppen, function(a, b) return a.schaden > b.schaden end)

local gruppe
for _, g in ipairs(gruppen) do
  if g.nr == auftrag.gruppe or (not auftrag.gruppe and not gruppe and g.name == auftrag.skill) then gruppe = g.nr end
end
gruppe = gruppe or (gruppen[1] and gruppen[1].nr) or gespeichert
build.mainSocketGroup = gruppe
neuRechnen()

-- ── Die Versuche ──
-- Zeilen werden ohne Zahlen verglichen, denn die Seite hat Spannen schon ausgerechnet.
local function vorlage(s)
  return (s:gsub("{[^}]*}", ""):gsub("%([%-%d%.]+%-[%d%.]+%)", "#"):gsub("[%d%.]*%d", "#"):gsub("%s+", " "):gsub("^ ", ""):gsub(" $", ""):lower())
end

local rechnen = build.calcsTab:GetMiscCalculator()
local ergebnisse = {}
for _, v in ipairs(auftrag.versuche or {}) do
  local ok, r = pcall(function()
    local slot = assert(build.itemsTab.slots[v.platz], "Platz fehlt")
    local alt = assert(build.itemsTab.items[slot.selItemId], "Platz ist leer")
    local neu = new("Item"):Item(alt:BuildRaw())
    neu.id = alt.id
    if v.leer then neu.explicitModLines = {} end
    for _, zeile in ipairs(v.weg or {}) do
      local gesucht, da = vorlage(zeile), nil
      for i, m in ipairs(neu.explicitModLines) do if vorlage(m.line) == gesucht then da = i break end end
      assert(da, "Zeile nicht gefunden: " .. zeile)
      table.remove(neu.explicitModLines, da)
    end
    for _, zeile in ipairs(v.dazu or {}) do table.insert(neu.explicitModLines, { line = zeile, modTags = {} }) end
    if #(v.dazu or {}) > 0 and neu.rarity ~= "RARE" then neu.rarity = "RARE" end
    neu:BuildAndParseRaw()
    -- Eine Zeile, die Path of Building nicht versteht, ändert nichts. Das ist etwas anderes als „bringt nichts“.
    local unbekannt = false
    for _, zeile in ipairs(v.dazu or {}) do
      for _, m in ipairs(neu.explicitModLines) do if m.line == zeile and m.extra then unbekannt = true end end
    end
    local w = werte(rechnen({ repSlotName = v.platz, repItem = neu }))
    w.unbekannt = unbekannt or nil
    return w
  end)
  if ok then r.nr = v.nr else r = { nr = v.nr, fehler = tostring(r) } end
  ergebnisse[#ergebnisse + 1] = r
end

io.stdout:write("SCHADEN " .. json.encode({
  gruppen = gruppen, gruppe = gruppe, jetzt = werte(build.calcsTab.mainOutput or {}), ergebnisse = ergebnisse,
}) .. "\n")
