namespace AppDock.InputHost;

internal readonly record struct MouseClick(uint Down, uint Up, uint Data, int Key)
{
    // Public names are logical primary/secondary buttons; X1/X2 are mouse buttons,
    // not browser navigation commands.
    internal static MouseClick Parse(string? button, bool swapped = false) => button switch {
        "left" => swapped ? new(8, 16, 0, 2) : new(2, 4, 0, 1),
        "right" => swapped ? new(2, 4, 0, 1) : new(8, 16, 0, 2),
        "middle" => new(32, 64, 0, 4),
        "x1" => new(128, 256, 1, 5),
        "x2" => new(128, 256, 2, 6),
        _ => throw new ArgumentException("Unsupported mouse button.")
    };
}
