# IT Platform — Web & Backend (Coolify Deployment)

Bu repo **Coolify** üzerinde tek tıkla yayına alınacak şekilde hazırlanmıştır (`Backend.Api` + `web-panel` + `PostgreSQL` + `Redis`).

## Coolify ile Yayına Alma

1. Bu klasörü bir Git reposuna (`it-platform-web`) push edin.
2. Coolify → **New Resource → Docker Compose** seçip repoyu bağlayın.
3. Coolify Environment Variables ekranında `.env.example` içindeki değişkenleri tanımlayın:
   - `NEXT_PUBLIC_API_URL=https://api.sirketiniz.com`
   - `CORS_ORIGINS=https://panel.sirketiniz.com`
   - `POSTGRES_PASSWORD=...`
   - `VAULT_MASTER_KEY=...`
4. Coolify'da iki domain atayın:
   - `web-panel` servisine → `https://panel.sirketiniz.com` (Port `3000`)
   - `backend` servisine → `https://api.sirketiniz.com` (Port `5100`)
5. **Deploy** butonuna basın.

## Masaüstü Kurulum Dosyalarını Panele Yükleme

`it-platform-desktop` reposunda üretilen paketleri (`ITPlatform-Desktop-win-x64.zip`, `ITPlatform-Desktop-osx-arm64.zip`, `ITPlatform-Desktop-osx-x64.zip`, `ITPlatform-Desktop-linux-x64.tar.gz`) Coolify'daki `backend` servisinin `/app/releases` kalıcı klasörüne kopyalayın. Web paneldeki **⬇ Ajan İndir** butonu dosyaları otomatik olarak algılayıp indirilebilir hale getirir.
