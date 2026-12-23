# Meldet kopierte PoE-2-Items an den Server, eine Zeile Base64 je Item, und
# legt das kleine Fenster mit dem naechsten Schritt ueber das Spiel.
# Liest die Zwischenablage nur, wenn Path of Exile 2 im Vordergrund ist und
# sich ihr Zaehler geaendert hat. Alles andere bleibt ungelesen.
# Schickt nichts ans Spiel und liest keinen Spielspeicher.
#   zwischenablage.ps1 <PID des Servers> <Port> <Ordner fuer Profil und Fensterplatz>
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Ablage {
  [StructLayout(LayoutKind.Sequential)] public struct Rechteck { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct Nachricht { public IntPtr h; public uint m; public IntPtr w, l; public uint z; public int x, y; }
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string k, string t);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr nach, int x, int y, int b, int o, uint f);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rechteck r);
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint m, uint t);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll")] static extern bool PeekMessage(out Nachricht n, IntPtr h, uint a, uint b, uint f);
  public static string Titel(IntPtr h) {
    StringBuilder s = new StringBuilder(256);
    GetWindowText(h, s, 256);
    return s.ToString();
  }
  public static IntPtr Finde(string klasse, string titel) { return FindWindow(klasse, titel); }
  // Zeigen, ohne dem Spiel den Fokus zu nehmen: SW_SHOWNOACTIVATE, dann zuoberst mit SWP_NOACTIVATE.
  public static void Zeigen(IntPtr h) { ShowWindow(h, 4); SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x13); }
  [StructLayout(LayoutKind.Sequential)] struct Punkt { public int X, Y; }
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Punkt p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  // Sichtbar heisst nicht obenauf: verdeckt das Spiel die Mitte des Fensters?
  public static bool Verdeckt(IntPtr h, IntPtr spiel) {
    Rechteck r; Punkt p;
    if (!GetWindowRect(h, out r)) return false;
    p.X = (r.L + r.R) / 2; p.Y = (r.T + r.B) / 2;
    return GetAncestor(WindowFromPoint(p), 2) == spiel;
  }
  public static void Verstecken(IntPtr h) { ShowWindow(h, 0); }
  public static void Nachvorn(IntPtr h) { SetForegroundWindow(h); }
  public static void Schliessen(IntPtr h) { PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); }
  // Strg+Alt+X, ohne Wiederholung beim Halten.
  public static bool TasteAn() { return RegisterHotKey(IntPtr.Zero, 1, 0x4003, 0x58); }
  public static void TasteAus() { UnregisterHotKey(IntPtr.Zero, 1); }
  public static bool TasteGedrueckt() { Nachricht n; bool j = false; while (PeekMessage(out n, IntPtr.Zero, 0x312, 0x312, 1)) j = true; return j; }
}
'@

$eltern = [int]$args[0]
$port = [string]$args[1]
$lauf = [string]$args[2]
$SPIEL = 'Path of Exile 2'
$LEISTE = "PoE2-Crafting Leiste $port"
$platzDatei = if ($lauf) { Join-Path $lauf 'leiste-platz.txt' } else { $null }
$null3 = [IntPtr]::Zero

$edge = $null
if ($port) {
  foreach ($w in ${env:ProgramFiles(x86)}, $env:ProgramFiles) {
    $p = Join-Path $w 'Microsoft\Edge\Application\msedge.exe'
    if (-not $edge -and (Test-Path -LiteralPath $p)) { $edge = $p }
  }
}

function Start-Leiste {
  $flaeche = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  # Mitte oben: links liegt im Spiel die Truhe, rechts das Inventar.
  $x = $flaeche.X + [int](($flaeche.Width - 400) / 2); $y = $flaeche.Y + 60; $b = 400; $h = 600
  if ($platzDatei -and (Test-Path -LiteralPath $platzDatei)) {
    $z = @((Get-Content -LiteralPath $platzDatei -TotalCount 1) -split ' ' | ForEach-Object { $_ -as [int] })
    if ($z.Count -eq 4 -and $z[2] -ge 200 -and $z[3] -ge 150) {
      $r = New-Object System.Drawing.Rectangle $z[0], $z[1], $z[2], $z[3]
      if ([System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.WorkingArea.IntersectsWith($r) }) { $x, $y, $b, $h = $z }
    }
  }
  $profil = Join-Path $lauf 'leiste-profil'
  Start-Process -FilePath $edge -ArgumentList "--app=http://127.0.0.1:$port/?leiste=$port --user-data-dir=`"$profil`" --window-position=$x,$y --window-size=$b,$h --no-first-run --no-default-browser-check --disable-extensions --disable-sync --disable-background-mode --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion,msEdgeSidebarV2,msUndersideButton"
}

$an = $false          # soll die Leiste zu sehen sein
$gestartet = $null    # Startzeit, bis das Fenster gefunden ist
$da = $false
$taste = $false
$platz = ''
$spielFenster = $null3
$zuletzt = [Ablage]::GetClipboardSequenceNumber()
$runde = 0
[Console]::Out.WriteLine('bereit')
while ($true) {
  Start-Sleep -Milliseconds 200
  $runde++
  $vorn = [Ablage]::GetForegroundWindow()
  $imSpiel = [Ablage]::Titel($vorn) -ceq $SPIEL
  if ($imSpiel) { $spielFenster = $vorn }

  if ($edge) {
    $l = [Ablage]::Finde('Chrome_WidgetWin_1', $LEISTE)
    $gibt = $l -ne $null3
    if ($gibt -and -not $da) {
      # Gerade aufgegangen. Hat das neue Fenster den Fokus genommen, bekommt ihn das Spiel zurueck.
      if ($vorn -eq $l -and $spielFenster -ne $null3) { [Ablage]::Nachvorn($spielFenster); $vorn = $spielFenster }
      [Ablage]::Zeigen($l)
      $gestartet = $null
    }
    if ($da -and -not $gibt) { $an = $false }   # am X geschlossen
    $da = $gibt
    if ($gestartet -and ((Get-Date) - $gestartet).TotalSeconds -gt 20) { $gestartet = $null }

    if ($imSpiel -ne $taste) {
      if ($imSpiel) { $taste = [Ablage]::TasteAn() } else { [Ablage]::TasteAus(); $taste = $false }
    }
    if ($taste -and [Ablage]::TasteGedrueckt()) {
      $an = -not $an
      if ($an -and -not $gibt -and -not $gestartet) { Start-Leiste; $gestartet = Get-Date }
    }
    if ($gibt) {
      $soll = $an -and ($imSpiel -or $vorn -eq $l)
      $ist = [Ablage]::IsWindowVisible($l)
      if ($soll -and $imSpiel -and $ist -and [Ablage]::Verdeckt($l, $vorn)) { [Ablage]::Zeigen($l) }
      if ($soll -and -not $ist) { [Ablage]::Zeigen($l) } elseif ($ist -and -not $soll) { [Ablage]::Verstecken($l) }
      if ($runde % 10 -eq 0 -and $ist -and -not [Ablage]::IsIconic($l)) {
        $r = New-Object Ablage+Rechteck
        if ([Ablage]::GetWindowRect($l, [ref]$r)) {
          $neu = "$($r.L) $($r.T) $($r.R - $r.L) $($r.B - $r.T)"
          if ($neu -ne $platz) { $platz = $neu; try { [IO.File]::WriteAllText($platzDatei, $neu) } catch { } }
        }
      }
    }
  }

  if ($runde % 25 -eq 0) {
    $verwaist = $eltern -gt 0 -and -not (Get-Process -Id $eltern -ErrorAction SilentlyContinue)
    # Spiel beendet oder Server weg: das kleine Fenster belegt dann keinen Speicher mehr.
    if ($da -and ($verwaist -or [Ablage]::Finde([NullString]::Value, $SPIEL) -eq $null3)) { [Ablage]::Schliessen($l) }
    if ($verwaist) { exit }
  }

  $jetzt = [Ablage]::GetClipboardSequenceNumber()
  if ($jetzt -eq $zuletzt) { continue }
  $zuletzt = $jetzt
  if (-not $imSpiel) { continue }
  $text = $null
  for ($i = 0; $i -lt 4 -and -not $text; $i++) {
    try { $text = [System.Windows.Forms.Clipboard]::GetText() } catch { Start-Sleep -Milliseconds 40 }
  }
  if ($text -and $text.StartsWith('Item Class:')) {
    [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)))
    if ($edge) {
      $an = $true
      if (-not $da -and -not $gestartet) { Start-Leiste; $gestartet = Get-Date }
    }
  }
}
