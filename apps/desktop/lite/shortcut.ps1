# Voice Assistant: tells the app when the shortcut is pressed, whatever program is in front.
# It only registers that one key combination with Windows. It does not see any other typing.
param([string]$Keys, [int]$Parent)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class VaShortcut {
  [StructLayout(LayoutKind.Sequential)]
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [DllImport("user32.dll", SetLastError = true)]
  static extern bool RegisterHotKey(IntPtr hWnd, int id, uint modifiers, uint vk);
  [DllImport("user32.dll")]
  static extern bool PeekMessage(out MSG msg, IntPtr hWnd, uint min, uint max, uint remove);
  public static bool Register(int[] keys) {
    uint mods = 0x4000; uint vk = 0;
    foreach (int k in keys) {
      if (k == 0x11) mods |= 2; else if (k == 0x12) mods |= 1; else if (k == 0x10) mods |= 4;
      else if (k == 0x5B) mods |= 8; else vk = (uint)k;
    }
    return RegisterHotKey(IntPtr.Zero, 1, mods, vk);
  }
  public static bool Pressed() {
    MSG m; bool hit = false;
    while (PeekMessage(out m, IntPtr.Zero, 0, 0, 1)) if (m.message == 0x0312) hit = true;
    return hit;
  }
}
'@
function Tell([string]$word) { [Console]::Out.WriteLine($word); [Console]::Out.Flush() }
if (-not [VaShortcut]::Register([int[]]($Keys -split ','))) { Tell 'taken'; Start-Sleep 1; exit 1 }
Tell 'ready'
$app = Get-Process -Id $Parent
while (-not $app.HasExited) {
  if ([VaShortcut]::Pressed()) { Tell 'pressed' }
  Start-Sleep -Milliseconds 40
}
