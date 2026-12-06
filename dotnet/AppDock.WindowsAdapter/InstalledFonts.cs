using System.Runtime.InteropServices;

namespace AppDock.WindowsAdapter;

internal static class InstalledFonts
{
    private const byte DefaultCharset = 1;
    private const byte VariablePitch = 1;
    private const uint RasterFont = 1;

    internal sealed record Family(string Name, bool Monospace);

    internal static Family[] List()
    {
        var dc = CreateCompatibleDC(0);
        if (dc == 0) throw new InvalidOperationException("Could not create a font enumeration context.");
        try {
            var names = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
            var filter = new LogFont { Charset = DefaultCharset, FaceName = "" };
            EnumFontFamiliesExW(dc, ref filter, (face, metric, type, _) => {
                if ((type & RasterFont) != 0) return 1;
                var name = Marshal.PtrToStructure<LogFont>(face).FaceName;
                if (name.Length == 0 || name.StartsWith('@')) return 1;
                // Despite its Win32 name, TMPF_FIXED_PITCH is set on variable-pitch fonts.
                var monospaced = (Marshal.PtrToStructure<TextMetric>(metric).PitchAndFamily & VariablePitch) == 0;
                names[name] = monospaced && names.GetValueOrDefault(name, true);
                return 1;
            }, 0, 0);
            return names.Select(entry => new Family(entry.Key, entry.Value)).ToArray();
        } finally {
            DeleteDC(dc);
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct LogFont
    {
        public int Height, Width, Escapement, Orientation, Weight;
        public byte Italic, Underline, StrikeOut, Charset, OutPrecision, ClipPrecision, Quality, PitchAndFamily;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string FaceName;
    }

    // TEXTMETRICW is also the prefix used by NEWTEXTMETRICEXW for outline fonts.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct TextMetric
    {
        public int Height, Ascent, Descent, InternalLeading, ExternalLeading, AverageWidth, MaximumWidth,
            Weight, Overhang, DigitizedAspectX, DigitizedAspectY;
        public char FirstChar, LastChar, DefaultChar, BreakChar;
        public byte Italic, Underline, StrikeOut, PitchAndFamily, Charset;
    }

    private delegate int FontCallback(nint font, nint metric, uint fontType, nint data);

    [DllImport("gdi32.dll", ExactSpelling = true)]
    private static extern nint CreateCompatibleDC(nint dc);

    [DllImport("gdi32.dll", ExactSpelling = true)]
    private static extern bool DeleteDC(nint dc);

    [DllImport("gdi32.dll", ExactSpelling = true)]
    private static extern int EnumFontFamiliesExW(nint dc, ref LogFont filter, FontCallback callback, nint data, uint flags);
}
