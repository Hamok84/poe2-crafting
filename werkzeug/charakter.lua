-- Macht aus der Antwort, die Path of Building beim Import ablegt, einen ganzen Build: Ausrüstung, Skills, Baum, Juwelen.
-- Danach geht alles denselben Weg wie ein eingefügter Path-of-Building-Code.
--
--   lua-wirt.py <pob> charakter.lua --kern <rechnen.lua> --ziel <build.xml> --pob <pob> --node <node> --items <c.json> --baum <c.json>

local function argument(name)
  for i = 1, #arg do if arg[i] == "--" .. name then return arg[i + 1] end end
end
local kern, ziel = argument("kern"), argument("ziel")

arg[0] = kern
local drucken = print
print = function() end
assert(loadfile(kern))()
print = drucken

local xml = assert(build:SaveDB("code"), "Path of Building gibt den Build nicht heraus")
local datei = assert(io.open(ziel, "wb"))
datei:write(xml)
datei:close()
io.stdout:write("BUILD fertig\n")
