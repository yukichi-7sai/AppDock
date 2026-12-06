namespace AppDock.InputHost;

internal enum GestureDirection { Up, Down, Left, Right }

/// <summary>Mouse pixels and touchpad millimetres use the same checkpoint and sequence rules.</summary>
internal sealed class MovementStroke
{
    private readonly List<GestureDirection> directions = new(2);
    private double checkpointX, checkpointY;
    private double stageOriginX, stageOriginY;
    private double lastX, lastY;
    internal IReadOnlyList<GestureDirection> Directions => directions;
    internal string Path { get; private set; } = "";
    internal double PracticeDistance
    {
        get {
            var dx = lastX - stageOriginX;
            var dy = lastY - stageOriginY;
            if (directions.Count == 0) return Math.Max(Math.Abs(dx), Math.Abs(dy));
            return Math.Max(0, directions[^1] switch {
                GestureDirection.Up => -dy,
                GestureDirection.Down => dy,
                GestureDirection.Left => -dx,
                _ => dx,
            });
        }
    }

    internal void Reset(double x = 0, double y = 0)
    {
        lastX = stageOriginX = checkpointX = x;
        lastY = stageOriginY = checkpointY = y;
        directions.Clear();
        Path = "";
    }

    // False consumes the rest of this stroke when a third distinct step is recognized.
    internal bool Move(double x, double y, double distance)
    {
        lastX = x; lastY = y;
        GestureDirection next;
        if (y < checkpointY - distance) next = GestureDirection.Up;
        else if (y > checkpointY + distance) next = GestureDirection.Down;
        else if (x < checkpointX - distance) next = GestureDirection.Left;
        else if (x > checkpointX + distance) next = GestureDirection.Right;
        else return true;
        if (directions.Count == 0 || directions[^1] != next) {
            if (directions.Count == 2) return false;
            stageOriginX = checkpointX;
            stageOriginY = checkpointY;
            directions.Add(next);
            Path = string.Join("-", directions.Select(d => d.ToString().ToLowerInvariant()));
        }
        checkpointX = x;
        checkpointY = y;
        return true;
    }
}
