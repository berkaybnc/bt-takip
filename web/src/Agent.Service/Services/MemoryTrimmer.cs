using System.Diagnostics;
using System.Runtime;
using System.Runtime.InteropServices;

namespace Agent.Service.Services;

/// <summary>
/// Compacts managed heap (including LOH) and trims unused OS working-set pages
/// after heavy operations (inventory scans, speed tests, SNMP polls) so idle RAM
/// stays minimal (~15-25 MB on Windows instead of 60+ MB).
/// </summary>
public static class MemoryTrimmer
{
    [DllImport("psapi.dll", SetLastError = true)]
    private static extern bool EmptyWorkingSet(IntPtr hProcess);

    public static void TrimMemory()
    {
        try
        {
            GCSettings.LargeObjectHeapCompactionMode = GCLargeObjectHeapCompactionMode.CompactOnce;
            GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true);
            GC.WaitForPendingFinalizers();
            GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true);

            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                using var proc = Process.GetCurrentProcess();
                EmptyWorkingSet(proc.Handle);
            }
        }
        catch
        {
            // Non-fatal: never interrupt service execution
        }
    }
}
