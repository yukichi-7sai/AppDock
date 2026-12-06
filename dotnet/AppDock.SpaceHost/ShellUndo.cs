using System.Runtime.InteropServices;
using System.Text;

namespace AppDock.SpaceHost;

internal sealed class ShellUndo : IDisposable
{
    internal sealed record State(bool available, string title, bool invoked = false);
    private readonly IExplorerBrowser browser;
    private readonly Events events;
    private readonly Task ready;
    private readonly uint cookie;
    private bool disposed;
    internal ShellUndo(Form owner, string path)
    {
        var navigation = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        ready = navigation.Task;
        browser = (IExplorerBrowser)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("71F96385-DDD6-48D3-A0C1-AE06E8B055FB"))!)!;
        events = new Events(navigation);
        var initialized = false;
        try
        {
            browser.Initialize(owner.Handle, new Rect { Right = 1, Bottom = 1 }, new FolderSettings { ViewMode = 4 });
            initialized = true;
            browser.SetOptions(0x4);
            browser.Advise(events, out cookie);
            Shell.SHParseDisplayName(path, 0, out var pidl, 0, out _);
            try { browser.BrowseToIDList(pidl, 0); }
            finally { Marshal.FreeCoTaskMem(pidl); }
        }
        catch
        {
            try
            {
                if (cookie != 0)
                {
                    try { browser.Unadvise(cookie); }
                    catch (COMException) { }
                }
                if (initialized)
                {
                    try { browser.Destroy(); }
                    catch (COMException) { }
                }
            }
            finally
            {
                Marshal.ReleaseComObject(browser);
                GC.KeepAlive(events);
            }
            throw;
        }
    }
    // InvokeCommand is an invocation acknowledgement. File watching establishes
    // the actual result; the view stays alive until the host has drained workers.
    internal async Task<State> Read(nint operationOwner, bool execute)
    {
        await ready;
        browser.GetCurrentView(new Guid("000214E3-0000-0000-C000-000000000046"), out var current);
        var view = (IShellView)current;
        try
        {
            // The hidden view only supplies the background Undo command. Taking
            // focus here steals it from the host once an owned OLE window has
            // joined the input queues, cancelling drags and dismissing menus.
            view.UIActivate(1); // SVUIA_ACTIVATE_NOFOCUS
            view.GetItemObject(0, Shell.MenuId, out var item);
            try { return Menu((IContextMenu)item, operationOwner, execute); }
            finally { Marshal.ReleaseComObject(item); }
        }
        finally { Marshal.ReleaseComObject(view); }
    }
    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        try
        {
            if (cookie != 0)
            {
                try { browser.Unadvise(cookie); }
                catch (COMException) { }
            }
            try { browser.Destroy(); }
            catch (COMException) { }
        }
        finally
        {
            Marshal.ReleaseComObject(browser);
            GC.KeepAlive(events);
        }
    }
    private static State Menu(IContextMenu context, nint owner, bool execute)
    {
        var menu = Shell.CreatePopupMenu();
        var buffer = Marshal.AllocHGlobal(4096);
        try
        {
            Marshal.ThrowExceptionForHR(context.QueryContextMenu(menu, 0, 1, 0x7fff, 0));
            for (var position = 0; position < Shell.GetMenuItemCount(menu); position++)
            {
                var id = Shell.GetMenuItemID(menu, position);
                if (id is 0 or >= 0x7fff) continue;
                Marshal.WriteInt16(buffer, 0);
                if (context.GetCommandString((nuint)(id - 1), 4, 0, buffer, 2048) < 0 || Marshal.PtrToStringUni(buffer) != "undo") continue;
                var title = new StringBuilder(1024);
                Shell.GetMenuString(menu, (uint)position, title, title.Capacity, 0x400);
                var enabled = (Shell.GetMenuState(menu, (uint)position, 0x400) & 3) == 0;
                if (execute && enabled)
                {
                    var command = new CommandInfo { Size = (uint)Marshal.SizeOf<CommandInfo>(), Mask = 0x100, Owner = owner, Verb = (nint)(id - 1), Show = 1 };
                    Marshal.ThrowExceptionForHR(context.InvokeCommand(ref command));
                }
                return new State(enabled, title.ToString(), execute && enabled);
            }
            return new State(false, "");
        }
        finally { Marshal.FreeHGlobal(buffer); Shell.DestroyMenu(menu); }
    }
    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    private sealed class Events(TaskCompletionSource ready) : IExplorerBrowserEvents
    {
        public int OnNavigationPending(nint pidl) => 0;
        public int OnViewCreated(IShellView view) => 0;
        public int OnNavigationComplete(nint pidl) { ready.TrySetResult(); return 0; }
        public int OnNavigationFailed(nint pidl) { ready.TrySetException(new IOException("UNDO_UNAVAILABLE")); return 0; }
    }
}
