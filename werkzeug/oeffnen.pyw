"""Ziel der Desktop-Verknuepfung "PoE 2 Crafting": oeffnet die Seite als eigenes
Fenster und startet vorher den Server, falls er nicht antwortet.
"""

import ctypes
import subprocess
import time
import urllib.request
from pathlib import Path

ORDNER = Path(__file__).resolve().parent.parent
ADRESSE = "http://127.0.0.1:8830/"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
# CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
OHNE_FENSTER = 0x08000000 | 0x00000200


def antwortet() -> bool:
    try:
        with urllib.request.urlopen(ADRESSE + "stand", timeout=2) as antwort:
            return antwort.status == 200
    except Exception:
        return False


def server_starten() -> bool:
    subprocess.Popen(
        [r"C:\Program Files\nodejs\node.exe", str(ORDNER / "server.mjs")],
        cwd=str(ORDNER),
        creationflags=OHNE_FENSTER,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
    )
    for _ in range(20):
        time.sleep(1)
        if antwortet():
            return True
    return False


if antwortet() or server_starten():
    subprocess.Popen([EDGE, f"--app={ADRESSE}"], close_fds=True)
else:
    ctypes.windll.user32.MessageBoxW(
        0,
        "Die Crafting-Seite startet gerade nicht. Sag Claude Code Bescheid, "
        "dass der Server auf Port 8830 nicht antwortet.",
        "PoE 2 Crafting",
        0x30,
    )
