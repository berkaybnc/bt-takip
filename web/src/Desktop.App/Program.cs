using Avalonia;

namespace Desktop.App;

internal static class Program
{
    [STAThread]
    public static void Main(string[] args)
    {
        AppDomain.CurrentDomain.UnhandledException += (_, e) => LogFatal(e.ExceptionObject as Exception);
        try
        {
            BuildAvaloniaApp().StartWithClassicDesktopLifetime(args);
        }
        catch (Exception ex)
        {
            LogFatal(ex);
            throw;
        }
    }

    private static void LogFatal(Exception? ex)
    {
        if (ex is null) return;
        try
        {
            var logPath = Path.Combine(AppContext.BaseDirectory, "desktop-error.log");
            File.AppendAllText(logPath, $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {ex}\n\n");
        }
        catch
        {
            try
            {
                var tmp = Path.Combine(Path.GetTempPath(), "bttakip-desktop-error.log");
                File.AppendAllText(tmp, $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {ex}\n\n");
            }
            catch { }
        }
    }

    public static AppBuilder BuildAvaloniaApp() => AppBuilder.Configure<App>()
        .UsePlatformDetect()
        .WithInterFont()
        .LogToTrace();
}
