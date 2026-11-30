using System.Text.Json;

namespace Backend.Api.Services;

public static class PersistentStoreHelper
{
    private static readonly JsonSerializerOptions JsonOpts = new() { WriteIndented = true };

    public static string GetDataDirectory()
    {
        var dir = Environment.GetEnvironmentVariable("DATA_DIR")
                  ?? Path.Combine(AppContext.BaseDirectory, "data");
        Directory.CreateDirectory(dir);
        return dir;
    }

    public static T? Load<T>(string fileName)
    {
        try
        {
            var path = Path.Combine(GetDataDirectory(), fileName);
            if (!File.Exists(path)) return default;
            var json = File.ReadAllText(path);
            return JsonSerializer.Deserialize<T>(json, JsonOpts);
        }
        catch
        {
            return default;
        }
    }

    public static void Save<T>(string fileName, T data)
    {
        try
        {
            var path = Path.Combine(GetDataDirectory(), fileName);
            var tmpPath = $"{path}.tmp";
            File.WriteAllText(tmpPath, JsonSerializer.Serialize(data, JsonOpts));
            File.Move(tmpPath, path, overwrite: true);
        }
        catch
        {
            // Keep runtime resilient if disk is temporarily read-only
        }
    }
}
