// writes the script that drops the right to make symlinks from its own token, then runs a command with what is left
export const PS = `
$src = @"
using System; using System.Runtime.InteropServices;
public static class T {
  [StructLayout(LayoutKind.Sequential, Pack=1)] public struct TP { public int Count; public long Luid; public int Attr; }
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr h, uint a, out IntPtr t);
  [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool LookupPrivilegeValue(string s, string n, out long l);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool AdjustTokenPrivileges(IntPtr t, bool d, ref TP n, int l, IntPtr p, IntPtr r);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  public static int Drop(string n) { IntPtr t; if (!OpenProcessToken(GetCurrentProcess(), 0x28, out t)) return Marshal.GetLastWin32Error(); TP p = new TP(); p.Count = 1; p.Attr = 4; if (!LookupPrivilegeValue(null, n, out p.Luid)) return Marshal.GetLastWin32Error(); AdjustTokenPrivileges(t, false, ref p, 0, IntPtr.Zero, IntPtr.Zero); return Marshal.GetLastWin32Error(); }
}
"@
Add-Type -TypeDefinition $src
Write-Output ("E2E dropped the symlink right: code " + [T]::Drop("SeCreateSymbolicLinkPrivilege"))
Write-Output ("E2E right still listed: " + [bool]((whoami /priv) -match "SeCreateSymbolicLinkPrivilege"))
& $args[0] $args[1] $args[2]
exit $LASTEXITCODE
`;
