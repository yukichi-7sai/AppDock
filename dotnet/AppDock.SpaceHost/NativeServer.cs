using System.Runtime.InteropServices;
using System.Text.Json;
using ComData = System.Runtime.InteropServices.ComTypes.IDataObject;

namespace AppDock.SpaceHost;

// Private inherited pipes, one STA, one accepted operation at a time. Modal Shell
// loops continue dispatching stop/cancel and drop-layout requests on this STA.
internal sealed class NativeServer : Form
{
    private readonly SpaceRoots root;
    private readonly uint parent;
    private readonly ThreadReference reference;
    private readonly object output = new();
    private ComData? published;
    private ShellUndo? undo;
    private DropSurface? surface;
    private bool dragging;
    private bool busy, stopping, draining, undoing;
    private volatile bool cancelled;
    private bool outputClosed;
    private nint operationOwner;
    private ManualResetEvent? layoutReady;
    private string? layoutRequest;
    private bool layoutAccepted;
    private bool RefreshDropLayout()
    {
        using var ready = new ManualResetEvent(false);
        layoutReady = ready;
        layoutRequest = Guid.NewGuid().ToString("N");
        layoutAccepted = false;
        try
        {
            Send(new { type = "drop-layout-request", request = layoutRequest });
            // COM/window dispatch allows the private pipe reply and stop/cancel to arrive.
            // There is no operation deadline; closing the page/helper cancels this wait.
            var result = CoWaitForMultipleHandles(0x18, uint.MaxValue, 1,
                [ready.SafeWaitHandle.DangerousGetHandle()], out _);
            return result >= 0 && layoutAccepted && !stopping && !cancelled;
        }
        finally { layoutReady = null; layoutRequest = null; }
    }
    private void CompleteDropLayout(bool accepted) { layoutAccepted = accepted; layoutReady?.Set(); }
    private readonly bool traceTransfer = Environment.GetEnvironmentVariable("APPDOCK_SPACE_TRACE") == "1";

    private void TraceTransfer(object detail)
    {
        if (traceTransfer) Send(new { type = "transfer-trace", detail });
    }

    internal NativeServer(SpaceRoot root, uint parent)
    {
        this.root = new SpaceRoots(root);
        this.parent = parent;
        ShowInTaskbar = false;
        Text = "AppDock Space";
        _ = Handle;
        reference = new ThreadReference(this);
        try
        {
            if (!AddClipboardFormatListener(Handle)) throw new System.ComponentModel.Win32Exception();
        }
        catch
        {
            reference.Dispose();
            throw;
        }
    }
    private void Send(object value)
    {
        lock (output)
        {
            if (outputClosed) return;
            try { Console.WriteLine(JsonSerializer.Serialize(value)); }
            catch (IOException)
            {
                outputClosed = true;
                // A dead parent must not throw through an OLE callback and bypass cleanup.
                RequestCancellation();
                try { BeginInvoke(() => Stop(true)); }
                catch (Exception error) when (error is InvalidOperationException or ObjectDisposedException) { }
            }
        }
    }
    private async Task ExecuteDocumentAsync(JsonDocument document)
    {
        try
        {
            using (document) await Execute(document.RootElement);
        }
        catch (Exception error)
        {
            NativeDiagnostics.Write("space.execute", error);
        }
    }
    internal void Start()
    {
        _ = Task.Run(async () =>
        {
            try
            {
                while (await Console.In.ReadLineAsync() is { } line)
                {
                    try
                    {
                        var document = JsonDocument.Parse(line);
                        try
                        {
                            BeginInvoke(() => _ = ExecuteDocumentAsync(document));
                        }
                        catch (Exception error) when (error is InvalidOperationException or ObjectDisposedException)
                        {
                            document.Dispose();
                            break;
                        }
                    }
                    catch (JsonException) { Send(new { type = "diagnostic", code = "INVALID_REQUEST" }); }
                }
            }
            catch (IOException) { }
            catch (Exception error) { NativeDiagnostics.Write("space.stdin", error); }
            finally
            {
                try { BeginInvoke(() => Stop(true)); }
                catch (Exception error) when (error is InvalidOperationException or ObjectDisposedException) { }
            }
        });
        Send(new { type = "ready" });
    }
    private nint ResolveOwner(JsonElement request)
    {
        var owner = nint.Parse(request.GetProperty("owner").GetString()!);
        GetWindowThreadProcessId(owner, out var process);
        if (process != parent || !IsWindow(owner)) throw new ArgumentException("INVALID_OWNER");
        return owner;
    }
    private string[] Files(JsonElement request, bool write = false) => request.GetProperty("files").EnumerateArray()
        .Select(item => root.Resolve(SpaceLocation.Read(item), false, true, write)).ToArray();
    private string Destination(JsonElement request, bool write = true) => root.Resolve(SpaceLocation.Read(request.GetProperty("destination")), write: write);
    private async Task Execute(JsonElement request)
    {
        if (!request.TryGetProperty("id", out var identifier) || !identifier.TryGetInt32(out var id)) return;
        var owns = false;
        var publishesBusy = false;
        try
        {
            var command = request.GetProperty("command").GetString();
            if (command == "stop") { Send(new { id, ok = true }); Stop(false); return; }
            if (command == "cancel") { RequestCancellation(); ReleaseCapture(); Send(new { id, ok = true }); return; }
            if (stopping) throw new InvalidOperationException("STOPPING");
            if (!request.TryGetProperty("catalog", out var catalog)) throw new ArgumentException("INVALID_OPERATION");
            if (root.Configure(catalog) && busy && !undoing) RequestCancellation();
            if (command == "roots") { Send(new { id, ok = true }); return; }
            if (command == "sort-names")
            {
                var names = request.GetProperty("names").EnumerateArray().Select(item => item.GetString()!).ToArray();
                var previous = request.GetProperty("sorted").EnumerateArray().Select(item => item.GetString()!).ToArray();
                var sorted = await Task.Run(() => FilePresentation.SortNames(names, previous));
                Send(new { id, ok = true, result = sorted });
                return;
            }
            if (command == "file-attributes")
            {
                var folder = root.Resolve(SpaceLocation.Read(request.GetProperty("folder")));
                var names = request.GetProperty("names").EnumerateArray().Select(item => item.GetString()!).ToArray();
                var attributes = await Task.Run(() => FilePresentation.Attributes(folder, names));
                Send(new { id, ok = true, result = attributes });
                return;
            }
            if (command == "drop-hide")
            {
                ResolveOwner(request);
                CompleteDropLayout(false);
                surface?.EndDrag();
                Send(new { id, ok = true });
                return;
            }
            if (command == "drop-layout")
            {
                if (busy && !dragging) throw new InvalidOperationException("BUSY");
                var owner = ResolveOwner(request);
                var reply = request.TryGetProperty("request", out var token) && token.ValueKind == JsonValueKind.String && token.GetString() == layoutRequest && layoutRequest is not null;
                if (!reply && Transfer.GetAsyncKeyState(1) >= 0 && Transfer.GetAsyncKeyState(2) >= 0) { Send(new { id, ok = true, result = new { active = false } }); return; }
                if (!GetWindowRect(owner, out var parentBounds)) throw new ArgumentException("INVALID_OWNER");
                var bounds = Rectangle.Intersect(ReadRectangle(request.GetProperty("bounds")), Rectangle.FromLTRB(parentBounds.Left, parentBounds.Top, parentBounds.Right, parentBounds.Bottom));
                if (bounds.IsEmpty) throw new ArgumentException("INVALID_OPERATION");
                var regions = request.GetProperty("regions").EnumerateArray().Select(region =>
                {
                    var location = SpaceLocation.Read(region.GetProperty("location"));
                    if (!root.Writable(location)) return null;
                    return new DropSurface.Zone(location, Rectangle.Intersect(bounds, ReadRectangle(region.GetProperty("bounds"))));
                }).OfType<DropSurface.Zone>().ToArray();
                var targets = request.TryGetProperty("targets", out var targetValues) ? targetValues.EnumerateArray().Select(value =>
                {
                    var kinds = value.GetProperty("kinds").EnumerateArray().Select(kind => kind.GetString()).ToArray();
                    return new DropSurface.ExtensionZone(value.GetProperty("token").GetString() ?? throw new ArgumentException("INVALID_TARGET"),
                        Rectangle.Intersect(bounds, ReadRectangle(value.GetProperty("bounds"))), kinds.Contains("file"), kinds.Contains("folder"));
                }).ToArray() : [];
                var toolbar = request.TryGetProperty("extensionToolbar", out var bar)
                    ? Rectangle.Intersect(bounds, ReadRectangle(bar)) : Rectangle.Empty;
                if (surface is not null && surface.OperationOwner == owner && (surface.Visible || reply))
                {
                    surface.UpdateLayout(bounds, regions, targets, toolbar);
                    if (reply) CompleteDropLayout(true);
                    Send(new { id, ok = true, result = new { active = true } });
                    return;
                }
                var labels = request.GetProperty("labels");
                var ownsDrop = false;
                if (!busy) cancelled = false;
                surface?.Dispose();
                surface = new DropSurface(root, owner, bounds, regions,
                    labels.GetProperty("copy").GetString()!, labels.GetProperty("move").GetString()!, labels.GetProperty("cancel").GetString()!,
                    () =>
                    {
                        if (stopping || (busy && !dragging)) return false;
                        operationOwner = owner;
                        if (!busy) { busy = true; ownsDrop = true; cancelled = false; Send(new { type = "busy", active = true }); }
                        Send(new { type = "interaction", blocked = true });
                        return true;
                    }, () => cancelled || stopping,
                    completed =>
                    {
                        Send(new { type = "completed", transfer = completed });
                        Send(new { type = "interaction", blocked = false });
                        if (ownsDrop) { ownsDrop = false; busy = false; Send(new { type = "busy", active = false }); }
                        Send(new { type = "clipboard", state = ClipboardState() });
                        if (stopping && !busy) _ = DrainAsync();
                    }, location => Send(new { type = "drop-hover", location }), TraceTransfer, RefreshDropLayout,
                    active => Send(new { type = "drop-active", active }), targets,
                    (token, files) => Send(new { type = "extension-drop", token, files }),
                    toolbar, () => Send(new { type = "drop-active", active = true, revealExtensions = true }));
                surface.ShowReceiver();
                Transfer.ShowWindow(surface.Handle, 4);
                if (traceTransfer && Transfer.GetCursorPos(out var cursor))
                    TraceTransfer(new { stage = "drop-surface-show", owner = owner.ToString(), surface = surface.Handle.ToString(), foreground = Transfer.GetForegroundWindow().ToString(), atCursor = WindowFromPoint(cursor).ToString() });
                Send(new { id, ok = true, result = new { active = true } });
                return;
            }
            if (busy) throw new InvalidOperationException("BUSY");
            if (command == "clipboard") { Send(new { id, ok = true, result = ClipboardState() }); return; }
            operationOwner = ResolveOwner(request);
            busy = true;
            cancelled = false;
            owns = true;
            publishesBusy = command != "undo-state";
            if (publishesBusy) Send(new { type = "busy", active = true });
            if (command is "paste" or "operation" or "undo") Send(new { type = "interaction", blocked = true });
            object? result;
            switch (command)
            {
                case "copy":
                case "cut":
                    var sources = Files(request, command == "cut");
                    var data = Transfer.Source(sources, Handle, command == "cut" ? 2u : 1u);
                    try { Transfer.OleSetClipboard(data); }
                    catch { Marshal.ReleaseComObject(data); throw; }
                    if (published is not null) Marshal.ReleaseComObject(published);
                    published = data;
                    result = ClipboardState();
                    break;
                case "paste":
                    result = Transfer.PasteWithResults(Destination(request), operationOwner, files => root.CanTransfer(files, false), false, () => cancelled, files => root.CanTransfer(files, true));
                    break;
                case "operation":
                    var kind = request.GetProperty("kind").GetString()!;
                    if (!new[] { "copy", "move", "rename", "delete", "new-folder" }.Contains(kind)) throw new ArgumentException("INVALID_OPERATION");
                    var files = Files(request, kind is "move" or "rename" or "delete");
                    var destination = kind is "copy" or "move" or "new-folder" ? Destination(request) : null;
                    var name = kind is "rename" or "new-folder" ? request.GetProperty("name").GetString()! : null;
                    if (name is not null) SpaceRoot.Name(name);
                    result = FileOperations.Run(kind, files, destination, name,
                        request.TryGetProperty("permanent", out var permanent) && permanent.GetBoolean(), false, operationOwner, cancellation: () => cancelled);
                    break;
                case "undo-state":
                case "undo":
                    var undoRoot = root.Standard.Resolve("");
                    undo ??= new ShellUndo(this, undoRoot);
                    undoing = true;
                    try { result = await undo.Read(operationOwner, command == "undo"); } finally { undoing = false; }
                    break;
                case "drag":
                    dragging = true;
                    try { result = Drag(Files(request), request.GetProperty("button").GetInt32() == 2 ? 2u : 1u, request.TryGetProperty("dragImage", out var image) ? image : default); }
                    finally { dragging = false; surface?.EndDrag(); }
                    break;
                default: throw new ArgumentException("INVALID_OPERATION");
            }
            Send(new { id, ok = true, result });
        }
        catch (Exception error)
        {
            var code = error is ArgumentException or InvalidOperationException &&
                new[] { "INVALID_OPERATION", "INVALID_PATH", "INVALID_NAME", "ROOT_PROTECTED", "INVALID_OWNER", "BUSY", "STOPPING", "STALE", "READ_ONLY", "BOUNDARY", "DISCONNECTED" }.Contains(error.Message)
                ? error.Message : "NATIVE_OPERATION";
            Send(new { id, ok = false, code, hresult = error.HResult, diagnostic = NativeDiagnostics.Capture(error) });
        }
        finally
        {
            if (owns)
            {
                busy = false;
                if (publishesBusy)
                {
                    Send(new { type = "interaction", blocked = false });
                    Send(new { type = "busy", active = false });
                    Send(new { type = "clipboard", state = ClipboardState() });
                }
            }
            if (stopping && !busy) _ = DrainAsync();
        }
    }
    private static bool AcceptFiles(string[] files) => files.Length != 0 && files.All(Path.IsPathFullyQualified);
    private static Rectangle ReadRectangle(JsonElement value) => new(value.GetProperty("x").GetInt32(), value.GetProperty("y").GetInt32(), value.GetProperty("width").GetInt32(), value.GetProperty("height").GetInt32());
    private object ClipboardState()
    {
        try
        {
            Transfer.OleGetClipboard(out var data);
            try { return new { files = Transfer.Files(data), preferred = Transfer.Preferred(data), available = true }; }
            finally { Marshal.ReleaseComObject(data); }
        }
        catch (COMException) { return new { files = Array.Empty<string>(), preferred = 0, available = false }; }
    }
    private object Drag(string[] files, uint button, JsonElement image)
    {
        TraceTransfer(new { stage = "drag-request", button, count = files.Length });
        if (Transfer.GetForegroundWindow() != operationOwner || Transfer.GetAsyncKeyState(button == 2 ? 2 : 1) >= 0)
            return new { started = false, hresult = 0x40101, effect = 0 };
        TraceTransfer(new { stage = "drag-source-create" });
        var data = reference.WithProcessReferenceOnly(() => Transfer.Source(files, Handle, 0));
        TraceTransfer(new { stage = "drag-source-ready" });
        var directories = files.ToDictionary(file => file, Directory.Exists, StringComparer.OrdinalIgnoreCase);
        try
        {
            DragImages.Attach(data, image, TraceTransfer);
            Transfer.GetCursorPos(out var point);
            using var input = new Form { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, Opacity = 1d / 255,
                StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(point.X, point.Y, 1, 1) };
            var previous = Transfer.GetForegroundWindow();
            TraceTransfer(new { stage = "drag-input-show" });
            input.Show(new OwnerWindow(operationOwner));
            TraceTransfer(new { stage = "drag-input-shown" });
            Transfer.ShowWindow(input.Handle, 5);
            Transfer.SetForegroundWindow(input.Handle);
            try
            {
                if (Transfer.GetForegroundWindow() != input.Handle || Transfer.GetAsyncKeyState(button == 2 ? 2 : 1) >= 0)
                    return new { started = false, hresult = 0x40101, effect = 0 };
                TraceTransfer(new { stage = "drag-ole-enter" });
                var result = Transfer.DoDragDrop(data, new DropSource(button, TraceTransfer, cancellation: () => cancelled || !IsWindow(operationOwner)), root.CanTransfer(files, true) ? 7u : 1u, out var effect, TraceTransfer);
                TraceTransfer(new { stage = "drag-ole-return", result, effect });
                // Explorer can report NONE for an optimized move. The completed
                // OLE drop and the missing originals establish outward moves;
                // no destination path is guessed and no source is unlinked here.
                var items = result == 0x40100 ? files.Where(FileOperations.Absent).Select(file =>
                    new FileOperations.ItemResult("move", file, null, directories[file], 0, true)).ToArray() : [];
                return new { started = true, hresult = result, effect, result = new FileOperations.Result(result, result != 0x40100, items) };
            }
            finally { if (Transfer.GetForegroundWindow() == input.Handle && IsWindow(previous)) Transfer.SetForegroundWindow(previous); }
        }
        finally { Transfer.ReleaseDragSource(data); }
    }
    protected override void WndProc(ref Message message)
    {
        if (message.Msg == 0x031D && !stopping)
            BeginInvoke(() => { if (!busy && !stopping) Send(new { type = "clipboard", state = ClipboardState() }); });
        base.WndProc(ref message);
    }
    private void RequestCancellation()
    {
        cancelled = true;
        CompleteDropLayout(false);
        // A Shell confirmation can wait without calling the progress sink. Ask
        // only this helper's native dialogs to cancel, just as closing their
        // title bar would. The helper owns one operation at a time. Never destroy a
        // window, stop Explorer, or terminate a pending file operation.
        var owner = operationOwner;
        if (owner == 0) return;
        EnumWindows((window, _) =>
        {
            GetWindowThreadProcessId(window, out var process);
            if (process != Environment.ProcessId || !IsWindowVisible(window)) return true;
            var name = new System.Text.StringBuilder(256);
            GetClassName(window, name, name.Capacity);
            if (name.ToString().StartsWith("WindowsForms", StringComparison.Ordinal)) return true;
            TraceTransfer(new { stage = "cancel-dialog", window = window.ToString(), windowClass = name.ToString() });
            PostMessage(window, 0x0010, 0, 0); // WM_CLOSE: Shell owns cancellation and settlement.
            return true;
        }, 0);
    }
    private void Stop(bool cancel)
    {
        stopping = true;
        CompleteDropLayout(false);
        if (cancel) { RequestCancellation(); ReleaseCapture(); }
        if (!busy) _ = DrainAsync();
    }
    private async Task DrainAsync()
    {
        if (draining) return;
        draining = true;
        try
        {
            try { surface?.Dispose(); }
            catch (Exception error) { NativeDiagnostics.Write("space.drain.surface", error); }
            finally { surface = null; }
            try { if (IsHandleCreated) RemoveClipboardFormatListener(Handle); }
            catch (Exception error) { NativeDiagnostics.Write("space.drain.clipboardListener", error); }
            if (published is not null)
            {
                try { if (Transfer.OleIsCurrentClipboard(published) == 0) Transfer.OleFlushClipboard(); }
                catch (COMException error) { Send(new { type = "diagnostic", code = "CLIPBOARD_FLUSH", hresult = error.HResult }); }
                catch (Exception error) { NativeDiagnostics.Write("space.drain.clipboardFlush", error); }
                finally { Marshal.ReleaseComObject(published); published = null; }
            }
            await reference.WaitForIdle();
            try { undo?.Dispose(); }
            catch (Exception error) { NativeDiagnostics.Write("space.drain.undo", error); }
            finally { undo = null; }
            await reference.WaitForIdle();
        }
        catch (Exception error)
        {
            NativeDiagnostics.Write("space.drain", error);
        }
        finally
        {
            Application.ExitThread();
        }
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing) reference.Dispose();
        base.Dispose(disposing);
    }
    private sealed class OwnerWindow(nint handle) : IWin32Window { public nint Handle => handle; }
    [DllImport("ole32.dll")] private static extern int CoWaitForMultipleHandles(uint flags, uint timeout, uint count, nint[] handles, out uint index);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool AddClipboardFormatListener(nint window);
    [DllImport("user32.dll")] private static extern bool RemoveClipboardFormatListener(nint window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint process);
    [DllImport("user32.dll")] private static extern bool IsWindow(nint window);
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern bool GetWindowRect(nint window, out Rect rectangle);
    [DllImport("user32.dll")] private static extern nint WindowFromPoint(PointL point);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool PostMessage(nint window, int message, nint wparam, nint lparam);
    private delegate bool EnumWindowsCallback(nint window, nint parameter);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsCallback callback, nint parameter);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(nint window, System.Text.StringBuilder name, int maximum);
}
