using System.Runtime.InteropServices;
using System.Text;

namespace AppDock.SpaceHost;

internal static class Shell
{
    internal static string RegularPath(string path) =>
        path.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase) ? @"\\" + path[8..] :
        path.StartsWith(@"\\?\", StringComparison.Ordinal) ? path[4..] : path;
    internal static string ExtendedPath(string path) =>
        path.StartsWith(@"\\?\", StringComparison.Ordinal) ? path :
        path.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + path[2..] : @"\\?\" + path;
    internal static readonly Guid FolderId = new("000214E6-0000-0000-C000-000000000046");
    internal static readonly Guid MenuId = new("000214E4-0000-0000-C000-000000000046");
    internal static readonly Guid ItemId = new("43826D1E-E718-42EE-BC55-A1E261C37BFE");
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    internal static extern void SHParseDisplayName(string path, IntPtr bind, out IntPtr pidl, uint attributes, out uint result);
    [DllImport("shell32.dll", PreserveSig = false)]
    internal static extern void SHGetDesktopFolder(out IShellFolder folder);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    internal static extern void SHCreateItemFromParsingName(string path, IntPtr bind, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellItem item);
    [DllImport("shell32.dll", PreserveSig = false)]
    internal static extern void SHCreateShellItemArrayFromIDLists(uint count, [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] nint[] pidls, [MarshalAs(UnmanagedType.Interface)] out object array);
    [DllImport("user32.dll")] internal static extern IntPtr CreatePopupMenu();
    [DllImport("user32.dll")] internal static extern IntPtr GetShellWindow();
    [DllImport("ole32.dll")] internal static extern int OleInitialize(IntPtr reserved);
    [DllImport("ole32.dll")] internal static extern void OleUninitialize();
    [DllImport("user32.dll")] internal static extern bool DestroyMenu(IntPtr menu);
    [DllImport("user32.dll")] internal static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll")] internal static extern uint GetMenuItemID(IntPtr menu, int position);
    [DllImport("user32.dll")] internal static extern uint GetMenuState(IntPtr menu, uint id, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    internal static extern int GetMenuString(IntPtr menu, uint id, StringBuilder text, int count, uint flags);

    internal static IShellFolder Folder(string path)
    {
        SHGetDesktopFolder(out var desktop);
        var pidl = IntPtr.Zero;
        try
        {
            SHParseDisplayName(path, IntPtr.Zero, out pidl, 0, out _);
            desktop.BindToObject(pidl, IntPtr.Zero, FolderId, out var folder);
            return (IShellFolder)folder;
        }
        finally
        {
            if (pidl != IntPtr.Zero) Marshal.FreeCoTaskMem(pidl);
            Marshal.ReleaseComObject(desktop);
        }
    }

    internal static IShellItem Item(string path)
    {
        SHCreateItemFromParsingName(path, IntPtr.Zero, ItemId, out var item);
        return item;
    }
}

[ComImport, Guid("000214E6-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellFolder
{
    void ParseDisplayName(IntPtr hwnd, IntPtr bind, [MarshalAs(UnmanagedType.LPWStr)] string name, ref uint eaten, out IntPtr pidl, ref uint attributes);
    void EnumObjects(IntPtr hwnd, uint flags, out IntPtr list);
    void BindToObject(IntPtr pidl, IntPtr bind, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object result);
    void BindToStorage(IntPtr pidl, IntPtr bind, in Guid iid, out IntPtr result);
    [PreserveSig] int CompareIDs(IntPtr param, IntPtr first, IntPtr second);
    void CreateViewObject(IntPtr hwnd, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object result);
    void GetAttributesOf(uint count, [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] IntPtr[] items, ref uint attributes);
    void GetUIObjectOf(IntPtr hwnd, uint count, [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 1)] IntPtr[] items, in Guid iid, IntPtr reserved, [MarshalAs(UnmanagedType.Interface)] out object result);
    void GetDisplayNameOf(IntPtr pidl, uint flags, out IntPtr name);
    void SetNameOf(IntPtr hwnd, IntPtr pidl, [MarshalAs(UnmanagedType.LPWStr)] string name, uint flags, out IntPtr renamed);
}

[ComImport, Guid("000214E4-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IContextMenu
{
    [PreserveSig] int QueryContextMenu(IntPtr menu, uint position, uint first, uint last, uint flags);
    [PreserveSig] int InvokeCommand(ref CommandInfo info);
    [PreserveSig] int GetCommandString(UIntPtr id, uint flags, IntPtr reserved, IntPtr name, uint count);
}

[StructLayout(LayoutKind.Sequential)]
internal struct CommandInfo
{
    internal uint Size, Mask;
    internal IntPtr Owner, Verb, Parameters, Directory;
    internal int Show;
    internal uint HotKey;
    internal IntPtr Icon;
}

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellItem
{
    void BindToHandler(IntPtr bind, in Guid handler, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint kind, out IntPtr name);
    void GetAttributes(uint mask, out uint attributes);
    void Compare(IShellItem other, uint hint, out int order);
}

[ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IFileOperation
{
    void Advise(IntPtr sink, out uint cookie);
    void Unadvise(uint cookie);
    void SetOperationFlags(uint flags);
    void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string message);
    void SetProgressDialog(IntPtr dialog);
    void SetProperties(IntPtr properties);
    void SetOwnerWindow(IntPtr hwnd);
    void ApplyPropertiesToItem(IShellItem item);
    void ApplyPropertiesToItems([MarshalAs(UnmanagedType.IUnknown)] object items);
    void RenameItem(IShellItem item, [MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr sink);
    void RenameItems([MarshalAs(UnmanagedType.IUnknown)] object items, [MarshalAs(UnmanagedType.LPWStr)] string name);
    void MoveItem(IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string? name, IntPtr sink);
    void MoveItems([MarshalAs(UnmanagedType.IUnknown)] object items, IShellItem destination);
    void CopyItem(IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string? name, IntPtr sink);
    void CopyItems([MarshalAs(UnmanagedType.IUnknown)] object items, IShellItem destination);
    void DeleteItem(IShellItem item, IntPtr sink);
    void DeleteItems([MarshalAs(UnmanagedType.IUnknown)] object items);
    void NewItem(IShellItem parent, uint attributes, [MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] string? template, IntPtr sink);
    [PreserveSig] int PerformOperations();
    void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
}

[StructLayout(LayoutKind.Sequential)]
internal struct Rect { internal int Left, Top, Right, Bottom; }
[StructLayout(LayoutKind.Sequential)]
internal struct FolderSettings { internal uint ViewMode, Flags; }

[ComImport, Guid("DFD3B6B5-C10C-4BE9-85F6-A66969F402F6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IExplorerBrowser
{
    void Initialize(IntPtr owner, in Rect rect, in FolderSettings settings);
    void Destroy();
    void SetRect(IntPtr defer, in Rect rect);
    void SetPropertyBag([MarshalAs(UnmanagedType.LPWStr)] string name);
    void SetEmptyText([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFolderSettings(in FolderSettings settings);
    void Advise(IExplorerBrowserEvents events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void BrowseToIDList(IntPtr pidl, uint flags);
    void BrowseToObject([MarshalAs(UnmanagedType.IUnknown)] object target, uint flags);
    void FillFromObject([MarshalAs(UnmanagedType.IUnknown)] object target, uint flags);
    void RemoveAll();
    void GetCurrentView(in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object view);
}

[ComVisible(true), Guid("361BBDC7-E6EE-4E13-BE58-58E2240C810F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IExplorerBrowserEvents
{
    [PreserveSig] int OnNavigationPending(IntPtr pidl);
    [PreserveSig] int OnViewCreated(IShellView view);
    [PreserveSig] int OnNavigationComplete(IntPtr pidl);
    [PreserveSig] int OnNavigationFailed(IntPtr pidl);
}

[ComImport, Guid("000214E3-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellView
{
    void GetWindow(out IntPtr hwnd);
    void ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool enter);
    [PreserveSig] int TranslateAccelerator(IntPtr message);
    void EnableModeless([MarshalAs(UnmanagedType.Bool)] bool enable);
    void UIActivate(uint state);
    void Refresh();
    void CreateViewWindow(IShellView? previous, in FolderSettings settings, IntPtr browser, in Rect rect, out IntPtr hwnd);
    void DestroyViewWindow();
    void GetCurrentInfo(out FolderSettings settings);
    void AddPropertySheetPages(uint reserved, IntPtr callback, IntPtr param);
    void SaveViewState();
    void SelectItem(IntPtr pidl, uint flags);
    void GetItemObject(uint selection, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object result);
}
