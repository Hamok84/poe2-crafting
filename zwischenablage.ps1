# Meldet kopierte PoE-2-Items an den Server, eine Zeile Base64 je Item.
# Liest die Zwischenablage nur, wenn Path of Exile 2 im Vordergrund ist und
# sich ihr Zaehler geaendert hat. Alles andere bleibt ungelesen.
# Schickt nichts ans Spiel und liest keinen Spielspeicher.
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Ablage {
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string Titel() {
    StringBuilder s = new StringBuilder(256);
    GetWindowText(GetForegroundWindow(), s, 256);
    return s.ToString();
  }
}
'@

$eltern = [int]$args[0]
$zuletzt = [Ablage]::GetClipboardSequenceNumber()
$runde = 0
[Console]::Out.WriteLine('bereit')
while ($true) {
  Start-Sleep -Milliseconds 200
  $runde++
  if ($runde % 25 -eq 0 -and $eltern -gt 0) {
    if (-not (Get-Process -Id $eltern -ErrorAction SilentlyContinue)) { exit }
  }
  $jetzt = [Ablage]::GetClipboardSequenceNumber()
  if ($jetzt -eq $zuletzt) { continue }
  $zuletzt = $jetzt
  if ([Ablage]::Titel() -ne 'Path of Exile 2') { continue }
  $text = $null
  for ($i = 0; $i -lt 4 -and -not $text; $i++) {
    try { $text = [System.Windows.Forms.Clipboard]::GetText() } catch { Start-Sleep -Milliseconds 40 }
  }
  if ($text -and $text.StartsWith('Item Class:')) {
    [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)))
  }
}
