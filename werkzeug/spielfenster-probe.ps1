# Stellt das Spiel nach: ein randloses Fenster mit dem Titel des Spiels, in dem
# nacheinander Items in die Zwischenablage kommen. So laeuft der echte Weg
# ueber zwischenablage.ps1 samt Leiste, ohne das Spiel zu starten.
#   spielfenster-probe.ps1 <Port> <Ordner fuer Standbilder>
# Nimmt fuer rund 45 Sekunden Vordergrund und Zwischenablage, der Text darin kommt zurueck.
param([string]$Port, [string]$Bilder)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Probe {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string k, string t);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte v, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool an);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  public static bool Holen(IntPtr h) {
    uint a = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero), b = GetCurrentThreadId();
    AttachThreadInput(b, a, true); BringWindowToTop(h); SetForegroundWindow(h); AttachThreadInput(b, a, false);
    return GetForegroundWindow() == h;
  }
  [StructLayout(LayoutKind.Sequential)] struct R { public int L, T, Re, B; }
  [StructLayout(LayoutKind.Sequential)] struct P { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  // Liegt das Fenster an seiner Mitte wirklich zuoberst? IsWindowVisible sagt das nicht.
  public static bool Oben(IntPtr h) { R r; if (h == IntPtr.Zero || !GetWindowRect(h, out r)) return false; P p; p.X = (r.L + r.Re) / 2; p.Y = (r.T + r.B) / 2; return GetAncestor(WindowFromPoint(p), 2) == h; }
  public static bool Dauerhaft(IntPtr h) { return (GetWindowLong(h, -20) & 8) != 0; }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr n, int x, int y, int b, int o, uint f);
  // Nimmt dem Fenster den Platz obenauf, damit die Probe sieht, ob es zurueckkommt.
  public static void Hinten(IntPtr h) { SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x13); SetWindowPos(h, new IntPtr(1), 0, 0, 0, 0, 0x13); }
  public static string Vorn() { StringBuilder s = new StringBuilder(256); GetWindowText(GetForegroundWindow(), s, 256); return s.ToString(); }
}
'@
$vorher = $null; try { $vorher = [System.Windows.Forms.Clipboard]::GetText() } catch { }
$f = New-Object System.Windows.Forms.Form
$f.Text = 'Path of Exile 2'; $f.FormBorderStyle = 'None'; $f.WindowState = 'Maximized'; $f.BackColor = [System.Drawing.Color]::FromArgb(58, 44, 36)
$kopf = "Item Class: Boots`r`nRarity: Rare`r`nStorm Pace`r`nBronze Greaves`r`n--------`r`nItem Level: 81`r`n--------`r`n30% increased Movement Speed`r`n+38% to Fire Resistance`r`n"
$start = Get-Date
$plan = New-Object System.Collections.Queue
foreach ($p in @(1, 'item', $kopf), @(9, 'bild', 'a-erstes-item'), @(10, 'hinten', ''), @(11, 'stand', 'eine Sekunde nach dem Wegschieben'), @(20, 'bild', 'b-wunsch-vom-browser'), @(21, 'item', ($kopf + "+31 to Strength`r`n")), @(25, 'bild', 'c-fehlschlag'), @(26, 'taste', ''), @(28, 'stand', 'nach Strg+Alt+X'), @(29, 'taste', ''), @(31, 'stand', 'nochmal Strg+Alt+X'), @(32, 'item', ($kopf + "+38% to Cold Resistance`r`n")), @(36, 'bild', 'd-treffer'), @(37, 'ende', '')) { $plan.Enqueue($p) }
function Get-Stand([string]$was) {
  $l = [Probe]::FindWindow('Chrome_WidgetWin_1', "PoE2-Crafting Leiste $Port")
  Write-Output ("{0,5:n1}s {1}: vorn='{2}' Leiste da={3} sichtbar={4} zuoberst={5} topmost={6}" -f ((Get-Date) - $start).TotalSeconds, $was, [Probe]::Vorn(), ($l -ne [IntPtr]::Zero), [Probe]::IsWindowVisible($l), [Probe]::Oben($l), [Probe]::Dauerhaft($l))
}
$f.Show(); $f.Activate(); for ($i = 0; $i -lt 10 -and -not [Probe]::Holen($f.Handle); $i++) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 200 }
if ([Probe]::Vorn() -cne $f.Text) { Write-Output "Abbruch: '$([Probe]::Vorn())' gibt den Vordergrund nicht her."; $f.Close(); exit 1 }
$start = Get-Date
$laeuft = $true
while ($laeuft) {
  [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 30
  if (((Get-Date) - $start).TotalSeconds -lt $plan.Peek()[0]) { continue }
  $p = $plan.Dequeue()
  switch ($p[1]) {
    'item' { [System.Windows.Forms.Clipboard]::SetText($p[2]); Get-Stand 'kopiert' }
    'hinten' { $h = [Probe]::FindWindow('Chrome_WidgetWin_1', "PoE2-Crafting Leiste $Port"); [Probe]::Hinten($h); Get-Stand 'weggeschoben' }
    'stand' { Get-Stand $p[2] }
    'taste' {
      foreach ($v in 0x11, 0x12, 0x58) { [Probe]::keybd_event($v, 0, 0, [UIntPtr]::Zero) }
      foreach ($v in 0x58, 0x12, 0x11) { [Probe]::keybd_event($v, 0, 2, [UIntPtr]::Zero) }
    }
    'bild' {
      Get-Stand $p[2]
      $g = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $b = New-Object System.Drawing.Bitmap $g.Width, $g.Height
      $z = [System.Drawing.Graphics]::FromImage($b); $z.CopyFromScreen($g.Location, [System.Drawing.Point]::Empty, $g.Size); $z.Dispose()
      $b.Save((Join-Path $Bilder "leiste-$($p[2]).png")); $b.Dispose()
    }
    'ende' { $laeuft = $false }
  }
}
$f.Close()
if ($vorher) { [System.Windows.Forms.Clipboard]::SetText($vorher) } else { [System.Windows.Forms.Clipboard]::Clear() }
$start2 = Get-Date
while ([Probe]::FindWindow('Chrome_WidgetWin_1', "PoE2-Crafting Leiste $Port") -ne [IntPtr]::Zero -and ((Get-Date) - $start2).TotalSeconds -lt 12) { Start-Sleep -Milliseconds 200 }
Get-Stand 'nach Spielende'
