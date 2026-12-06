using System.Buffers;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace AppDock.InputHost;

/// <summary>Facts captured with the key press; unavailable process facts stay unknown.</summary>
internal static class CommandTargetCapture
{
    private const uint ProcessQueryLimitedInformation = 0x1000;
    private const int ErrorInsufficientBuffer = 122;

    internal static CommandTargetContext Capture(nint window)
    {
        if (window == 0) return new("0");
        var name = new StringBuilder(256);
        var length = GetClassName(window, name, name.Capacity);
        GetWindowThreadProcessId(window, out var pid);
        var process = TryGetProcessName(pid);
        return new(window.ToInt64().ToString(), process, length > 0 ? name.ToString() : null, GestureTarget.IsDesktop(window), GestureTarget.IsTaskbar(window));
    }

    internal static string? TryGetProcessName(uint pid)
    {
        if (pid == 0) return null;
        var process = OpenProcess(ProcessQueryLimitedInformation, false, pid);
        if (process == 0) return null;
        try
        {
            var capacity = 512;
            while (capacity <= 32768)
            {
                var buffer = ArrayPool<char>.Shared.Rent(capacity);
                try
                {
                    var length = (uint)buffer.Length;
                    if (QueryFullProcessImageNameW(process, 0, buffer, ref length))
                    {
                        var name = Path.GetFileNameWithoutExtension(buffer.AsSpan(0, (int)length));
                        return name.IsEmpty ? null : name.ToString();
                    }
                    if (Marshal.GetLastWin32Error() != ErrorInsufficientBuffer) return null;
                    capacity = buffer.Length * 2;
                }
                finally { ArrayPool<char>.Shared.Return(buffer); }
            }
            return null;
        }
        finally { CloseHandle(process); }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(nint window, StringBuilder name, int size);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint pid);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern nint OpenProcess(uint desiredAccess, [MarshalAs(UnmanagedType.Bool)] bool inheritHandle, uint processId);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageNameW(nint process, uint flags, [Out] char[] name, ref uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(nint handle);
}
