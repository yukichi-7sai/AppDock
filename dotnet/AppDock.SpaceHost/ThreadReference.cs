using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace AppDock.SpaceHost;

// Shell workers can keep the STA alive even after InvokeCommand returns.
internal sealed unsafe class ThreadReference : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    private struct State { internal nint Vtable; internal int Count; internal nint Handle; }
    private static readonly Guid IUnknownId = new("00000000-0000-0000-C000-000000000046");
    private readonly Control owner;
    private nint state;
    private TaskCompletionSource? idle;
    private int disposed;
    private static readonly nint Vtable = CreateVtable();
    private static nint CreateVtable()
    {
        var table = (nint*)NativeMemory.Alloc(3, (nuint)sizeof(nint));
        table[0] = (nint)(delegate* unmanaged[Stdcall]<State*, Guid*, nint*, int>)&Query;
        table[1] = (nint)(delegate* unmanaged[Stdcall]<State*, uint>)&Add;
        table[2] = (nint)(delegate* unmanaged[Stdcall]<State*, uint>)&Release;
        return (nint)table;
    }
    [DllImport("shlwapi.dll", PreserveSig = false)] private static extern void SHSetThreadRef(nint reference);
    [DllImport("shell32.dll")] private static extern void SHSetInstanceExplorer(nint reference);
    internal ThreadReference(Control owner)
    {
        this.owner = owner;
        var allocated = (State*)NativeMemory.AllocZeroed((nuint)sizeof(State));
        var gcHandle = default(GCHandle);
        try
        {
            allocated->Vtable = Vtable;
            allocated->Count = 1;
            gcHandle = GCHandle.Alloc(this);
            allocated->Handle = GCHandle.ToIntPtr(gcHandle);
            SHSetThreadRef((nint)allocated);
            SHSetInstanceExplorer((nint)allocated);
            Volatile.Write(ref state, (nint)allocated);
        }
        catch
        {
            try { SHSetThreadRef(0); } catch { }
            try { SHSetInstanceExplorer(0); } catch { }
            if (gcHandle.IsAllocated) gcHandle.Free();
            NativeMemory.Free(allocated);
            throw;
        }
    }
    // Explorer can cache a completed outbound drag's Shell data object. The OLE
    // loop already keeps its STA alive until Drop returns. Keep the process
    // reference available for Shell workers while creating this synchronous source.
    internal T WithProcessReferenceOnly<T>(Func<T> create)
    {
        SHSetThreadRef(0);
        try { return create(); }
        finally { SHSetThreadRef(Volatile.Read(ref state)); }
    }
    internal int Count
    {
        get
        {
            var pointer = Volatile.Read(ref state);
            return pointer == 0 ? 0 : Volatile.Read(ref ((State*)pointer)->Count);
        }
    }
    private bool IsDisposed => Volatile.Read(ref disposed) != 0;
    internal Task WaitForIdle()
    {
        if (idle is null || idle.Task.IsCompleted) idle = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        if (IsDisposed || Count <= 1) idle.TrySetResult();
        return idle.Task;
    }
    private void Changed()
    {
        if (IsDisposed) return;
        try
        {
            if (owner.IsDisposed || !owner.IsHandleCreated) return;
            owner.BeginInvoke(() => { if (!IsDisposed && Count <= 1) idle?.TrySetResult(); });
        }
        catch (Exception error) when (error is ObjectDisposedException or InvalidOperationException) { }
    }
    private static void FreeState(State* value, GCHandle handle)
    {
        if (handle.IsAllocated) handle.Free();
        NativeMemory.Free(value);
    }
    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
    private static int Query(State* value, Guid* iid, nint* result)
    {
        if (result == null) return unchecked((int)0x80004003);
        try
        {
            if (value == null || iid == null) { *result = 0; return unchecked((int)0x80004003); }
            if (*iid == IUnknownId)
            { Interlocked.Increment(ref value->Count); *result = (nint)value; return 0; }
            *result = 0;
            return unchecked((int)0x80004002);
        }
        catch
        {
            *result = 0;
            return unchecked((int)0x80004005);
        }
    }
    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
    private static uint Add(State* value)
    {
        if (value == null) return 0;
        try { return (uint)Interlocked.Increment(ref value->Count); }
        catch { return 0; }
    }
    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
    private static uint Release(State* value)
    {
        if (value == null) return 0;
        try
        {
            var handle = GCHandle.FromIntPtr(value->Handle);
            var reference = handle.Target as ThreadReference;
            var count = Interlocked.Decrement(ref value->Count);
            if (count <= 0)
            {
                FreeState(value, handle);
                return 0;
            }
            if (count == 1) reference?.Changed();
            return (uint)count;
        }
        catch { return 0; }
    }
    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        try { SHSetThreadRef(0); } catch { }
        try { SHSetInstanceExplorer(0); } catch { }
        var pointer = Interlocked.Exchange(ref state, 0);
        if (pointer != 0)
        {
            var value = (State*)pointer;
            var handle = GCHandle.FromIntPtr(value->Handle);
            if (Interlocked.Decrement(ref value->Count) <= 0) FreeState(value, handle);
        }
        idle?.TrySetResult();
    }
}
