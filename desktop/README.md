# IT Platform — Masaüstü Uygulaması & Ajan (Windows / macOS / Linux)

Çapraz platform **Avalonia UI** masaüstü uygulaması ve arka plan ajan servisi.

## Yerel Çalıştırma

```bash
export PATH="$HOME/.dotnet:$PATH"
dotnet run --project src/Desktop.App
```

## Yayın Paketleri Üretme

1. **Otomatik (GitHub Actions):** Bu repoya `git tag v1.1.0 && git push --tags` gönderdiğinizde Windows, macOS (Apple Silicon & Intel) ve Linux paketleri otomatik üretilip GitHub Releases'e yüklenir.
2. **Yerel Paketleme:**
   ```bash
   ./scripts/build-local.sh
   ```
3. Üretilen `ITPlatform-Desktop-*` dosyalarını `it-platform-web` sunucusundaki `/app/releases` klasörüne koyduğunuzda Web Panel'deki **⬇ Ajan İndir** butonundan doğrudan indirilebilir hale gelir.
