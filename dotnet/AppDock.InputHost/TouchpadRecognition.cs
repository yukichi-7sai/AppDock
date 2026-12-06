namespace AppDock.InputHost;

internal sealed record TouchpadContact(int Id, double X, double Y, bool Tip = true, bool Confidence = true);
internal sealed record RawTouchpadConfiguration(bool Enabled, string[] Gestures, int Revision, long WindowsGeneration,
    double MoveMm = 5, double PreMoveMm = 5, double TapMs = 300, string SwipeTiming = "immediate", bool IndicatorEnabled = false);
internal sealed record TouchpadSwipePreview(string Gesture, string Phase);

/// <summary>One device, one full-release cycle. No timer, input injection, or Windows calls.</summary>
internal sealed class TouchpadRecognition
{
    private readonly double move, preMove, tap;
    private readonly bool executeOnRelease;
    private Dictionary<int, TouchpadContact> previous = new();
    private readonly Dictionary<int, TouchpadContact> anchors = new();
    private readonly MovementStroke stroke = new();
    private bool armed, rejected, releasing, moved, tapMoved;
    private bool clickMode, clickPending;
    private string? practiceSwipeDirection;
    private bool? previousButton;
    private int fingers;
    private double started, x, y;
    internal bool Waiting => fingers != 0 && !rejected;
    internal int Fingers => fingers;
    internal bool Releasing => releasing;
    internal bool ClickMode => clickMode;
    internal bool ClickPending => clickPending;
    internal string StrokePath => stroke.Path;
    internal bool Practicing { get; set; }
    internal string? ConfirmedPracticeSwipe => Waiting && practiceSwipeDirection is { } direction ? Gesture(direction) : null;
    internal double PracticeDistance => executeOnRelease && !clickMode ? stroke.PracticeDistance
        : Math.Max(0, practiceSwipeDirection switch {
            "up" => -y,
            "down" => y,
            "left" => -x,
            "right" => x,
            _ => Math.Max(Math.Abs(x), Math.Abs(y)),
        });
    internal bool ThirdDirection { get; private set; }
    internal bool CancellableFromInput => executeOnRelease || clickMode;
    internal TouchpadSwipePreview? Preview => !Waiting || clickMode ? null
        : stroke.Directions.Count != 0 ? new(Gesture(stroke.Path), "ready")
        : !releasing && Direction(x, y, preMove) is { } direction ? new(Gesture(direction), "tracking") : null;
    private static bool Reached(double value, double threshold) => value >= threshold || threshold - value <= threshold * 1e-12;
    internal TouchpadRecognition(double moveMm, double preMoveMm, double tapMs, string swipeTiming = "immediate")
    {
        if (new[] { moveMm, preMoveMm, tapMs }.Any(n => !double.IsFinite(n) || n <= 0))
            throw new ArgumentException("Invalid touchpad thresholds.");
        if (swipeTiming is not ("immediate" or "release")) throw new ArgumentException("Invalid touchpad swipe timing.");
        move = moveMm; preMove = preMoveMm; tap = tapMs;
        executeOnRelease = swipeTiming == "release";
    }
    internal void Cancel()
    {
        armed = false; rejected = true; fingers = 0; clickMode = clickPending = Practicing = false;
        previousButton = null; practiceSwipeDirection = null; stroke.Reset(); previous.Clear(); anchors.Clear();
    }
    internal bool CancelFromInput()
    {
        if (!CancellableFromInput || !Waiting) return false;
        Cancel(); return true;
    }
    private void Begin()
    {
        armed = true; ThirdDirection = rejected = releasing = moved = tapMoved = clickMode = clickPending = Practicing = false;
        practiceSwipeDirection = null; fingers = 0; x = y = 0; stroke.Reset(); previous.Clear(); anchors.Clear();
    }
    private static string? Direction(double dx, double dy, double threshold)
    {
        if (!Reached(Math.Max(Math.Abs(dx), Math.Abs(dy)), threshold)) return null;
        if (Math.Abs(dx) == Math.Abs(dy)) return null;
        return Math.Abs(dx) > Math.Abs(dy) ? dx > 0 ? "right" : "left" : dy > 0 ? "down" : "up";
    }
    private string Gesture(string direction) => (fingers == 3 ? "three." : "four.") + direction;
    internal string? Frame(IReadOnlyList<TouchpadContact> reported, double now, bool? button = null)
    {
        if (!double.IsFinite(now) || reported.Any(p => !double.IsFinite(p.X) || !double.IsFinite(p.Y)) ||
            reported.Select(p => p.Id).Distinct().Count() != reported.Count) { Cancel(); return null; }
        var contacts = reported.Where(p => p.Tip).ToDictionary(p => p.Id);
        var added = contacts.Keys.Except(previous.Keys).Any();
        var removed = previous.Keys.Except(contacts.Keys).Any();
        var down = button == true && previousButton == false;
        previousButton = button;
        if (contacts.Count > 4 || contacts.Values.Any(p => !p.Confidence)) rejected = true;
        var common = reported.Where(p => previous.ContainsKey(p.Id)).ToArray();
        double dx = 0, dy = 0;
        if (armed && !rejected) {
            if (fingers == 0) {
                // Include movement of existing fingers in the frame that adds the third finger.
                foreach (var p in common) {
                    if (anchors.TryGetValue(p.Id, out var start) &&
                        Reached(Math.Max(Math.Abs(p.X - start.X), Math.Abs(p.Y - start.Y)), preMove)) rejected = true;
                }
                foreach (var p in contacts.Values) anchors.TryAdd(p.Id, p);
            } else if (common.Length > 0) {
                // Match identities before averaging: adding/lifting a finger cannot jump the centroid.
                dx = common.Average(p => p.X - previous[p.Id].X);
                dy = common.Average(p => p.Y - previous[p.Id].Y);
                // Preserve the last complete-contact measurement when fingers begin to lift.
                if ((!executeOnRelease && practiceSwipeDirection == null) || (!removed && !releasing)) { x += dx; y += dy; }
                if (Reached(Math.Max(Math.Abs(x), Math.Abs(y)), move)) moved = true;
                foreach (var p in common)
                    if (anchors.TryGetValue(p.Id, out var start) && Reached(Math.Max(Math.Abs(p.X - start.X), Math.Abs(p.Y - start.Y)), move)) tapMoved = true;
            }
        }
        if (button == true) {
            // Any physical press consumes this touch cycle, including an unavailable click.
            // It must never become a tap or a swipe when pressure is released.
            var firstPress = !clickMode;
            clickMode = true; stroke.Reset();
            if (down && armed && !rejected && !releasing && !moved && !tapMoved && contacts.Count is 3 or 4 &&
                (fingers == 0 || fingers == contacts.Count || firstPress && fingers == 3 && contacts.Count == 4) && !removed) {
                fingers = contacts.Count; clickPending = true;
                x = y = 0; anchors.Clear(); foreach (var p in contacts.Values) anchors[p.Id] = p;
            } else if (down || !clickPending) rejected = true;
        }
        if (clickMode) {
            string? result = null;
            if (removed && added || button == null || moved || tapMoved ||
                (contacts.Count != fingers && button != false) || (added && !down)) rejected = true;
            if (armed && !rejected && clickPending && button == false) {
                result = Gesture("click"); clickPending = false;
                // Releasing pressure, without lifting the fingers, permits the next click.
                x = y = 0; anchors.Clear(); foreach (var p in contacts.Values) anchors[p.Id] = p;
            }
            if (contacts.Count == 0 && button != true) Begin();
            else {
                if (removed) rejected = true;
                previous = contacts;
            }
            return result;
        }
        if (contacts.Count == 0) {
            var result = armed && !rejected && fingers != 0
                ? stroke.Directions.Count != 0 ? Gesture(stroke.Path)
                    : !moved && !tapMoved && now >= started && now - started <= tap ? Gesture("tap") : null
                : null;
            Begin(); return result;
        }
        if (!armed || rejected) { previous = contacts; return null; }
        if (removed && added || releasing && added) rejected = true;
        if (fingers == 0 && !rejected && contacts.Count is 3 or 4) {
            fingers = contacts.Count; started = now; x = y = 0;
            anchors.Clear(); foreach (var p in contacts.Values) anchors[p.Id] = p;
        } else if (fingers != 0 && !rejected) {
            if (removed) releasing = true;
            if (added) {
                if (fingers == 3 && contacts.Count == 4 && !releasing && !moved) {
                    fingers = 4; foreach (var p in contacts.Values) anchors.TryAdd(p.Id, p);
                }
                else rejected = true;
            }
            if (!rejected && !releasing) {
                if (executeOnRelease) {
                    if (!stroke.Move(x, y, move)) ThirdDirection = rejected = true;
                } else if (practiceSwipeDirection == null && Direction(x, y, move) is { } direction) {
                    if (Practicing) practiceSwipeDirection = direction;
                    else rejected = true;
                    previous = contacts;
                    return Gesture(direction);
                }
            }
        }
        previous = contacts; return null;
    }
}
