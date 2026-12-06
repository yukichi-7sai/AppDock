using System.Runtime.InteropServices;

namespace AppDock.InputHost;

// Bounds are in the owner's physical client pixels. Window moves do not leave a stale screen rectangle.
internal sealed record GesturePracticeRegion(string Token, string Kind, string Window, int Left, int Top, int Right, int Bottom)
{
    internal bool Contains(nint hit, GesturePoint screenPoint)
    {
        if (hit == 0 || !long.TryParse(Window, out var owner) || hit.ToInt64() != owner) return false;
        return ScreenToClient(hit, ref screenPoint) && screenPoint.X >= Left && screenPoint.X < Right &&
            screenPoint.Y >= Top && screenPoint.Y < Bottom;
    }
    [DllImport("user32.dll")] private static extern bool ScreenToClient(nint window, ref GesturePoint point);
}

internal sealed record GesturePracticeNotice(string Token, string Phase, string Gesture, int Fingers, double Distance, double Threshold, int Count);

internal sealed class GesturePracticeSession(string token, double threshold, Action<GesturePracticeNotice> notify)
{
    internal string Token => token;
    private GesturePracticeNotice? last;
    internal void Update(string phase, string gesture, int fingers, double distance, int count = 0)
    {
        var next = new GesturePracticeNotice(token, phase, gesture, fingers, Math.Round(distance, 2), threshold, count);
        if (next == last) return;
        last = next;
        notify(next);
    }
    internal void Finish(string phase)
    {
        if (last != null && last.Phase is not ("confirmed" or "unconnected" or "cancelled" or "third"))
            Update(phase, last.Gesture, last.Fingers, last.Distance);
    }
}
