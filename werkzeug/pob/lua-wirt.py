"""Fuehrt ein Lua-Skript mit der lua51.dll einer PoB-Installation aus.

Aufruf:  python lua-wirt.py <pob-ordner> <skript.lua> [argumente ...]

Wozu: PoB fuer PoE 2 bringt eine erweiterte LuaJIT-Laufzeit mit, die
zusammengesetzte Zuweisungen ("a += 1") und sicheres Navigieren ("a?.b")
kennt. Das LuaJIT auf diesem Rechner kennt beides nicht und bricht beim
Laden von Modules/Main.lua ab. Die PoE2-DLL laesst sich auch nicht einfach
neben luajit.exe legen: ihr fehlt das Versionssymbol, das luajit.exe beim
Start sucht (Windows-Fehler C0000139). Die eigentliche Lua-API ist aber
vollstaendig vorhanden, und mehr braucht es nicht.

Arbeitsverzeichnis muss die PoB-Installation sein, wie bei luajit.exe auch.
"""

import ctypes
import os
import sys


def main() -> int:
    if len(sys.argv) < 3:
        sys.stderr.write("Aufruf: lua-wirt.py <pob-ordner> <skript.lua> [argumente ...]\n")
        return 1

    pob_ordner, skript, *argumente = sys.argv[1:]
    # Die DLL zieht weitere Bibliotheken aus demselben Ordner nach
    # (Laufzeit von Visual C++). Ohne diesen Suchpfad scheitert das Laden.
    os.add_dll_directory(os.path.abspath(pob_ordner))
    lua = ctypes.CDLL(os.path.join(pob_ordner, "lua51.dll"))

    lua.luaL_newstate.restype = ctypes.c_void_p
    lua.luaL_openlibs.argtypes = [ctypes.c_void_p]
    lua.luaL_loadfile.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    lua.luaL_loadbuffer.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t, ctypes.c_char_p]
    lua.lua_pcall.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
    lua.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
    lua.lua_tolstring.restype = ctypes.c_char_p
    lua.lua_createtable.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    lua.lua_pushstring.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    lua.lua_rawseti.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    lua.lua_setfield.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_char_p]
    lua.lua_settop.argtypes = [ctypes.c_void_p, ctypes.c_int]

    LUA_GLOBALSINDEX = -10002
    L = lua.luaL_newstate()
    lua.luaL_openlibs(L)

    # Die globale Tabelle arg so fuellen, wie luajit.exe es macht:
    # arg[0] ist das Skript, arg[1..n] die Argumente.
    lua.lua_createtable(L, len(argumente), 1)
    for nummer, text in enumerate([skript, *argumente]):
        lua.lua_pushstring(L, text.encode("utf-8"))
        lua.lua_rawseti(L, -2, nummer)
    lua.lua_setfield(L, LUA_GLOBALSINDEX, b"arg")

    def ausfuehren(laden) -> bool:
        if laden() != 0 or lua.lua_pcall(L, 0, 0, 0) != 0:
            fehler = lua.lua_tolstring(L, -1, None) or b"unbekannter Fehler"
            sys.stderr.write("Lua-Fehler: " + fehler.decode("utf-8", "replace") + "\n")
            lua.lua_settop(L, 0)
            return False
        return True

    ok = ausfuehren(lambda: lua.luaL_loadfile(L, skript.encode("utf-8")))

    # Lua schreibt ueber die C-Laufzeit der DLL. Deren Puffer leeren, sonst
    # fehlt bei Ausgabe in eine Pipe das Ende des JSON.
    nachlauf = b"io.stdout:flush() io.stderr:flush()"
    ausfuehren(lambda: lua.luaL_loadbuffer(L, nachlauf, len(nachlauf), b"=nachlauf"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
