using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.Json;
using ComData = System.Runtime.InteropServices.ComTypes.IDataObject;

namespace AppDock.SpaceHost;

/** Decorative Shell drag images never own file data, effects or the OLE loop. */
internal static class DragImages
{
    private static readonly Guid HelperId = new("4657278A-411B-11D2-839A-00C04FD918D0");
    internal static bool Attach(ComData data, JsonElement image, Action<object>? trace = null)
    {
        nint bitmap = 0;
        object? helper = null;
        try
        {
            if (image.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) return false;
            using var stream = new MemoryStream(Convert.FromBase64String(image.GetProperty("png").GetString()!));
            using var pixels = new Bitmap(stream);
            var x = image.GetProperty("offsetX").GetInt32();
            var y = image.GetProperty("offsetY").GetInt32();
            if (x < 0 || y < 0 || x >= pixels.Width || y >= pixels.Height) throw new ArgumentException("INVALID_DRAG_IMAGE");
            var info = new BitmapInfo { Size = 40, Width = pixels.Width, Height = -pixels.Height, Planes = 1, BitCount = 32 };
            bitmap = CreateDIBSection(0, ref info, 0, out var address, 0, 0);
            if (bitmap == 0) throw new System.ComponentModel.Win32Exception();
            // InitializeFromBitmap expects straight alpha, not premultiplied RGB.
            var bits = pixels.LockBits(new Rectangle(0, 0, pixels.Width, pixels.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            try
            {
                var row = new byte[checked(pixels.Width * 4)];
                for (var index = 0; index < pixels.Height; index++)
                {
                    Marshal.Copy(bits.Scan0 + index * bits.Stride, row, 0, row.Length);
                    Marshal.Copy(row, 0, address + index * row.Length, row.Length);
                }
            }
            finally { pixels.UnlockBits(bits); }
            helper = Activator.CreateInstance(Type.GetTypeFromCLSID(HelperId)!)!;
            var drag = new DragImage { Width = pixels.Width, Height = pixels.Height, Offset = new PointL { X = x, Y = y }, Bitmap = bitmap, ColorKey = 0xffffffff };
            // The Shell takes HBITMAP ownership only when InitializeFromBitmap succeeds.
            var result = ((IDragSourceHelper)helper).InitializeFromBitmap(ref drag, data);
            if (result >= 0) bitmap = 0;
            trace?.Invoke(new { stage = "drag-image", hresult = result, width = pixels.Width, height = pixels.Height, offsetX = x, offsetY = y });
            return result >= 0;
        }
        catch (Exception error)
        {
            trace?.Invoke(new { stage = "drag-image-unavailable", hresult = error.HResult });
            return false;
        }
        finally
        {
            if (bitmap != 0) DeleteObject(bitmap);
            if (helper is not null) Marshal.ReleaseComObject(helper);
        }
    }

    internal sealed class Target : IDisposable
    {
        private IDropTargetHelper? helper;
        private bool active;
        private void Try(Action<IDropTargetHelper> call)
        {
            try { if (helper is not null) call(helper); }
            catch (COMException) { Dispose(); }
        }
        internal void Enter(nint window, ComData data, PointL point, uint effect)
        {
            try { helper ??= (IDropTargetHelper)Activator.CreateInstance(Type.GetTypeFromCLSID(HelperId)!)!; }
            catch (COMException) { return; }
            active = true;
            Try(value => value.DragEnter(window, data, ref point, effect));
        }
        internal void Over(PointL point, uint effect) { if (active) Try(value => value.DragOver(ref point, effect)); }
        internal void Hide() { if (active) Try(value => value.Show(false)); }
        internal void Drop(ComData data, PointL point, uint effect)
        {
            if (active) Try(value => value.Drop(data, ref point, effect));
            active = false;
        }
        internal void Leave()
        {
            if (active) Try(value => value.DragLeave());
            active = false;
        }
        public void Dispose()
        {
            var previous = helper;
            helper = null;
            if (previous is null) return;
            try { if (active) previous.DragLeave(); }
            catch (COMException) { }
            finally { active = false; Marshal.ReleaseComObject(previous); }
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct DragImage { public int Width, Height; public PointL Offset; public nint Bitmap; public uint ColorKey; }
    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfo
    {
        public uint Size; public int Width, Height; public ushort Planes, BitCount;
        public uint Compression, ImageSize; public int XPixels, YPixels; public uint ColorsUsed, ColorsImportant;
    }
    [ComImport, Guid("DE5BF786-477A-11D2-839D-00C04FD918D0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDragSourceHelper
    {
        [PreserveSig] int InitializeFromBitmap(ref DragImage image, ComData data);
        [PreserveSig] int InitializeFromWindow(nint window, ref PointL point, ComData data);
    }
    [ComImport, Guid("4657278B-411B-11D2-839A-00C04FD918D0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDropTargetHelper
    {
        void DragEnter(nint window, ComData data, ref PointL point, uint effect);
        void DragLeave();
        void DragOver(ref PointL point, uint effect);
        void Drop(ComData data, ref PointL point, uint effect);
        void Show([MarshalAs(UnmanagedType.Bool)] bool show);
    }
    [DllImport("gdi32.dll", SetLastError = true)] private static extern nint CreateDIBSection(nint dc, ref BitmapInfo info, uint usage, out nint bits, nint section, uint offset);
    [DllImport("gdi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool DeleteObject(nint bitmap);
}
