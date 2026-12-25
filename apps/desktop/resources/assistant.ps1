# Meeting Assistant: small helper that lets the voice assistant use Windows.
# Started by the app only while the assistant is in use. Reads one JSON request per line
# on standard input and answers with one JSON line. It ends when the app closes the pipe.
# Kept as plain ASCII because Windows PowerShell 5.1 reads files without a BOM as ANSI.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Security

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class MaInput {
  [StructLayout(LayoutKind.Sequential)]
  struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)]
  struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)]
  struct INPUT { public uint type; public UNION u; }

  [DllImport("user32.dll", SetLastError = true)]
  static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")]
  static extern uint MapVirtualKey(uint code, uint type);

  static void Send(INPUT i) {
    if (SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))) != 1)
      throw new Exception("blocked");
  }

  static bool Extended(int vk) {
    return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5D ||
      vk == 0xA3 || vk == 0xA5 || (vk >= 0xAD && vk <= 0xB3);
  }

  static void Vk(int vk, bool up) {
    INPUT i = new INPUT(); i.type = 1;
    i.u.ki.wVk = (ushort)vk;
    i.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
    i.u.ki.dwFlags = (up ? 2u : 0u) | (Extended(vk) ? 1u : 0u);
    Send(i);
  }

  public static void Down(int[] vks) { foreach (int v in vks) Vk(v, false); }
  public static void Up(int[] vks) { for (int k = vks.Length - 1; k >= 0; k--) Vk(vks[k], true); }

  public static void Keys(int[] vks, int repeat, int holdMs) {
    for (int r = 0; r < repeat; r++) {
      try { Down(vks); Thread.Sleep(Math.Max(20, holdMs)); }
      finally { Up(vks); }
      Thread.Sleep(20);
    }
  }

  public static void Text(string text) {
    int n = 0;
    foreach (char c in text) {
      if (c == '\r') continue;
      if (c == '\n') { Vk(0x0D, false); Vk(0x0D, true); }
      else if (c == '\t') { Vk(0x09, false); Vk(0x09, true); }
      else {
        INPUT i = new INPUT(); i.type = 1;
        i.u.ki.wScan = c; i.u.ki.dwFlags = 4;
        Send(i);
        i.u.ki.dwFlags = 4 | 2;
        Send(i);
      }
      if (++n % 8 == 0) Thread.Sleep(8);
    }
  }

  static void Mouse(uint flags, int dx, int dy, int data) {
    INPUT i = new INPUT(); i.type = 0;
    i.u.mi.dx = dx; i.u.mi.dy = dy; i.u.mi.mouseData = unchecked((uint)data); i.u.mi.dwFlags = flags;
    Send(i);
  }

  // Positions are fractions of the main screen, so display scaling does not matter.
  public static void Move(double x, double y) {
    Mouse(0x8001, (int)Math.Round(x * 65535), (int)Math.Round(y * 65535), 0);
    Thread.Sleep(30);
  }

  public static void Button(string b, bool up) {
    uint f = b == "right" ? (up ? 0x10u : 0x08u) : b == "middle" ? (up ? 0x40u : 0x20u) : (up ? 0x04u : 0x02u);
    Mouse(f, 0, 0, 0);
  }

  public static void Click(string b, int count) {
    for (int k = 0; k < count; k++) { Button(b, false); Thread.Sleep(25); Button(b, true); Thread.Sleep(40); }
  }

  public static void Drag(double x1, double y1, double x2, double y2) {
    Move(x1, y1); Button("left", false);
    try { for (int k = 1; k <= 12; k++) Move(x1 + (x2 - x1) * k / 12, y1 + (y2 - y1) * k / 12); }
    finally { Button("left", true); }
  }

  public static void Wheel(bool horizontal, int clicks) {
    int step = clicks < 0 ? -1 : 1;
    for (int k = 0; k < Math.Abs(clicks); k++) { Mouse(horizontal ? 0x1000u : 0x0800u, 0, 0, step * 120); Thread.Sleep(15); }
  }
}

public static class MaWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] public static extern bool LockWorkStation();

  // Front to back, as "handle|pid|minimized|title".
  public static string[] List() {
    List<string> found = new List<string>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      StringBuilder t = new StringBuilder(512); GetWindowText(h, t, 512);
      StringBuilder c = new StringBuilder(256); GetClassName(h, c, 256);
      if (t.Length == 0 || c.ToString() == "Progman") return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      found.Add(h.ToInt64() + "|" + pid + "|" + (IsIconic(h) ? 1 : 0) + "|" + t);
      return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }

  public static void Act(long handle, string kind) {
    IntPtr h = new IntPtr(handle);
    if (kind == "close") PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero);
    else if (kind == "minimize") ShowWindow(h, 6);
    else {
      if (kind == "maximize") ShowWindow(h, 3);
      else if (IsIconic(h)) ShowWindow(h, 9);
      // Windows lets a program change the front window only right after input.
      MaInput.Up(new int[] { 0x12 });
      SetForegroundWindow(h);
    }
  }

  public static void ThemeChanged() {
    IntPtr r;
    SendMessageTimeout(new IntPtr(0xffff), 0x001A, IntPtr.Zero, "ImmersiveColorSet", 2, 500, out r);
  }
}

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr n); int UnregisterControlChangeNotify(IntPtr n); int GetChannelCount(out int c);
  int SetMasterVolumeLevel(float l, ref Guid g);
  [PreserveSig] int SetMasterVolumeLevelScalar(float l, ref Guid g);
  int GetMasterVolumeLevel(out float l);
  [PreserveSig] int GetMasterVolumeLevelScalar(out float l);
  int SetChannelVolumeLevel(uint c, float l, ref Guid g); int SetChannelVolumeLevelScalar(uint c, float l, ref Guid g);
  int GetChannelVolumeLevel(uint c, out float l); int GetChannelVolumeLevelScalar(uint c, out float l);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid g);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int flow, int state, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

public static class MaVolume {
  static IAudioEndpointVolume Get() {
    IMMDevice d;
    if (((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out d) != 0 || d == null)
      throw new Exception("no_sound_device");
    Guid id = typeof(IAudioEndpointVolume).GUID; object o;
    Marshal.ThrowExceptionForHR(d.Activate(ref id, 23, IntPtr.Zero, out o));
    return (IAudioEndpointVolume)o;
  }
  public static int Level() { float l; Marshal.ThrowExceptionForHR(Get().GetMasterVolumeLevelScalar(out l)); return (int)Math.Round(l * 100); }
  public static void Set(int level) { Guid g = Guid.Empty; Marshal.ThrowExceptionForHR(Get().SetMasterVolumeLevelScalar(level / 100f, ref g)); }
  public static void Mute(bool m) { Guid g = Guid.Empty; Marshal.ThrowExceptionForHR(Get().SetMute(m, ref g)); }
}
'@

function Clamp($n) { [int][Math]::Max(0, [Math]::Min(100, $n)) }

function Await($operation, [Type]$type) {
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  if (-not $task.Wait(8000)) { throw 'timeout' }
  $task.Result
}

function Set-RadioState([string]$kind, [bool]$on) {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
  [void][Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime]
  [void](Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]))
  $radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
  $match = @($radios | Where-Object { "$($_.Kind)" -eq $kind })
  if (-not $match.Count) { throw 'no_radio' }
  $state = if ($on) { 'On' } else { 'Off' }
  foreach ($r in $match) {
    $answer = Await ($r.SetStateAsync($state)) ([Windows.Devices.Radios.RadioAccessStatus])
    if ("$answer" -ne 'Allowed') { throw 'radio_denied' }
  }
}

$script:voice = $null
function Speak([string]$text) {
  if (-not $script:voice) { $script:voice = New-Object -ComObject SAPI.SpVoice }
  # 1: do not wait. 2: drop anything still being said. 16: plain text, never markup.
  [void]$script:voice.Speak($text, 19)
}

# The main screen, or a part of it, as a base64 JPEG. With "save" it is stored as a PNG instead.
function Get-Screen($r) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $full = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($full)
  try { $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size) }
  finally { $g.Dispose() }
  $small = $null
  try {
    if ($r.save) {
      $dir = [Environment]::GetFolderPath('MyPictures')
      $path = Join-Path $dir ('Screenshot ' + (Get-Date -Format 'yyyy-MM-dd HH-mm-ss') + '.png')
      $full.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
      return $path
    }
    $part = New-Object System.Drawing.Rectangle 0, 0, $b.Width, $b.Height
    $most = 1.0
    if ($r.from) {
      $x = [int][Math]::Floor([Math]::Min($r.from.x, 0.999) * $b.Width)
      $y = [int][Math]::Floor([Math]::Min($r.from.y, 0.999) * $b.Height)
      $w = [int][Math]::Max(1, [Math]::Min($b.Width - $x, [Math]::Ceiling(($r.to.x - $r.from.x) * $b.Width)))
      $h = [int][Math]::Max(1, [Math]::Min($b.Height - $y, [Math]::Ceiling(($r.to.y - $r.from.y) * $b.Height)))
      $part = New-Object System.Drawing.Rectangle $x, $y, $w, $h
      $most = 4.0
    }
    $scale = [Math]::Min($most, [Math]::Min($r.maxWidth / $part.Width, $r.maxHeight / $part.Height))
    $w = [int][Math]::Max(1, [Math]::Round($part.Width * $scale))
    $h = [int][Math]::Max(1, [Math]::Round($part.Height * $scale))
    $small = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($small)
    try {
      $g.InterpolationMode = 'HighQualityBicubic'
      $g.DrawImage($full, (New-Object System.Drawing.Rectangle 0, 0, $w, $h), $part, [System.Drawing.GraphicsUnit]::Pixel)
    }
    finally { $g.Dispose() }
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
    $quality = New-Object System.Drawing.Imaging.EncoderParameters 1
    $quality.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]82)
    $stream = New-Object System.IO.MemoryStream
    $small.Save($stream, $codec, $quality)
    @{ data = [Convert]::ToBase64String($stream.ToArray()); width = $w; height = $h }
  }
  finally {
    $full.Dispose()
    if ($small) { $small.Dispose() }
  }
}

function Invoke-Op($r) {
  switch ($r.op) {
    'ping' { 'pong' }
    'apps' { ,@(Get-StartApps | ForEach-Object { @{ name = $_.Name; id = $_.AppID } }) }
    'launch' { Start-Process explorer.exe -ArgumentList ('"shell:AppsFolder\' + $r.app + '"') }
    'open' {
      if ($r.program) { Start-Process $r.program -ArgumentList ('"' + $r.target + '"') }
      else { Start-Process $r.target }
    }
    'windows' {
      $names = @{}
      Get-Process | ForEach-Object { $names["$($_.Id)"] = $_ }
      ,@([MaWindows]::List() | ForEach-Object {
          $p = $_.Split('|', 4)
          $proc = $names[$p[1]]
          $app = ''
          if ($proc) { try { $app = "$($proc.Description)" } catch { }; if (-not $app) { $app = $proc.ProcessName } }
          @{ handle = $p[0]; pid = [int]$p[1]; minimized = ($p[2] -eq '1'); title = $p[3]; app = $app }
        })
    }
    'windowAct' { [MaWindows]::Act([long]$r.handle, $r.kind) }
    'keys' { [MaInput]::Keys([int[]]$r.vks, [int]$r.repeat, [int]$r.holdMs) }
    'text' { [MaInput]::Text([string]$r.text) }
    'mouse' {
      $mods = [int[]]@($r.modifiers)
      if ($r.at) { [MaInput]::Move($r.at.x, $r.at.y) }
      [MaInput]::Down($mods)
      try {
        switch ($r.kind) {
          'down' { [MaInput]::Button($r.button, $false) }
          'up' { [MaInput]::Button($r.button, $true) }
          'click' { [MaInput]::Click($r.button, [int]$r.count) }
          'drag' { [MaInput]::Drag($r.from.x, $r.from.y, $r.to.x, $r.to.y) }
          'scroll' {
            $n = [int]$r.amount
            if ($r.direction -eq 'down' -or $r.direction -eq 'left') { $n = -$n }
            [MaInput]::Wheel(($r.direction -eq 'left' -or $r.direction -eq 'right'), $n)
          }
        }
      }
      finally { [MaInput]::Up($mods) }
    }
    'volume' {
      if ($null -ne $r.mute) { [MaVolume]::Mute([bool]$r.mute) }
      if ($null -ne $r.level) { [MaVolume]::Set((Clamp $r.level)); [MaVolume]::Mute($false) }
      if ($null -ne $r.delta) { [MaVolume]::Set((Clamp ([MaVolume]::Level() + $r.delta))); [MaVolume]::Mute($false) }
      [MaVolume]::Level()
    }
    'brightness' {
      try {
        $now = @(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness)[0].CurrentBrightness
        $to = if ($null -ne $r.level) { Clamp $r.level } else { Clamp ([int]$now + $r.delta) }
        Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods |
          Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$to } | Out-Null
      }
      catch { throw 'no_brightness' }
      $to
    }
    'dark' {
      $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
      if (-not (Test-Path $key)) { [void](New-Item $key -Force) }
      $light = if ($r.on) { 0 } else { 1 }
      Set-ItemProperty $key AppsUseLightTheme $light -Type DWord
      Set-ItemProperty $key SystemUsesLightTheme $light -Type DWord
      [MaWindows]::ThemeChanged()
    }
    'radio' { Set-RadioState $r.kind ([bool]$r.on) }
    'power' {
      switch ($r.kind) {
        'lock' { [void][MaWindows]::LockWorkStation() }
        'sleep' {
          Add-Type -AssemblyName System.Windows.Forms
          [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)
        }
        'restart' { shutdown.exe /r /t 5 | Out-Null }
        'shutdown' { shutdown.exe /s /t 5 | Out-Null }
      }
    }
    # The next ones are used by the script edition, which has no Electron to do them.
    'screenshot' { Get-Screen $r }
    'cursor' {
      $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $c = [System.Windows.Forms.Cursor]::Position
      @{ x = ($c.X - $b.X) / $b.Width; y = ($c.Y - $b.Y) / $b.Height }
    }
    # Windows' own protection: only this Windows user, on this PC, can read it back.
    'protect' {
      $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]$r.text)
      [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser'))
    }
    'unprotect' {
      $bytes = [Convert]::FromBase64String([string]$r.text)
      [System.Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser'))
    }
    'speak' { Speak ([string]$r.text) }
    'hush' { if ($script:voice) { [void]$script:voice.Speak('', 3) } }
    default { throw 'unknown_op' }
  }
}

$utf8 = New-Object System.Text.UTF8Encoding $false
$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), $utf8
$out = New-Object System.IO.StreamWriter ([Console]::OpenStandardOutput()), $utf8
$out.AutoFlush = $true
$out.WriteLine('{"id":0,"ok":true}')

while ($null -ne ($line = $in.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = -1
  try {
    $request = $line | ConvertFrom-Json
    $id = $request.id
    $result = Invoke-Op $request
    $answer = @{ id = $id; ok = $true; result = $result }
  }
  catch {
    $e = $_.Exception
    while ($e.InnerException) { $e = $e.InnerException }
    $answer = @{ id = $id; ok = $false; error = $e.Message }
  }
  $out.WriteLine((ConvertTo-Json $answer -Compress -Depth 5))
}
