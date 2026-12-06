using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Threading;

namespace AppDock.InputHost;
internal sealed record Binding(string Id, string Command, string Gesture, string Title, string Window, Condition When, string? OwnerId = null);
internal sealed record Configuration(bool Enabled, string[] Browsers, string[] ExcludedProcesses,
    bool RequireChromiumWindowClass, int Distance, int WheelDelayMs, double IndicatorOpacity,
    string IndicatorPosition, Binding[] Rows, string Context, int Revision, string ExecutionMode = "all",
    bool ActivateOnStart = false, string SettingsKey = "", uint HostProcessId = 0, bool IndicatorShowNoAction = true,
    string IndicatorStyle = "compact", string IndicatorNoActionText = "",
    string IndicatorMoreText = "", Dictionary<string, System.Text.Json.JsonElement>? InputExecutionModes = null,
    bool ExcludeExplorerItems = true);
[StructLayout(LayoutKind.Sequential)] internal readonly record struct GesturePoint(int X, int Y);

internal sealed class GestureEngine : IDisposable
{
    internal const nuint InputMarker = 0x365B012;
    private readonly Dispatcher dispatcher;
    private readonly DispatcherTimer timer;
    private nint target;
    private Configuration? config;
    private ConditionEnvironment environment = new();
    private Binding[] candidates = [];
    private Dictionary<string, Binding[]> candidatesByGesture = new(StringComparer.Ordinal);
    private void SetCandidates(Binding[] rows)
    {
        candidates = rows;
        candidatesByGesture = rows.GroupBy(row => row.Gesture, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.ToArray(), StringComparer.Ordinal);
    }
    private CommandHostContext hostContext = new();
    private CommandTargetContext? targetContext;
    private readonly GestureIndicatorNotifications indicator;
    private GesturePoint origin;
    private GesturePoint monitorCenter;
    private PendingStart? starting;
    private readonly MovementStroke movement = new();
    private string previewGesture = "";
    private nint activationTarget;
    private long invokedAt;
    private bool activationUsed;
    private string process = "", session = "";
    private bool ready, cancelled, otherMode, disposed, receivedMouseMove;
    private string? runningGesture;
    private bool Busy => runningGesture != null;
    private bool CommittedPress => (runningGesture ?? starting?.Gesture) is { } gesture &&
        (gesture.StartsWith("key:", StringComparison.Ordinal) || gesture is "click-left" or "click-middle");
    private long startedAt, releasedAt;
    private readonly HashSet<uint> clicks = [], keys = [];
    private long lastWheel, lastRun;
    private bool wheelStarted;
    private int wheelDelta;
    private GesturePracticeRegion? practiceRegion;
    private GesturePracticeSession? practice;
    private int practiceWheelCount;
    internal Action<GesturePracticeNotice>? PracticeChanged;
    internal bool PracticeReady => practiceRegion != null && config?.Enabled == true;
    internal void SetPractice(GesturePracticeRegion? region)
    {
        practiceRegion = region;
        if (practice != null && practice.Token != region?.Token) {
            practice.Finish("cancelled");
            cancelled = true; // Own the matching button-up even after the panel closes.
        }
    }
    private CancellationTokenSource? lifetime;
    internal Func<object, Task<System.Text.Json.JsonElement>>? Invoke;
    internal Func<object, Task<System.Text.Json.JsonElement>>? Prepare;
    internal Action<string>? Cancel;
    internal Action<object>? Diagnostic;
    private void Trace(string stage, string? reason = null)
    {
        if (Diagnostic == null || session.Length == 0) return;
        var now = Environment.TickCount64;
        Diagnostic(new { component = "gesture", stage, reason, session, gesture = runningGesture ?? starting?.Gesture ?? previewGesture,
            elapsedMs = now - startedAt, rightHeld = ready, preparing = starting != null,
            sinceRightReleaseMs = releasedAt == 0 ? (long?)null : now - releasedAt,
            sinceWheelMs = lastWheel == 0 ? (long?)null : now - lastWheel,
            revision = config?.Revision, target = InputDiagnostics.Window(target), foreground = InputDiagnostics.Window(GetForegroundWindow()) });
    }

    internal bool NeedsKeyboard => ready || keys.Count > 0 || config is {Enabled:true} && (practiceRegion != null || config.Rows.Length > 0);
    internal bool NeedsMouse => ready || clicks.Count > 0 || config is {Enabled:true} && (practiceRegion != null || config.Rows.Length > 0);
    internal Action? HooksChanged;
    internal GestureEngine(Dispatcher dispatcher, GestureIndicatorNotifications display)
    {
        this.dispatcher = dispatcher; indicator = display;
        timer = new DispatcherTimer(TimeSpan.FromMilliseconds(10), DispatcherPriority.Normal, (_,_) => Tick(), dispatcher);
        timer.Stop();
    }
    internal void Configure(Configuration next, Dictionary<string, HashSet<string>>? processPool = null)
    {
        processPool ??= new(StringComparer.Ordinal);
        environment = new(next.Browsers, next.RequireChromiumWindowClass, next.ExcludedProcesses);
        CommandConditions.Prepare(environment, processPool);
        foreach (var row in next.Rows) {
            CommandConditions.Prepare(row.When, processPool);
        }
        indicator?.Configure(next.Revision);
        hostContext = CommandConditions.HostContext(next.Context);
        // A show command may move focus to the host while its invocation is still completing.
        // Keep only that command alive across focus-only synchronization.
        if (Busy && activationTarget != 0 && next.Enabled && next.SettingsKey.Length > 0 &&
            next.SettingsKey == config?.SettingsKey) { config = next; ReleaseHooksIfIdle(); return; }
        // A focus synchronization requested by this press may update its conditions while starting.
        // Actual settings/command changes still cancel, as do all later context changes.
        if (starting != null && next.Enabled && next.ActivateOnStart && next.SettingsKey.Length > 0 &&
            next.SettingsKey == config?.SettingsKey) { config = next; ReleaseHooksIfIdle(); return; }
        var reason = !next.Enabled ? "gestures-disabled" : next.SettingsKey != config?.SettingsKey ? "settings-or-commands-changed" : "context-changed";
        StopStart(false, reason);
        CancelPending(reason); if (ready) { cancelled = true; practice?.Finish("cancelled"); }
        indicator?.Hide(); config = next;
        ReleaseHooksIfIdle();
    }
    private void ReleaseHooksIfIdle()
    {
        HooksChanged?.Invoke();
    }
    private bool Current => target != 0 && GetForegroundWindow() == target && IsWindowVisible(target);
    internal bool Valid(string id,string window) => activationTarget == 0 && id==session && target.ToInt64().ToString()==window && Current && !cancelled && lifetime is {IsCancellationRequested:false};
    private bool IntentionalForeground => Busy && activationTarget != 0 &&
        (GetForegroundWindow() == activationTarget || GetForegroundWindow() == 0);
    internal (nint Source, uint Process)? ClaimActivation(string id, string source, nint destination)
    {
        if (!Busy || Environment.TickCount64-invokedAt > 1500 || !Valid(id,source) ||
            config is not {HostProcessId:>0}) return null;
        GetWindowThreadProcessId(destination,out var owner);
        if (owner != config.HostProcessId) return null;
        activationTarget = destination;
        activationUsed = false;
        return (target, owner);
    }
    internal (nint Source, uint Process)? ConsumeActivation(string id, string source, nint destination)
    {
        if (!Busy || cancelled || lifetime is not {IsCancellationRequested:false} || activationUsed ||
            Environment.TickCount64-invokedAt > 1500 || id != session || target.ToInt64().ToString() != source ||
            destination != activationTarget || (!Current && !IntentionalForeground) || !IsWindowVisible(destination)) return null;
        activationUsed = true;
        return (target, config!.HostProcessId);
    }
    private bool OnTarget(GesturePoint p) => GestureTarget.Matches(target, GestureTarget.At(p));
    private Binding[] MatchingRows(nint window, bool includeInactive = false)
    {
        var desktop = GestureTarget.IsDesktop(window);
        var className = new StringBuilder(256);
        var classLength = GetClassName(window, className, className.Capacity);
        targetContext = new(window.ToInt64().ToString(), process, classLength > 0 ? className.ToString() : null, desktop, GestureTarget.IsTaskbar(window));
        var context = new CommandContext(CommandConditions.HostContextForWindow(config!.Context, window.ToInt64().ToString()), targetContext);
        return config!.Rows.Where(r =>
            (r.Window.Length == 0 || r.Window == window.ToInt64().ToString() || includeInactive && r.Window.Length > 0) &&
            (includeInactive && r.Window == "-1" || CommandConditions.Matches(r.When, context, r.OwnerId, environment))).ToArray();
    }
    private void Begin(GesturePoint p)
    {
        if (config is not {Enabled:true} || Busy || HasStartBlocker()) return;
        var hit = GestureTarget.At(p, out var surface);
        var foreground = GetForegroundWindow();
        if (hit == 0 || !IsWindowVisible(hit)) return;
        if (GestureTarget.BlocksGestureStart(hit, foreground)) return;
        if (practiceRegion is { } region && PracticeChanged != null && region.Contains(hit, p)) {
            target = hit;
            SetCandidates([]);
            BeginStroke(p);
            practice = new(region.Token, config.Distance, PracticeChanged);
            practiceWheelCount = 0;
            practice.Update("tracking", "", 0, 0);
            return;
        }
        var same = GestureTarget.Matches(hit, foreground);
        if (!same && !config.ActivateOnStart) return;
        GetWindowThreadProcessId(hit, out var pid);
        if (pid == 0 || CommandTargetCapture.TryGetProcessName(pid) is not { } processName) return;
        process = processName.ToLowerInvariant();
        if (CommandConditions.Excluded(config.ExcludedProcesses, process)) return;
        var hostWindow = pid == config.HostProcessId;
        var needsContext = false;
        if (config.ActivateOnStart && config.SettingsKey.Length > 0) {
            using var context = System.Text.Json.JsonDocument.Parse(config.Context);
            var knownWindow = context.RootElement.GetProperty("window").GetString();
            needsContext = hostWindow ? knownWindow != hit.ToInt64().ToString() : !string.IsNullOrEmpty(knownWindow);
        }
        target = same ? foreground : hit;
        var preparing = !same || needsContext;
        SetCandidates(MatchingRows(target, preparing && config.ActivateOnStart && hostWindow));
        if (candidates.Length == 0) return;
        if (config.ExcludeExplorerItems && CommandConditions.IsExplorer(targetContext) == true &&
            GestureTarget.ExplorerPaneExclusion(surface, hit) is { } reason) {
            Diagnostic?.Invoke(new { component = "gesture", stage = "explorer-start-skipped", reason, revision = config.Revision });
            return;
        }
        BeginStroke(p);
        lifetime = new(); session = Guid.NewGuid().ToString("N");
        Trace("begin");
        if (preparing) {
            starting = new PendingStart(hit, foreground, hostWindow);
            Trace("activation-start");
            _ = PrepareStartAsync(starting);
        }
    }
    private sealed class PendingStart(nint hit, nint source, bool hostWindow)
    {
        private readonly object cancellationGate = new();
        private bool cancellationDisposed;
        internal readonly nint Hit = hit, Source = source;
        internal readonly bool HostWindow = hostWindow;
        internal readonly long At = Environment.TickCount64;
        internal readonly CancellationTokenSource Cancellation = new();
        internal bool Released, Replay;
        internal GesturePoint ReleasePoint;
        internal string? Gesture;
        internal int Repeats;
        internal void Cancel()
        {
            lock (cancellationGate)
            {
                if (cancellationDisposed || Cancellation.IsCancellationRequested) return;
                Cancellation.Cancel();
            }
        }
        internal void DisposeCancellation()
        {
            lock (cancellationGate)
            {
                if (cancellationDisposed) return;
                cancellationDisposed = true;
                Cancellation.Dispose();
            }
        }
    }
    private bool StartCurrent(PendingStart pending)
    {
        var foreground = GetForegroundWindow();
        return foreground == 0 || foreground == pending.Source || GestureTarget.Matches(pending.Hit, foreground);
    }
    private async Task PrepareStartAsync(PendingStart pending)
    {
        var token = pending.Cancellation.Token;
        try {
            var activated = await Task.Run(() => GestureTarget.TryActivate(pending.Hit, pending.Source, token));
            if (token.IsCancellationRequested) return;
            if (!activated) { await dispatcher.InvokeAsync(() => { if (starting == pending) StopStart(true, "activation-failed"); }); return; }
            var window = GetForegroundWindow();
            var prepared = Prepare == null || (await Prepare(new { window = window.ToInt64().ToString(), hostWindow = pending.HostWindow })).ValueKind == System.Text.Json.JsonValueKind.True;
            await dispatcher.InvokeAsync(() => {
                if (starting != pending || token.IsCancellationRequested) return;
                if (!prepared || !GestureTarget.Matches(pending.Hit, GetForegroundWindow())) { StopStart(true, prepared ? "foreground-changed" : "preparation-rejected"); return; }
                target = GetForegroundWindow();
                SetCandidates(MatchingRows(target));
                if (candidates.Length == 0) { StopStart(true, "no-matching-command"); return; }
                Trace("activation-ready");
                starting = null;
                if (!cancelled && pending.Gesture != null) Run(pending.Gesture, pending.Repeats, pending.Released);
                else if (pending.Released && pending.Replay) ReplayRightClick(pending.ReleasePoint);
                if (!ready && !Busy) timer.Stop();
            });
        } catch (Exception e) {
            Console.Error.WriteLine(e.Message);
            if (!dispatcher.HasShutdownStarted)
            {
                try { await dispatcher.InvokeAsync(() => { if (starting == pending) StopStart(true, "preparation-error"); }); }
                catch (TaskCanceledException) { }
            }
        } finally { pending.DisposeCancellation(); }
    }
    private void StopStart(bool fallback, string reason = "preparation-cancelled")
    {
        var pending = starting;
        if (pending == null) return;
        Trace("preparation-ended", reason);
        starting = null; pending.Cancel(); indicator.Hide();
        var restore = fallback && !cancelled && StartCurrent(pending) &&
            GetCursorPos(out var point) && GestureTarget.Matches(pending.Hit, GestureTarget.At(point));
        if (restore) {
            // Return the captured press to Windows; a still-held press gets its ordinary up later.
            var events = pending.Released ? new[] { MouseInput(8), MouseInput(16) } : new[] { MouseInput(8) };
            var sent = SendInput((uint)events.Length, events, Marshal.SizeOf<Input>());
            if (pending.Released && sent == 1) SendInput(1, [MouseInput(16)], Marshal.SizeOf<Input>());
            if (sent != events.Length) NativeMessages.Log("native.input.restoreRightClick");
            ready = false;
        } else cancelled = true;
        CancelPending(reason);
        if (!ready && !Busy) timer.Stop();
        ReleaseHooksIfIdle();
    }
    private void BeginStroke(GesturePoint point)
    {
        CancelPending("new-session"); lifetime?.Dispose(); lifetime = null; session = "";
        startedAt = Environment.TickCount64; releasedAt = 0;
        origin = point; movement.Reset(point.X, point.Y); previewGesture=""; activationTarget=0; cancelled=false; otherMode=false; receivedMouseMove=false;
        monitorCenter = GestureTarget.MonitorCenter(point);
        wheelDelta=0; wheelStarted=false; lastWheel=0; ready=true; timer.Start();
    }
    internal nint Mouse(int code, uint message, nint data, bool modifierWithheld)
    {
        if (code < 0 || disposed) return 0;
        var input = Marshal.PtrToStructure<MouseData>(data);
        if (input.Extra == InputMarker) return 0;
        try {
            if ((message is 0x202 or 0x208) && clicks.Remove(message)) { ReleaseHooksIfIdle(); return 1; }
            if (message == 0x204 && !ready) {
                if (starting != null) StopStart(true);
                if (!modifierWithheld) Begin(input.Point);
                if (ready) return 1;
            }
            else if (ready || starting != null) {
                if (starting is { } pending ? !StartCurrent(pending) : !Current && !IntentionalForeground) { cancelled=true; StopStart(false, "foreground-changed"); CancelPending("foreground-changed"); }
                if (!otherMode && message is 0x200 or 0x205) {
                    if (message == 0x200 && input.Point != origin) receivedMouseMove = true;
                    Move(input.Point);
                }
                if (message is 0x201 or 0x207) {
                    var gesture = message == 0x201 ? "click-left" : "click-middle";
                    clicks.Add(message+1); otherMode=true; lastWheel=0; indicator?.Hide();
                    if (!cancelled) Run(gesture); return 1;
                }
                if (message == 0x20A) { Wheel(unchecked((short)(input.Data>>16))); return 1; }
                if (message == 0x205) { Release(input.Point); return 1; }
                if (message == 0x204) return 1;
            }
        } catch (Exception e) { Console.Error.WriteLine(e); cancelled=true; CancelPending("mouse-handler-error"); }
        return 0;
    }
    internal nint Keyboard(int code, uint message, nint data)
    {
        if (code < 0 || disposed) return 0;
        var input = Marshal.PtrToStructure<KeyData>(data);
        if (input.Extra == InputMarker) return 0;
        input.Key = ShortcutCodec.CaptureKey(input.Key, input.Scan, input.Flags);
        var keypad = ShortcutCodec.NumpadKey(input.Key, input.Scan, input.Flags);
        var identity = keypad ?? input.Key;
        try {
            var up = message is 0x101 or 0x105;
            if (up && keys.Remove(identity)) { ReleaseHooksIfIdle(); return 1; }
            if (keys.Contains(identity)) return 1; // OS repeat, including after right release.
            if (!ready || up || cancelled || (starting is { } pending ? !StartCurrent(pending) : !Current)) return 0;
            var modifier = input.Key is 0x11 or 0xA2 or 0xA3 ? "Ctrl+" : input.Key is 0x12 or 0xA4 or 0xA5 ? "Alt+" : input.Key is 0x10 or 0xA0 or 0xA1 ? "Shift+" : null;
            if (modifier != null && (practice != null || candidates.Any(r=>r.Gesture.StartsWith("key:") && r.Gesture.Contains(modifier)))) {
                keys.Add(input.Key); return 1;
            }
            var preferred = keypad is uint physical ? KeyGestureFor(physical, true) : null;
            var gesture = preferred != null && (practice != null || candidatesByGesture.ContainsKey(preferred)) ? preferred : KeyGesture(input.Key);
            if (gesture != null && (practice != null && input.Key != 0x1B || candidatesByGesture.ContainsKey(gesture))) {
                // Pulse keys may have no paired up. Do not retain their ownership
                // after the gesture or suppress later independent presses.
                if (!ShortcutCodec.IsPulse(input.Key)) keys.Add(identity);
                otherMode=true; lastWheel=0; indicator?.Hide(); Run(gesture); return 1;
            }
            if (input.Key == 0x1B) { keys.Add(input.Key); cancelled=true; practice?.Finish("cancelled"); CancelPending("escape"); indicator?.Hide(); return 1; }
        } catch (Exception e) { Console.Error.WriteLine(e); cancelled=true; CancelPending("keyboard-handler-error"); }
        return 0;
    }
    private string? KeyGesture(uint key) => KeyGestureFor(key, false);
    private string? KeyGestureFor(uint key, bool physical)
    {
        string? name = physical ? ShortcutCodec.NumpadName(key) : key switch {
            >= 0x41 and <= 0x5A or >= 0x30 and <= 0x39 => ((char)key).ToString(),
            >= 0x70 and <= 0x87 => "F"+(key-0x6F),
            0x20=>"Space",0x09=>"Tab",0x0D=>"Enter",0x0C=>"Clear",0x1B=>"Escape",0x08=>"Backspace",0x2E=>"Delete",
            0x2D=>"Insert",0x24=>"Home",0x23=>"End",0x21=>"PageUp",0x22=>"PageDown",
            0x25=>"Left",0x26=>"Up",0x27=>"Right",0x28=>"Down",0x13=>"Pause",
            0x14=>"CapsLock",0x91=>"ScrollLock",
            0xF0=>"Alphanumeric",0x1C=>"Convert",0x1D=>"NonConvert",
            0x15=>"KanaMode",
            >=0x60 and <=0x69 => (key-0x60).ToString(),0x6A=>"*",0x6B=>"Plus",0x6D=>"-",0x6E=>".",0x6F=>"/",
            0xBC=>",",0xBE=>".",0xBF=>"/",0xDC=>"\\",0xBA=>";",0xDB=>"[",0xDD=>"]",0xDE=>"'",0xBD=>"-",0xBB=>Pressed(0x10)||keys.Overlaps([0x10u,0xA0u,0xA1u])?"Plus":"=",_=>null};
        if (name == null || Pressed(0x5B) || Pressed(0x5C)) return null;
        return "key:"+(Pressed(0x11)||keys.Overlaps([0x11u,0xA2u,0xA3u])?"Ctrl+":"")+(Pressed(0x12)||keys.Overlaps([0x12u,0xA4u,0xA5u])?"Alt+":"")+(Pressed(0x10)||keys.Overlaps([0x10u,0xA0u,0xA1u])?"Shift+":"")+name;
    }
    private static bool Pressed(int key) => (GetAsyncKeyState(key)&0x8000)!=0;
    private bool HasStartBlocker()
    {
        // Captured downs do not reach the OS key state until their paired release.
        if (keys.Overlaps([0x10u,0x11u,0x12u,0xA0u,0xA1u,0xA2u,0xA3u,0xA4u,0xA5u]) || clicks.Count > 0) return true;
        // GetAsyncKeyState uses physical mouse buttons; the hook uses logical buttons.
        var leftButton = GetSystemMetrics(23) != 0 ? 0x02 : 0x01; // SM_SWAPBUTTON
        return Pressed(0x10) || Pressed(0x11) || Pressed(0x12) || Pressed(0x5B) || Pressed(0x5C) ||
            Pressed(leftButton) || Pressed(0x04) || Pressed(0x05) || Pressed(0x06);
    }
    private void Move(GesturePoint p)
    {
        if (cancelled) return;
        if (!movement.Move(p.X, p.Y, config!.Distance)) {
            cancelled=true; practice?.Finish("third"); CancelPending("third-direction"); indicator?.Hide();
        } else if (practice != null) {
            var matched = movement.Directions.Count != 0;
            practice.Update(matched ? "ready" : "tracking", matched ? MovementGesture : "", 0, movement.PracticeDistance);
        }
    }
    private string MovementGesture => "move-" + movement.Path;
    private void SampleCursorMovement()
    {
        // The hook sees each move before Windows updates GetCursorPos. Mixing both streams
        // can feed the old position back as a third direction on a two-direction stroke.
        if (!otherMode && !receivedMouseMove && GetCursorPos(out var point)) Move(point);
    }
    private void Tick()
    {
        if (starting is { } pending) {
            if (!StartCurrent(pending)) { StopStart(false, "foreground-changed"); return; }
            if (Environment.TickCount64 - pending.At > 1000) { StopStart(true, "preparation-timeout"); return; }
            if (ready) SampleCursorMovement();
            return;
        }
        if (!ready && !Busy) {timer.Stop();return;}
        if (!Current && !IntentionalForeground) { cancelled=true; CancelPending("foreground-changed"); }
        // Idle may retire a finished session, but must not abort an accepted command.
        if (lastWheel != 0 && Environment.TickCount64-lastWheel >= 100 && !Busy) CancelPending("wheel-idle");
        if (!ready) return;
        SampleCursorMovement();
        if (practice != null) { if (cancelled) practice.Finish("cancelled"); return; }
        if (cancelled || otherMode || movement.Directions.Count == 0 || config!.IndicatorPosition == "none") { indicator?.Hide(); return; }
        var gesture = MovementGesture;
        if (indicator.IsVisible && previewGesture == gesture) return;
        var titles = SelectedRows(gesture).Select(r=>r.Title).ToArray();
        if (titles.Length == 0 && !config.IndicatorShowNoAction) { indicator.Hide(); return; }
        var captions = titles.Length == 0 ? new[] { config.IndicatorNoActionText } :
            titles.Take(3).Concat(titles.Length > 3 ? new[] { config.IndicatorMoreText.Replace("{count}", (titles.Length - 3).ToString()) } : []).ToArray();
        var center = origin;
        if (config!.IndicatorPosition == "monitor-center" || config.IndicatorPosition == "window-center" && GestureTarget.IsDesktop(target)) center = monitorCenter;
        else if (config.IndicatorPosition == "window-center" && GetWindowRect(target,out var rect)) center=new((rect.Left+rect.Right)/2,(rect.Top+rect.Bottom)/2);
        previewGesture = gesture;
        indicator.Display(center, process+".exe", movement.Directions.ToArray(), captions, config.IndicatorOpacity,
            config.IndicatorStyle,
            config.IndicatorStyle == "pill" ? PillCaptionRows : 0);
    }
    private void Wheel(int delta)
    {
        if (cancelled || delta == 0) return;
        otherMode=true; indicator?.Hide(); lastWheel=Environment.TickCount64; wheelDelta+=delta;
        var count=Math.Abs(wheelDelta)/120; if (count==0) return;
        var gesture=wheelDelta>0?"wheel-up":"wheel-down"; wheelDelta%=120;
        if (wheelStarted && lastWheel-lastRun < config!.WheelDelayMs) return;
        if (Run(gesture,count)) { lastRun=lastWheel; wheelStarted=true; }
    }
    private bool Run(string gesture, int repeats=1, bool released=false)
    {
        if (Busy || cancelled) return false;
        if (practice != null) {
            if (!Current) return false;
            if (gesture.StartsWith("wheel-")) practiceWheelCount += config!.WheelDelayMs > 0 ? 1 : repeats;
            practice.Update("confirmed", gesture, 0, movement.PracticeDistance, gesture.StartsWith("wheel-") ? practiceWheelCount : 0);
            return true;
        }
        var rows=SelectedRows(gesture); if (rows.Length==0) return false;
        if (starting is { } pending) {
            if (pending.Gesture != null) return false;
            pending.Gesture = gesture; pending.Repeats = repeats; Trace("accepted-pending-activation"); return true;
        }
        if (!Current) return false;
        if (lifetime == null || lifetime.IsCancellationRequested) { lifetime?.Dispose(); lifetime=new(); session=Guid.NewGuid().ToString("N"); }
        var token=lifetime.Token;
        var capturedSession=session; var capturedTarget=target.ToInt64().ToString();
        var capturedConfig=config!; var capturedContext=targetContext; var wheel=gesture.StartsWith("wheel-");
        runningGesture = gesture;
        // Keys and left/middle presses commit once, including right-up before dispatch.
        var requiresRightButton = !released && !CommittedPress;
        Trace("accepted");
        _ = dispatcher.InvokeAsync(() => ExecuteGestureAsync(
            gesture, repeats, requiresRightButton, wheel, token,
            capturedSession, capturedTarget, capturedConfig, capturedContext, rows));
        return true;
    }
    private async Task ExecuteGestureAsync(
        string gesture, int repeats, bool requiresRightButton, bool wheel, CancellationToken token,
        string capturedSession, string capturedTarget, Configuration capturedConfig,
        CommandTargetContext? capturedContext, Binding[] rows)
    {
        try
        {
            for (var i = 0; i < repeats; i++)
            {
                if (token.IsCancellationRequested || disposed || !Current || (requiresRightButton && !ready) ||
                    (wheel && i > 0 && Environment.TickCount64 - lastWheel >= 100)) break;
                invokedAt = Environment.TickCount64;
                await Invoke!(new
                {
                    session = capturedSession,
                    window = capturedTarget,
                    process,
                    target = capturedContext,
                    gesture,
                    rowIds = rows.Select(r => r.Id).ToArray(),
                    context = capturedConfig.Context,
                    revision = capturedConfig.Revision,
                    settingsKey = capturedConfig.SettingsKey
                });
                if (config!.WheelDelayMs > 0) break;
            }
        }
        catch (Exception e) { Console.Error.WriteLine(e.Message); }
        finally
        {
            try { Trace("finished"); }
            catch (Exception e) { Console.Error.WriteLine(e.Message); }
            finally { runningGesture = null; activationTarget = 0; }
        }
    }
    private Binding[] SelectedRows(string gesture)
    {
        // Candidates already passed the start-window, browser/exe and host page conditions.
        // Preview and execution must use the same saved row order, including duplicate commands.
        var mode = CommandConditions.ExecutionLimit(config!.ExecutionMode, config.InputExecutionModes, gesture);
        return CommandConditions.Select(candidatesByGesture.GetValueOrDefault(gesture) ?? [], r => r.Command, mode);
    }
    // Reserve the largest displayed command batch for this start target before showing its first direction.
    private int PillCaptionRows => Math.Clamp(candidatesByGesture.Keys.Where(gesture => gesture.StartsWith("move-"))
        .Select(gesture => SelectedRows(gesture).Length).DefaultIfEmpty(0).Max(), 1, 4);
    private void Release(GesturePoint point)
    {
        releasedAt = Environment.TickCount64;
        Trace("right-release", CommittedPress ? "continue-accepted-press" : null);
        var replay=!otherMode && !cancelled && movement.Directions.Count==0;
        var stroke=!otherMode && !cancelled && movement.Directions.Count>0;
        if (stroke) Run(MovementGesture,released:true);
        else if (activationTarget == 0 && !CommittedPress) CancelPending("right-button-released");
        ready=false; if (!Busy) timer.Stop(); indicator?.Hide();
        if (practice != null) {
            practice.Finish(cancelled ? "cancelled" : "short");
            practice = null;
        } else if (starting is { } pending) {
            pending.Released = true; pending.Replay = replay; pending.ReleasePoint = point; timer.Start();
        } else if (replay) ReplayRightClick(point);
        ReleaseHooksIfIdle();
    }
    private void ReplayRightClick(GesturePoint point)
    {
        if (Current && OnTarget(point)) dispatcher.BeginInvoke(new Action(() => {
            if (Current && GetCursorPos(out var p) && OnTarget(p)) {
                var events=new[]{MouseInput(8),MouseInput(16)};
                var sent=SendInput(2,events,Marshal.SizeOf<Input>());
                if (sent==1) SendInput(1,[MouseInput(16)],Marshal.SizeOf<Input>());
                if (sent!=2) NativeMessages.Log("native.input.resendRightClick");
            }
        }));
    }
    private void CancelPending(string reason)
    {
        if (lifetime is {IsCancellationRequested:false}) { Trace("cancelled", reason); lifetime.Cancel(); if (session.Length>0) Cancel?.Invoke(session); }
    }
    public void Dispose()
    {
        disposed=true; StopStart(false, "host-stopped"); CancelPending("host-stopped"); lifetime?.Dispose(); timer.Stop();
        indicator?.Close();
    }
    private static Input MouseInput(uint flags)=>new(){Union=new(){Mouse=new(){Flags=flags,Extra=InputMarker}}};
    [StructLayout(LayoutKind.Sequential)] private struct MouseData {public GesturePoint Point; public uint Data,Flags,Time; public nuint Extra;}
    [StructLayout(LayoutKind.Sequential)] private struct KeyData {public uint Key,Scan,Flags,Time; public nuint Extra;}
    [StructLayout(LayoutKind.Sequential)] private struct Input {public uint Type; public InputUnion Union;}
    [StructLayout(LayoutKind.Explicit)] private struct InputUnion {[FieldOffset(0)] public MouseEvent Mouse; [FieldOffset(0)] public KeyEvent Key;}
    [StructLayout(LayoutKind.Sequential)] private struct MouseEvent {public int X,Y; public uint Data,Flags,Time; public nuint Extra;}
    [StructLayout(LayoutKind.Sequential)] private struct KeyEvent {public ushort Key,Scan; public uint Flags,Time; public nuint Extra;}
    [StructLayout(LayoutKind.Sequential)] private struct WindowRect {public int Left,Top,Right,Bottom;}
    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")] private static extern nint WindowFromPoint(GesturePoint p);
    [DllImport("user32.dll")] private static extern nint GetAncestor(nint window,uint flags);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(nint window,StringBuilder name,int size);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out GesturePoint point);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(nint window,out WindowRect rect);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll",SetLastError=true)] private static extern uint SendInput(uint count,Input[] inputs,int size);
}
