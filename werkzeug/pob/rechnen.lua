-- Rechnet einen Build mit der Lua-Engine von Path of Building durch, ohne
-- dass die Oberflaeche laeuft, und gibt die Kennzahlen als JSON aus.
--
-- Aufruf (Arbeitsverzeichnis MUSS die PoB-Installation sein, weil der
-- HeadlessWrapper darin Launch.lua per dofile laedt):
--
--   luajit <pfad>/rechnen.lua --xml <builddatei.xml>
--   luajit <pfad>/rechnen.lua --json <charakter.json>
--
-- Der Wrapper stammt unveraendert aus dem PoB-Community-Repo
-- (src/HeadlessWrapper.lua) und wird deshalb nicht angefasst; alles, was
-- drumherum noetig ist, steht hier.

-- PoB legt seine Hilfsmodule (xml, dkjson, base64) in lua/ ab. Ohne diesen
-- Pfad bricht Launch.lua sofort mit "module 'xml' not found" ab.
package.path = "./lua/?.lua;./lua/?/init.lua;" .. package.path

local eigenerOrdner = arg[0]:match("^(.*)[/\\][^/\\]*$") or "."

local function argument(name)
  for i = 1, #arg do
    if arg[i] == "--" .. name then return arg[i + 1] end
  end
end

-- Vor dem Start auslesen: Launch.lua wertet die Kommandozeile selbst aus und
-- laesst danach nichts mehr in arg stehen.
local xmlPfad = argument("xml")
local itemsPfad = argument("items")
local baumPfad = argument("baum")

-- Mit --ausfuehrlich kommen Gegenstaende, Gems, Baum, Konfiguration und alle
-- Zahlen der Ausgabetabelle dazu. Das ist die Form fuer die Schnittstelle in
-- werkzeuge/pob-schnittstelle.mjs; die bisherigen Aufrufer bleiben schlank.
local aenderungenPfad = argument("aenderungen")
local ausfuehrlich = false
for i = 1, #arg do
  if arg[i] == "--ausfuehrlich" then ausfuehrlich = true end
end

local function lesen(pfad)
  local datei = assert(io.open(pfad, "rb"), "Datei nicht lesbar: " .. tostring(pfad))
  local inhalt = datei:read("*a")
  datei:close()
  return inhalt
end

-- Der Wrapper schreibt beim Hochfahren Fortschritt auf stdout. Das muss weg,
-- sonst steht es mitten im JSON. Also stdout waehrend des Starts einsammeln.
local gesammelt = {}
local echtesPrint = print
print = function(...)
  local teile = {}
  for i = 1, select("#", ...) do teile[#teile + 1] = tostring((select(i, ...))) end
  gesammelt[#gesammelt + 1] = table.concat(teile, "\t")
end

-- Der Wrapper stubbt GetRuntimePath/GetUserPath/GetScriptPath auf "". PoB baut
-- daraus Pfade wie "/Data/TimelessJewelData/LethalPride.bin" - absolut ab
-- Laufwerkswurzel, wo nichts liegt. Folge: Timeless Jewels laden nicht, und
-- jeder Baum-Spec, der eines benutzt, faellt beim Laden still aus. Bei einem
-- Juggernaut mit Lethal Pride kamen so nur 5 von 12 Specs an.
--
-- Statt die Repo-Datei zu aendern (sie soll aktualisierbar bleiben), werden die
-- drei Rueckgaben hier im Quelltext ersetzt, bevor er ausgefuehrt wird.
local wrapperQuelle = lesen(eigenerOrdner .. "/HeadlessWrapper.lua")
local pobOrdner = (argument("pob") or "."):gsub("\\", "/"):gsub("/$", "")
local nodePfad = argument("node") or "node"
local tempOrdner = (argument("temp") or os.getenv("TEMP") or "."):gsub("\\", "/"):gsub("/$", "")

local ersetzungen = 0
for _, name in ipairs({ "GetRuntimePath", "GetUserPath", "GetScriptPath" }) do
  local neu, anzahl = wrapperQuelle:gsub(
    "function " .. name .. "%(%)%s*\n%s*return \"\"",
    'function ' .. name .. '()\n\treturn "' .. pobOrdner .. '"'
  )
  wrapperQuelle = neu
  ersetzungen = ersetzungen + anzahl
end

if ersetzungen < 3 then
  io.stderr:write(("Warnung: nur %d von 3 Pfadfunktionen gepatcht - "):format(ersetzungen)
    .. "der HeadlessWrapper hat sich vermutlich geaendert.\n")
end

-- Die Datei beginnt mit "#@", was Lua nicht als Kommentar kennt.
wrapperQuelle = wrapperQuelle:gsub("^#[^\n]*\n", "\n")

-- Echte Inflate/Deflate/NewFileSearch einhaengen, bevor PoB hochfaehrt - beim
-- Start werden die Timeless-Jewel-Tabellen geladen, danach waere es zu spaet.
local ergaenzungen = lesen(eigenerOrdner .. "/ergaenzungen.lua")
  :gsub("@@POB_ORDNER@@", (pobOrdner:gsub("%%", "%%%%")))
  :gsub("@@NODE@@", (nodePfad:gsub("\\", "/"):gsub("%%", "%%%%")))
  :gsub("@@TEMP@@", (tempOrdner:gsub("\\", "/"):gsub("%%", "%%%%")))

local eingehaengt
wrapperQuelle, eingehaengt = wrapperQuelle:gsub(
  'dofile%("Launch%.lua"%)',
  function() return ergaenzungen .. '\ndofile("Launch.lua")' end,
  1
)
if eingehaengt ~= 1 then
  io.stderr:write("Warnung: Ergaenzungen nicht eingehaengt - Timeless Jewels werden fehlen.\n")
end

assert(load(wrapperQuelle, "@HeadlessWrapper(gepatcht)"))()

print = echtesPrint

-- Scheitert PoBs Start, definiert der Wrapper seine Ladefunktionen nicht, und
-- die Ursache steht nur in den eingesammelten Startmeldungen.
if type(loadBuildFromXML) ~= "function" then
  io.stderr:write("PoB ist nicht hochgefahren. Startmeldungen:\n"
    .. table.concat(gesammelt, "\n") .. "\n")
  os.exit(2)
end

if xmlPfad then
  loadBuildFromXML(lesen(xmlPfad), "headless")
elseif itemsPfad and baumPfad then
  -- Nicht loadBuildFromJSON aus dem Wrapper: der schiebt ein einziges JSON in
  -- beide Import-Schritte. Die Antworten von get-items und get-passive-skills
  -- haben aber beide ein Feld "items" - im Baum stehen dort die Jewels. Werden
  -- sie zusammengeworfen, ueberschreiben 9 Jewels die 14 Ausruestungsteile.
  -- Beide Import-Funktionen erwarten den rohen JSON-Text und dekodieren selbst
  -- (ImportTab:ProcessJSON). Der Wrapper reicht stattdessen ein dekodiertes
  -- Table durch - damit bricht es in Common.lua:343 ab.
  newBuild()

  -- Die beiden Import-Funktionen erwarten je nach PoB-Fassung Verschiedenes:
  -- 2.62 den rohen JSON-Text (es dekodiert selbst), 2.67 das bereits
  -- dekodierte Table. Beides versuchen, statt eine Version vorauszusetzen.
  local dkjson = require("dkjson")

  local function einlesen(pfad, funktion, zusatz)
    local text = lesen(pfad)
    local alsTabelle = dkjson.decode(text)

    -- Dritter Versuch ohne skill_overrides: darin stehen unter anderem
    -- Runegrafts aus Kingsmarch. Kennt PoB einen solchen Ersatzknoten nicht,
    -- bricht PassiveSpec.lua:1616 mit "attempt to index local 'newNode'" ab -
    -- und der ganze Charakter faellt aus. Ohne die Overrides fehlt ein Zusatz,
    -- der Rest des Builds stimmt.
    local ohneOverrides
    if type(alsTabelle) == "table" then
      ohneOverrides = {}
      for k, v in pairs(alsTabelle) do ohneOverrides[k] = v end
      ohneOverrides.skill_overrides = nil
      if type(ohneOverrides.passives) == "table" then
        local p = {}
        for k, v in pairs(ohneOverrides.passives) do p[k] = v end
        p.skill_overrides = nil
        ohneOverrides.passives = p
      end
    end

    -- Nicht ipairs mit {alsTabelle, text}: ist alsTabelle nil, endet die
    -- Aufzaehlung sofort und es wird gar nichts versucht.
    local fehler = {}
    for _, form in ipairs({
      { "Tabelle", alsTabelle },
      { "ohne Overrides", ohneOverrides },
      { "Text", text },
    }) do
      if form[2] ~= nil then
        local ok, ergebnis = pcall(funktion, build.importTab, form[2], zusatz)
        if ok then return ergebnis end
        fehler[#fehler + 1] = form[1] .. ": " .. tostring(ergebnis)
      end
    end
    error("Import fehlgeschlagen. " .. table.concat(fehler, " | "))
  end

  -- Beide Schritte bekommen dasselbe charData - so macht PoB es selbst
  -- (ImportTab.lua:843 und :877). Werkzeuge/charakter-normalisieren.mjs baut
  -- es aus den zwei API-Antworten zusammen.
  einlesen(itemsPfad, build.importTab.ImportItemsAndSkills)
  local baumDaten = einlesen(baumPfad, build.importTab.ImportPassiveTreeAndJewels)

  -- Was der Import an Passiv-Overrides nicht verkraftet (Tattoos,
  -- Runegrafts aus Kingsmarch), kommt hier als Klartext an und wird in PoBs
  -- Custom Modifiers eingetragen - dieselbe Stelle, an der man so etwas von
  -- Hand einträgt. Sonst fehlte die Wirkung stillschweigend.
  local mitgegeben = dkjson.decode(lesen(baumPfad)) or {}
  local eigene = mitgegeben.eigeneMods or {}
  if #eigene > 0 and build.configTab then
    local zeilen = {}
    for _, eintrag in ipairs(eigene) do
      zeilen[#zeilen + 1] = eintrag.text
    end

    local satz = build.configTab.configSets[build.configTab.activeConfigSetId]
    if satz and satz.customModsList then
      table.insert(satz.customModsList, {
        title = "Aus dem Spielstand übernommen",
        enabled = true,
        text = table.concat(zeilen, "\n"),
      })
      build.configTab:BuildModList()
      uebernommeneMods = #zeilen
    end
  end
else
  io.stderr:write("Weder --xml noch --items/--baum angegeben.\n")
  os.exit(1)
end

-- Ein frisch importierter Charakter wird ohne Konfiguration gerechnet: keine
-- Aufladungen, keine Flasks, kein Gegner. Der Schaden faellt dadurch zu
-- niedrig aus, und zwar ungleichmaessig. Builds, die von Aufladungen leben,
-- trifft es haerter als andere. Fuer einen Vergleich taugt das nicht.
--
-- Mit --konfig kampf wird ein einheitlicher Zustand gesetzt: an ist, was ein
-- Spieler im Kampf auch anhat, der Gegner steht auf Bosswerten. Das sind
-- dieselben Schalter, die PoB im Konfigurationsreiter anbietet.
-- Guides legen ihren Fortschritt als mehrere Baum-Specs an ("Early game",
-- "Midgame", "Endgame"). Mit --spec laesst sich eine davon waehlen und
-- einzeln durchrechnen; so wird sichtbar, wie der Build ueber die Stufen
-- waechst.
-- tonumber(nil) ist in Lua ein Fehler, nicht nil.
local specRoh = argument("spec")
local specNummer = specRoh and tonumber(specRoh) or nil
if specNummer and build.treeTab and build.treeTab.specList[specNummer] then
  build.treeTab:SetActiveSpec(specNummer)
  build.buildFlag = true
end

if argument("konfig") == "kampf" and build.configTab then
  local setzen = {
    usePowerCharges = true,
    useFrenzyCharges = true,
    useEnduranceCharges = true,
    buffOnslaught = true,
    buffFortification = true,
    conditionUsingFlask = true,
    conditionStationary = true,
    enemyIsBoss = "Boss",
  }

  local gesetzt = 0
  for name, wert in pairs(setzen) do
    build.configTab.input[name] = wert
    gesetzt = gesetzt + 1
  end

  build.configTab:BuildModList()
  build.buildFlag = true
  konfigGesetzt = gesetzt
end

-- Nach dem Laden steht buildFlag auf true, aber gerechnet wird erst im Frame
-- des Build-Modus. runCallback("OnFrame") allein reicht nicht - mainOutput
-- bleibt dann nil.
build:OnFrame({})

-- Nach einem Charakterimport ist keine Hauptfaehigkeit gewaehlt; PoB meldet
-- dann DPS 0. Aus dem Spielstand geht nicht hervor, welche Gruppe gemeint ist.
--
-- Nach DPS zu gehen fuehrt in die Irre: ohne Konfiguration (Flasks, Charges,
-- Gegner) liefert der eigentliche Angriffsskill oft 0, und dann gewinnt ein
-- Guard-Skill mit vier Schadenspunkten. Gemessen an vier Deadeyes wurde so
-- dreimal Molten Shell statt Kinetic Blast gewaehlt.
--
-- Die Zahl der Unterstuetzungsgems trennt sauber: der Hauptskill sitzt im
-- 5- oder 6-Link, Auren und Guards haengen an null bis zwei Supports. Nur bei
-- Gleichstand entscheidet der Schaden.
if not xmlPfad then
  local gesucht = argument("hauptskill")
  local beste, besterWert = build.mainSocketGroup, -1

  for i, gruppe in ipairs(build.skillsTab.socketGroupList or {}) do
    -- Traegt diese Gruppe die gesuchte Faehigkeit?
    local passt = false
    if gesucht then
      for _, anzeige in ipairs(gruppe.displaySkillList or {}) do
        local name = anzeige.activeEffect and anzeige.activeEffect.grantedEffect
          and anzeige.activeEffect.grantedEffect.name
        -- Transfigurierte Gems heissen in PoB anders als im Spielstand:
        -- aus "Kinetic Blast" wird "Kinetic Blast of Clustering". Deshalb
        -- zaehlt auch, wenn der eine Name mit dem anderen beginnt.
        if name and (name == gesucht
          or name:sub(1, #gesucht) == gesucht
          or gesucht:sub(1, #name) == name) then
          passt = true
          break
        end
      end
    end

    if passt then
      beste, besterWert = i, math.huge
      break
    end

    -- Ohne Vorgabe bleibt der Schaden das einzige Kriterium. Das trifft nicht
    -- immer: ohne Konfiguration liefert der eigentliche Angriffsskill oft 0,
    -- und dann gewinnt ein Guard-Skill mit vier Schadenspunkten. Deshalb gibt
    -- werkzeuge/charaktere-sammeln.mjs den Namen mit --hauptskill vor, den es
    -- aus der Zahl der Unterstuetzungsgems in den Rohdaten bestimmt.
    if not gesucht then
      build.mainSocketGroup = i
      build.buildFlag = true
      build:OnFrame({})
      local o = build.calcsTab.mainOutput or {}
      local wert = math.max(o.FullDPS or 0, o.TotalDPS or 0, o.CombinedDPS or 0)
      if wert > besterWert then beste, besterWert = i, wert end
    end
  end

  build.mainSocketGroup = beste
  build.buildFlag = true
  build:OnFrame({})
end

-- Ohne targetVersion kehrt build:OnFrame sofort zurueck, und jede spaetere
-- Aenderung bleibt ungerechnet, ohne Meldung. Gemessen am 12.12.2026 an einem
-- PoE-2-Build ohne das Feld: Stufe 1 auf 50, Leben blieb bei 65. PoB selbst
-- setzt beim Umwandeln die aktuelle Fassung, dasselbe hier, mit Vermerk.
local hinweise = {}
if build and not build.targetVersion and liveTargetVersion then
  build.targetVersion = liveTargetVersion
  hinweise[#hinweise + 1] = "Build ohne targetVersion, gerechnet als " .. liveTargetVersion
  build.buildFlag = true
  build:OnFrame({})
end

-- Mit --aenderungen: erst den Stand vor der Aenderung festhalten, dann
-- aendern und neu rechnen. Ein Lauf statt zwei, und beide Zahlen stammen
-- sicher aus demselben geladenen Build.
local vorher, aenderungsbericht
if aenderungenPfad then
  vorher = {}
  for name, wert in pairs(build.calcsTab.mainOutput or {}) do
    if type(wert) == "number" and wert == wert and wert ~= math.huge and wert ~= -math.huge then
      vorher[name] = wert
    end
  end
  local liste = require("dkjson").decode(lesen(aenderungenPfad))
  aenderungsbericht = dofile(eigenerOrdner .. "/aendern.lua")(liste)
end

local ausgabe = build.calcsTab and build.calcsTab.mainOutput or {}

-- Nur benannte Kennzahlen ausgeben. Die vollstaendige Ausgabetabelle enthaelt
-- verschachtelte Objekte und Funktionen, die sich nicht serialisieren lassen.
local gewuenscht = {
  "TotalDPS", "TotalDot", "CombinedDPS", "FullDPS", "AverageDamage", "Speed",
  "CritChance", "CritMultiplier", "AccuracyHitChance",
  "Life", "LifeUnreserved", "EnergyShield", "Mana", "Ward",
  "TotalEHP", "PhysicalMaximumHitTaken", "FireMaximumHitTaken",
  "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
  "FireResist", "ColdResist", "LightningResist", "ChaosResist",
  "Armour", "Evasion", "BlockChance", "SpellBlockChance", "SpellSuppressionChance",
  "MovementSpeedMod", "Str", "Dex", "Int",
}

local zahlen = {}
for _, name in ipairs(gewuenscht) do
  local wert = ausgabe[name]
  if type(wert) == "number" then zahlen[name] = wert end
end

local dkjson = require("dkjson")

local hauptskill
local gruppe = build.skillsTab and build.skillsTab.socketGroupList
  and build.skillsTab.socketGroupList[build.mainSocketGroup]
if gruppe and gruppe.displaySkillList and gruppe.displaySkillList[1] then
  hauptskill = gruppe.displaySkillList[1].activeEffect.grantedEffect.name
end

-- Alle Fertigkeitsgruppen mit ausgeben: nur so laesst sich nachvollziehen,
-- warum eine bestimmte als Hauptfaehigkeit gewaehlt wurde.
local alleGruppen = {}
for i, gruppe in ipairs(build.skillsTab.socketGroupList or {}) do
  local namen = {}
  for _, anzeige in ipairs(gruppe.displaySkillList or {}) do
    local n = anzeige.activeEffect and anzeige.activeEffect.grantedEffect
      and anzeige.activeEffect.grantedEffect.name
    if n then namen[#namen + 1] = n end
  end
  alleGruppen[#alleGruppen + 1] = {
    nummer = i,
    slot = gruppe.slot,
    aktiv = namen,
    gewaehlt = (i == build.mainSocketGroup) or nil,
  }
end

-- Auf Wunsch den fertigen Build als PoB-Datei schreiben. SaveDB liefert
-- genau die XML, die PoB selbst ablegt - damit lässt sich die Datei ohne
-- Umweg in "Documents\Path of Building\Builds" legen und dort öffnen.
local gespeichert
local zielDatei = argument("speichern")
if zielDatei then
  local xmlText = build:SaveDB("headless")
  if xmlText then
    local datei, fehler = io.open(zielDatei, "wb")
    if datei then
      datei:write(xmlText)
      datei:close()
      gespeichert = zielDatei
    else
      io.stderr:write("Konnte nicht schreiben: " .. tostring(fehler) .. "\n")
    end
  end
end

-- Die ausfuehrliche Sicht. Jeder Teil steht in pcall, damit eine Eigenheit
-- der jeweiligen PoB-Fassung (PoE 1 und PoE 2 unterscheiden sich in den
-- Feldern) nur diesen Teil leer laesst und nicht das ganze Ergebnis kostet.
-- Was fehlt, steht in details.luecken.
local details
if ausfuehrlich then
  details = { luecken = {} }
  local function teil(name, funktion)
    local ok, wert = pcall(funktion)
    if ok then details[name] = wert
    else details.luecken[#details.luecken + 1] = name .. ": " .. tostring(wert) end
  end

  teil("alleWerte", function()
    local liste = {}
    for name, wert in pairs(ausgabe) do
      if type(wert) == "number" and wert == wert and wert ~= math.huge and wert ~= -math.huge then
        liste[name] = wert
      end
    end
    return liste
  end)

  teil("gegenstaende", function()
    local liste = {}
    for slotName, slot in pairs(build.itemsTab.slots or {}) do
      local item = slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
      if item then
        liste[#liste + 1] = {
          slot = slotName,
          name = item.title or item.name,
          basis = item.baseName,
          seltenheit = item.rarity,
          text = item.raw,
        }
      end
    end
    table.sort(liste, function(a, b) return a.slot < b.slot end)
    return liste
  end)

  teil("gems", function()
    local liste = {}
    for i, g in ipairs(build.skillsTab.socketGroupList or {}) do
      local gems = {}
      for _, gem in ipairs(g.gemList or {}) do
        gems[#gems + 1] = {
          name = (gem.gemData and gem.gemData.name) or gem.nameSpec,
          stufe = gem.level,
          qualitaet = gem.quality,
          aktiv = gem.enabled ~= false,
          unterstuetzung = (gem.gemData and gem.gemData.grantedEffect
            and gem.gemData.grantedEffect.support) and true or false,
        }
      end
      liste[#liste + 1] = {
        nummer = i,
        slot = g.slot,
        beschriftung = g.label,
        aktiv = g.enabled ~= false,
        hauptgruppe = (i == build.mainSocketGroup) or nil,
        gems = gems,
      }
    end
    return liste
  end)

  teil("baum", function()
    local keystones, notables, aufstieg = {}, {}, {}
    local punkte = 0
    for id, node in pairs(build.spec.allocNodes or {}) do
      local name = node.dn or node.name
      if node.ascendancyName then
        if node.type ~= "AscendClassStart" then aufstieg[#aufstieg + 1] = name end
      elseif node.type == "Keystone" then keystones[#keystones + 1] = name
      elseif node.type == "Notable" then notables[#notables + 1] = name
      end
      if not node.isJewelSocket and (tonumber(id) or 0) < 65536
        and node.type ~= "ClassStart" and node.type ~= "AscendClassStart"
        and not node.ascendancyName then
        punkte = punkte + 1
      end
    end
    table.sort(keystones) table.sort(notables) table.sort(aufstieg)
    local link
    pcall(function()
      link = build.spec:EncodeURL("https://www.pathofexile.com/passive-skill-tree/")
    end)
    return {
      fassung = build.spec.treeVersion,
      punkte = punkte,
      keystones = keystones,
      notables = notables,
      aufstieg = aufstieg,
      link = link,
    }
  end)

  teil("konfiguration", function()
    local liste = {}
    for name, wert in pairs(build.configTab.input or {}) do
      if type(wert) ~= "table" and type(wert) ~= "function" then liste[name] = wert end
    end
    return liste
  end)
end

print(dkjson.encode({
  details = details,
  vorher = vorher,
  aenderungen = aenderungsbericht,
  hinweise = #hinweise > 0 and hinweise or nil,
  gespeichert = gespeichert,
  gruppen = alleGruppen,
  eigeneMods = uebernommeneMods,
  konfig = konfigGesetzt,
  spec = specNummer,
  -- Alle Fortschrittsstufen des Guides, damit der Aufrufer weiss, was es gibt.
  stufen = (function()
    local liste = {}
    for i, s in ipairs(build.treeTab and build.treeTab.specList or {}) do
      local belegt, imBaum = 0, 0
      for id, node in pairs(s.allocNodes or {}) do
        belegt = belegt + 1
        -- Knoten in Cluster-Jewels kosten keine Passivpunkte; sie kommen aus
        -- dem Jewel selbst. Ohne diese Trennung ergibt die Rueckrechnung auf
        -- die Charakterstufe Werte ueber 100.
        if not node.isJewelSocket and (tonumber(id) or 0) < 65536
          and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
          imBaum = imBaum + 1
        end
      end
      liste[#liste + 1] = {
        nummer = i,
        titel = s.title,
        knoten = belegt,
        baumknoten = imBaum,
        aktiv = (i == build.treeTab.activeSpec) or nil,
      }
    end
    return liste
  end)(),
  klasse = build.spec and build.spec.curClassName,
  ascendancy = build.spec and build.spec.curAscendClassName,
  stufe = build.characterLevel,
  hauptskill = hauptskill,
  werte = zahlen,
  startmeldungen = gesammelt,
}, { indent = true }))
