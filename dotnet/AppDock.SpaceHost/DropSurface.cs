using System.Runtime.InteropServices;
using ComData = System.Runtime.InteropServices.ComTypes.IDataObject;

namespace AppDock.SpaceHost;

// A separate native surface is shown only during a file drag. Chromium retains
// its own OLE registration; its HWND is never revoked or registered a second time.
public sealed class DropSurface : Form
{
    internal sealed record Zone(SpaceLocation location, Rectangle bounds);
    private readonly SpaceRoots root;
    private readonly nint operationOwner;
    private IReadOnlyList<Zone> regions;
    internal sealed record ExtensionZone(string Token, Rectangle Bounds, bool Files, bool Folders);
    private IReadOnlyList<ExtensionZone> extensions;
    private readonly Action<string, string[]>? extensionDrop;
    internal nint OperationOwner => operationOwner;
    private Rectangle extensionToolbar;
    private readonly Action? revealExtensions;
    private readonly string copyLabel, moveLabel, cancelLabel;
    private readonly Func<bool> begin, cancelled;
    private readonly Func<bool> refreshLayout;
    private readonly Action<bool>? active;
    private readonly Action<object?> finish;
    private readonly Action<SpaceLocation?> hover;
    private readonly Proxy proxy;
    private readonly Action<object>? trace;
    private readonly CaptureEndProc captureEnd;
    private GCHandle captureEndRoot;
    private nint captureHook;
    internal DropSurface(SpaceRoots root, nint operationOwner, Rectangle bounds, IReadOnlyList<Zone> regions,
        string copyLabel, string moveLabel, string cancelLabel, Func<bool> begin, Func<bool> cancelled, Action<object?> finish, Action<SpaceLocation?> hover, Action<object>? trace = null, Func<bool>? refreshLayout = null, Action<bool>? active = null, IReadOnlyList<ExtensionZone>? extensions = null, Action<string, string[]>? extensionDrop = null,
        Rectangle extensionToolbar = default, Action? revealExtensions = null)
    {
        this.root = root; this.operationOwner = operationOwner; this.regions = regions;
        this.copyLabel = copyLabel; this.moveLabel = moveLabel; this.cancelLabel = cancelLabel;
        this.begin = begin; this.cancelled = cancelled; this.finish = finish; this.hover = hover;
        this.refreshLayout = refreshLayout ?? (() => true);
        this.active = active;
        this.trace = trace;
        this.extensions = extensions ?? []; this.extensionDrop = extensionDrop;
        this.extensionToolbar = extensionToolbar; this.revealExtensions = revealExtensions;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        Opacity = 1d / 255;
        StartPosition = FormStartPosition.Manual;
        Bounds = bounds;
        Text = "AppDock Space drop surface";
        proxy = new Proxy(this);
        Transfer.RegisterDragDrop(Handle, proxy);
        captureEnd = CaptureEnded;
        captureEndRoot = GCHandle.Alloc(captureEnd);
        // OLE owns mouse capture until it finishes. Observe its release without
        // intercepting mouse/keyboard input or relying on an application drag-end event.
        captureHook = SetWinEventHook(9, 9, 0, captureEnd, 0, 0, 0); // EVENT_SYSTEM_CAPTUREEND, OUTOFCONTEXT
        if (captureHook == 0)
        {
            trace?.Invoke(new { stage = "drop-capture-watch-unavailable", error = Marshal.GetLastWin32Error() });
            captureEndRoot.Free();
        }
    }
    protected override bool ShowWithoutActivation => true;
    protected override void OnVisibleChanged(EventArgs e) { base.OnVisibleChanged(e); active?.Invoke(Visible); }
    protected override CreateParams CreateParams
    {
        get { var value = base.CreateParams; value.ExStyle |= 0x08000000 | 0x80; return value; }
    }
    internal void ShowReceiver()
    {
        Show(new OwnerWindow(operationOwner));
        // Insert immediately above the host rather than requesting the global
        // foreground position. Preserve both focus and the host's window order.
        var preceding = GetWindow(operationOwner, 3); // GW_HWNDPREV
        if (preceding != Handle && !SetWindowPos(Handle, preceding, 0, 0, 0, 0, 0x213)) // NOSIZE | NOMOVE | NOACTIVATE | NOOWNERZORDER
        {
            var error = Marshal.GetLastWin32Error();
            EndDrag();
            throw new System.ComponentModel.Win32Exception(error);
        }
        if (Transfer.GetCursorPos(out var cursor))
            trace?.Invoke(new { stage = "drop-surface-order", preceding = preceding.ToString(), owner = operationOwner.ToString(), surface = Handle.ToString(), foreground = Transfer.GetForegroundWindow().ToString(), atCursor = WindowFromPoint(cursor).ToString() });
    }
    private sealed class OwnerWindow(nint handle) : IWin32Window { public nint Handle => handle; }
    private void StopCaptureWatch()
    {
        if (captureHook != 0) { UnhookWinEvent(captureHook); captureHook = 0; }
        if (captureEndRoot.IsAllocated) captureEndRoot.Free();
    }
    private void CaptureEnded(nint hook, uint eventType, nint window, int objectId, int childId, uint thread, uint time)
    {
        if (IsDisposed || !Visible) return;
        try
        {
            StopCaptureWatch();
            Hide();
            hover(null);
            trace?.Invoke(new { stage = "drop-capture-ended" });
            // Drop may already be marshalled to this STA. Keep its COM data alive
            // until Drop/DragLeave, explicit cancellation, or disposal settles it.
        }
        catch (InvalidOperationException) { }
    }
    internal void EndDrag() { StopCaptureWatch(); proxy.Clear(); Hide(); }
    internal void UpdateLayout(Rectangle bounds, IReadOnlyList<Zone> next, IReadOnlyList<ExtensionZone>? targets = null, Rectangle toolbar = default)
    {
        regions = next; extensions = targets ?? []; extensionToolbar = toolbar; Bounds = bounds;
    }
    protected override void OnMouseUp(MouseEventArgs e) { EndDrag(); base.OnMouseUp(e); }
    protected override void Dispose(bool disposing)
    {
        StopCaptureWatch();
        if (disposing)
        {
            try
            {
                if (IsHandleCreated) Transfer.RevokeDragDrop(Handle);
            }
            catch (COMException) { }
            finally
            {
                try { proxy.Clear(); }
                finally { proxy.DisposeImage(); }
            }
        }
        base.Dispose(disposing);
    }
    private uint Choose(PointL point, uint allowed, uint preferred)
    {
        var menu = Shell.CreatePopupMenu();
        try
        {
            if ((allowed & 1) != 0) AppendMenu(menu, 0, 1, copyLabel);
            if ((allowed & 2) != 0) AppendMenu(menu, 0, 2, moveLabel);
            AppendMenu(menu, 0x800, 0, null);
            AppendMenu(menu, 0, 3, cancelLabel);
            SetMenuDefaultItem(menu, preferred, false);
            var chosen = TrackPopupMenuEx(menu, 0x100 | 2, point.X, point.Y, Handle, 0);
            return chosen is 1 or 2 ? chosen : 0;
        }
        finally { Shell.DestroyMenu(menu); }
    }
    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public sealed class Proxy(DropSurface window) : IDropTarget
    {
        private ComData? source;
        private string[] files = [];
        private IDropTarget? target;
        private SpaceLocation? key;
        private uint allowed;
        private bool right;
        private ExtensionZone? extension;
        private bool hasFiles, hasFolders;
        private bool revealed;
        private readonly DragImages.Target image = new();
        internal void DisposeImage() => image.Dispose();
        private void ClearTarget()
        {
            if (target is not null)
            {
                try { target.DragLeave(); }
                catch (COMException) { }
                finally { Marshal.ReleaseComObject(target); target = null; }
            }
            key = null;
        }
        internal void Clear()
        {
            extension = null;
            ClearTarget();
            image.Leave();
            if (source is not null) { Marshal.ReleaseComObject(source); source = null; }
            files = [];
            window.hover(null);
        }
        private int Update(uint keys, PointL point, ref uint effect)
        {
            // OLE owns pointer capture. The renderer cannot see the drag entering its toolbar.
            var toolbar = window.extensionToolbar;
            if (toolbar.Contains(point.X, point.Y))
            {
                if (!revealed && source is not null && !window.cancelled())
                {
                    revealed = true;
                    window.revealExtensions?.Invoke();
                }
                ClearTarget(); window.hover(null); effect = 0; return 0;
            }
            var zone = window.extensions.FirstOrDefault(z => z.Bounds.Contains(point.X, point.Y));
            // A removed/replaced panel must not expose a Shell destination under a stationary drag.
            if (extension is not null && extension.Token != zone?.Token && extension.Bounds.Contains(point.X, point.Y))
            {
                ClearTarget(); window.hover(null); effect = 0; return 0;
            }
            extension = zone;
            if (zone is not null)
            {
                ClearTarget(); window.hover(null);
                effect = source is not null && !window.cancelled() && window.extensionDrop is not null &&
                    (!hasFiles || zone.Files) && (!hasFolders || zone.Folders) ? allowed & 1u : 0;
                return 0;
            }
            effect = 0;
            var region = window.regions.FirstOrDefault(item => item.bounds.Contains(point.X, point.Y));
            if (source is null || region is null || window.cancelled()) { ClearTarget(); window.hover(null); return 0; }
            var destination = window.root.Resolve(region.location, write: true);
            if (files.Any(file => Directory.Exists(file) && SpaceRoot.Within(file, destination))) { ClearTarget(); window.hover(null); return 0; }
            effect = window.root.CanTransfer(files, true) ? allowed : allowed & 1u;
            int result;
            if (key != region.location)
            {
                ClearTarget();
                target = Transfer.Destination(destination, window.operationOwner);
                key = region.location;
                result = target.DragEnter(source, keys, point, ref effect);
            }
            else result = target!.DragOver(keys, point, ref effect);
            if (!right && effect == 2 && files.All(file => FileOperations.SameParent(file, destination))) effect = 0;
            window.hover(effect != 0 ? key : null);
            return result;
        }
        public int DragEnter(ComData data, uint keys, PointL point, ref uint effect)
        {
            try
            {
                Clear();
                files = Transfer.Files(data);
                if (files.Length == 0 || files.Any(file => !Path.IsPathFullyQualified(file))) { effect = 0; return 0; }
                hasFiles = files.Any(file => !Directory.Exists(file));
                hasFolders = files.Any(Directory.Exists);
                var pointer = Marshal.GetIUnknownForObject(data);
                try { source = (ComData)Marshal.GetObjectForIUnknown(pointer); }
                finally { Marshal.Release(pointer); }
                Transfer.Synchronous(source);
                allowed = effect & (window.root.CanTransfer(files, true) ? 3u : 1u); // This target offers file copies/moves; Explorer may offer links for outgoing drags.
                right = (keys & 2) != 0;
                var result = Update(keys, point, ref effect);
                window.trace?.Invoke(new { stage = "drop-surface-enter", count = files.Length, keys, effect, result });
                image.Enter(window.Handle, source, point, effect);
                return result;
            }
            catch (Exception error) { window.trace?.Invoke(new { stage = "drop-surface-enter-failed", hresult = error.HResult }); Clear(); effect = 0; return 0; }
            finally { Marshal.ReleaseComObject(data); }
        }
        public int DragOver(uint keys, PointL point, ref uint effect)
        {
            int result;
            try { result = Update(keys, point, ref effect); }
            catch { ClearTarget(); effect = 0; result = 0; }
            image.Over(point, effect);
            return result;
        }
        public int DragLeave()
        {
            window.trace?.Invoke(new { stage = "drop-surface-leave" });
            Clear();
            // Keep this HWND registered/visible for reentry during the same OLE
            // transaction. Hiding it here strands Chromium's intermediate target.
            if (window.captureHook == 0) window.Hide();
            return 0;
        }
        public int Drop(ComData data, uint keys, PointL point, ref uint effect)
        {
            var started = false;
            object? completed = null;
            try
            {
                // The renderer acknowledges the layout after its current DOM commit.
                // Keep the original OLE data and modifiers while the STA pumps messages.
                if (!window.refreshLayout()) { effect = 0; return 0; }
                Update(keys, point, ref effect);
                if (extension is not null)
                {
                    if (effect != 0) { image.Drop(data, point, effect); window.extensionDrop!(extension.Token, files); }
                    return 0;
                }
                var destination = key is null ? null : window.root.Resolve(key, write: true);
                if (destination is null || effect == 0) { effect = 0; return 0; }
                if (right) { image.Hide(); effect = window.Choose(point, window.root.CanTransfer(files, true) ? allowed : allowed & 1u, effect); }
                if (effect == 0 || !window.root.CanTransfer(files, effect == 2) || !window.begin()) { effect = 0; return 0; }
                started = true;
                ClearTarget();
                image.Drop(data, point, effect);
                window.Hide();
                var result = Transfer.TransferWithResults(data, files, destination, window.operationOwner, effect, cancellation: window.cancelled);
                completed = result;
                effect = result.completed && effect == 1 ? 1u : 0u;
                return 0;
            }
            catch (Exception error) { completed = new { accepted = false, code = "NATIVE_OPERATION", hresult = error.HResult }; effect = 0; return 0; }
            finally
            {
                window.StopCaptureWatch(); Clear(); window.Hide(); Marshal.ReleaseComObject(data);
                if (started) window.finish(completed);
            }
        }
    }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool AppendMenu(nint menu, uint flags, nuint id, string? text);
    [DllImport("user32.dll")] private static extern bool SetMenuDefaultItem(nint menu, uint item, bool byPosition);
    [DllImport("user32.dll")] private static extern uint TrackPopupMenuEx(nint menu, uint flags, int x, int y, nint owner, nint parameters);
    private delegate void CaptureEndProc(nint hook, uint eventType, nint window, int objectId, int childId, uint thread, uint time);
    [DllImport("user32.dll", SetLastError = true)] private static extern nint SetWinEventHook(uint first, uint last, nint module, CaptureEndProc callback, uint process, uint thread, uint flags);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool UnhookWinEvent(nint hook);
    [DllImport("user32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetWindowPos(nint window, nint after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern nint GetWindow(nint window, uint command);
    [DllImport("user32.dll")] private static extern nint WindowFromPoint(PointL point);
}
