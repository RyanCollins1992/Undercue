# Answers questions about windows, one JSON line per line of input.
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class Win {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr h, out uint a);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetCursorPos(out long p);
  static void All(uint pid, Action<IntPtr, string, string> f) {
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid) { var t = new StringBuilder(200); var c = new StringBuilder(200); GetWindowText(h, t, 200); GetClassName(h, c, 200); f(h, c.ToString(), t.ToString()); } return true; }, IntPtr.Zero);
  }
  static IntPtr Find(uint pid, string cls, string title) { var found = IntPtr.Zero; All(pid, (h, c, t) => { if (c == cls && (title == null || t == title)) found = h; }); return found; }
  // Tells Undercue one of its hotkeys was pressed, as Windows would. No key is pressed on the PC.
  public static bool Hotkey(uint pid, int id) { var h = Find(pid, "global_hotkey_app", null); return h != IntPtr.Zero && PostMessage(h, 0x312, (IntPtr)id, IntPtr.Zero); }
  public static bool Close(uint pid, string title) { var h = Find(pid, "Tauri Window", title); return h != IntPtr.Zero && PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); }
  // Changes when the person at the PC moves the mouse or goes to another window.
  public static string Person() { long p; GetCursorPos(out p); return p + " " + GetForegroundWindow(); }
  // "visible affinity click-through", or "none"
  public static string Look(uint pid, string title) { var h = Find(pid, "Tauri Window", title); if (h == IntPtr.Zero) return "none"; uint a; return GetWindowDisplayAffinity(h, out a) ? IsWindowVisible(h) + " " + a + " " + ((GetWindowLong(h, -20) & 0x20) != 0) : "error"; }
}
"@
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $q = $line | ConvertFrom-Json
  $a = switch ($q.do) {
    'hotkey' { [Win]::Hotkey($q.id, $q.key) }
    'close' { [Win]::Close($q.id, $q.title) }
    'person' { [Win]::Person() }
    'look' { [Win]::Look($q.id, $q.title) }
  }
  [Console]::Out.WriteLine((ConvertTo-Json @{ answer = $a } -Compress))
}
