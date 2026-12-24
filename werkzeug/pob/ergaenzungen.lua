-- Ersetzt zwei Stubs des HeadlessWrapper, die fuer die Timeless Jewels
-- gebraucht werden. Wird von rechnen.lua in den Wrapper-Quelltext eingehaengt,
-- unmittelbar vor dessen dofile("Launch.lua") - spaeter waere zu spaet, weil
-- PoB die Jewel-Tabellen beim Hochfahren laedt.
--
-- Ohne diese beiden faellt jeder Baum-Spec still aus, der ein Timeless Jewel
-- benutzt: Inflate() liefert "" zurueck, PoB schreibt daraufhin eine 0 Byte
-- grosse .bin und meldet "Missing LUT". Bei einem Juggernaut mit Lethal Pride
-- fehlten so 7 von 12 Specs und rund 11 Prozent Schaden.

local POB_ORDNER = "@@POB_ORDNER@@"
local NODE = "@@NODE@@"
local TEMP = "@@TEMP@@"

-- Inflate: PoB komprimiert mit rohem zlib-Deflate (siehe Deflate() in
-- DataLegionLookUpTableHelper.lua). LuaJIT bringt kein zlib mit, deshalb geht
-- der Weg ueber Node. Binaerdaten durch eine Pipe zu schieben ist unter Windows
-- unzuverlaessig (Zeilenende-Uebersetzung), also ueber zwei Dateien.
function Inflate(daten)
  if type(daten) ~= "string" or #daten == 0 then return nil end

  local marke = tostring(os.time()) .. "-" .. tostring(math.random(100000, 999999))
  local eingang = TEMP .. "/inflate-" .. marke .. ".in"
  local ausgang = TEMP .. "/inflate-" .. marke .. ".out"

  local datei = io.open(eingang, "wb")
  if not datei then return nil end
  datei:write(daten)
  datei:close()

  local skript = string.format(
    "const z=require('zlib'),f=require('fs');" ..
    "f.writeFileSync(process.argv[2],z.inflateSync(f.readFileSync(process.argv[1])));"
  )

  local befehl = string.format('"%s" -e "%s" "%s" "%s"', NODE, skript, eingang, ausgang)
  os.execute('cmd /c ' .. string.format('"%s"', befehl) .. ' >nul 2>&1')

  local ergebnis
  local heraus = io.open(ausgang, "rb")
  if heraus then
    ergebnis = heraus:read("*a")
    heraus:close()
  end

  os.remove(eingang)
  os.remove(ausgang)

  if not ergebnis or #ergebnis == 0 then return nil end
  return ergebnis
end

function Deflate(daten)
  if type(daten) ~= "string" or #daten == 0 then return nil end

  local marke = tostring(os.time()) .. "-" .. tostring(math.random(100000, 999999))
  local eingang = TEMP .. "/deflate-" .. marke .. ".in"
  local ausgang = TEMP .. "/deflate-" .. marke .. ".out"

  local datei = io.open(eingang, "wb")
  if not datei then return nil end
  datei:write(daten)
  datei:close()

  local skript =
    "const z=require('zlib'),f=require('fs');" ..
    "f.writeFileSync(process.argv[2],z.deflateSync(f.readFileSync(process.argv[1])));"

  local befehl = string.format('"%s" -e "%s" "%s" "%s"', NODE, skript, eingang, ausgang)
  os.execute('cmd /c ' .. string.format('"%s"', befehl) .. ' >nul 2>&1')

  local ergebnis
  local heraus = io.open(ausgang, "rb")
  if heraus then
    ergebnis = heraus:read("*a")
    heraus:close()
  end

  os.remove(eingang)
  os.remove(ausgang)
  return ergebnis
end

-- NewFileSearch: PoB fragt damit ab, ob die entpackte .bin neuer ist als die
-- gepackte .zip, und ueberspringt das Entpacken, wenn ja.
--
-- ACHTUNG, bewusste Vereinfachung: Es wird kein echter Zeitstempel gelesen.
-- Eine vorhandene, nicht leere Datei meldet die feste Zeit 2, eine .zip die
-- Zeit 1 - damit gilt eine vorhandene .bin immer als aktuell. Folge: Wird PoB
-- aktualisiert und bringt neue .zip-Daten mit, merkt dieser Stub das nicht.
-- Dann die .bin-Dateien in Data/TimelessJewelData loeschen, sie werden beim
-- naechsten Lauf neu erzeugt.
local dateiSuche = {}
dateiSuche.__index = dateiSuche

function dateiSuche:GetFileName() return self.treffer[self.i] or "" end
function dateiSuche:GetFileSize() return self.groessen[self.i] or 0 end
function dateiSuche:GetFileModifiedTime() return self.zeit end
function dateiSuche:IsDirectory() return false end
function dateiSuche:NextFile()
  self.i = self.i + 1
  return self.treffer[self.i] ~= nil
end

function NewFileSearch(muster, nurOrdner)
  if nurOrdner then return nil end
  muster = tostring(muster):gsub("\\", "/")

  local ordner, name = muster:match("^(.*)/([^/]*)$")
  if not ordner then return nil end

  -- Aus dem Suchmuster ein Lua-Muster machen; PoB benutzt hier nur "*".
  local alsMuster = "^" .. name:gsub("([%.%-%+%(%)%[%]%^%$%%])", "%%%1"):gsub("%*", ".*") .. "$"

  local treffer, groessen = {}, {}
  local rohr = io.popen('cmd /c dir /b "' .. ordner:gsub("/", "\\") .. '" 2>nul')
  if rohr then
    for zeile in rohr:lines() do
      zeile = zeile:gsub("[\r\n]", "")
      if zeile ~= "" and zeile:match(alsMuster) then
        local d = io.open(ordner .. "/" .. zeile, "rb")
        local groesse = 0
        if d then
          groesse = d:seek("end") or 0
          d:close()
        end
        -- Leere Dateien gelten als nicht vorhanden. Genau so eine 0-Byte-.bin
        -- hinterlaesst der ungepatchte Wrapper, und sie wuerde sonst als
        -- gueltiger Datenbestand durchgehen.
        if groesse > 0 then
          treffer[#treffer + 1] = zeile
          groessen[#treffer] = groesse
        end
      end
    end
    rohr:close()
  end

  if #treffer == 0 then return nil end

  return setmetatable({
    treffer = treffer,
    groessen = groessen,
    i = 1,
    zeit = name:match("%.bin$") and 2 or 1,
  }, dateiSuche)
end
