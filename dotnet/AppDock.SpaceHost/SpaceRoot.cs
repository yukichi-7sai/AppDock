using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace AppDock.SpaceHost;

// The data root is fixed for this private helper's lifetime. Reparse points are
// checked by resolved handles; a link itself can be managed via its safe parent.
internal sealed class SpaceRoot
{
    internal string Path { get; }
    private readonly string actual;
    internal string Actual => actual;
    internal SpaceRoot(string path)
    {
        Path = System.IO.Path.TrimEndingDirectorySeparator(System.IO.Path.GetFullPath(path));
        actual = Final(Path);
        if (!Directory.Exists(Path)) throw new DirectoryNotFoundException();
    }
    internal static bool Within(string parent, string value) =>
        string.Equals(parent, value, StringComparison.OrdinalIgnoreCase) ||
        value.StartsWith(parent.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
    internal string Resolve(string key, bool follow = true, bool protectRoot = false)
    {
        if (key.Length > 0 && key.Split('/').Any(part => part is "" or "." or ".." || part.IndexOfAny(['\\', ':', '\0']) >= 0))
            throw new ArgumentException("INVALID_PATH");
        if (protectRoot && key.Length == 0) throw new ArgumentException("ROOT_PROTECTED");
        if (!string.Equals(actual, Final(Path), StringComparison.OrdinalIgnoreCase)) throw new IOException("BOUNDARY");
        var value = System.IO.Path.GetFullPath(key.Replace('/', '\\'), Path);
        if (!Within(Path, value)) throw new IOException("BOUNDARY");
        var resolved = Final(follow || key.Length == 0 ? value : System.IO.Path.GetDirectoryName(value)!);
        if (!Within(actual, resolved)) throw new IOException("BOUNDARY");
        return value;
    }
    internal static void Name(string value)
    {
        if (string.IsNullOrWhiteSpace(value) || value is "." or ".." || value.IndexOfAny(System.IO.Path.GetInvalidFileNameChars()) >= 0 || value.EndsWith('.') || value.EndsWith(' ') ||
            System.Text.RegularExpressions.Regex.IsMatch(value, @"^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
            throw new ArgumentException("INVALID_NAME");
    }
    internal static string Final(string path, bool followLastLink = true)
    {
        const uint backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
        var flags = followLastLink ? backupSemantics : backupSemantics | openReparsePoint;
        using var file = CreateFile(Shell.ExtendedPath(path), 0, 7, 0, 3, flags, 0);
        if (file.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
        var value = new StringBuilder(256);
        for (;;)
        {
            var count = GetFinalPathNameByHandle(file, value, (uint)value.Capacity, 0);
            if (count == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (count >= value.Capacity) { value.EnsureCapacity(checked((int)count + 1)); continue; }
            return System.IO.Path.TrimEndingDirectorySeparator(Shell.RegularPath(value.ToString()));
        }
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share, nint security, uint creation, uint flags, nint template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint length, uint flags);
}
