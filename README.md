# BT Takip — Kurumsal BT Envanteri, İzleme ve Uzak Masaüstü Platformu

Bu depo iki ana bölümden oluşur:

- **[`web/`](./web)** — Coolify üzerinde Docker Compose ile yayına alınacak **Backend API (ASP.NET Core 8 + SignalR)**, **Web Yönetim Paneli (Next.js)**, **PostgreSQL** ve **Redis**.
- **[`desktop/`](./desktop)** — Windows, macOS ve Linux üzerinde çalışan **Avalonia UI Masaüstü Uygulaması** ve **Arka Plan Ajan Servisi (.NET 8)**.

## Coolify ile Web Kısmını Yayına Alma

1. Coolify'da **New Resource → Docker Compose** seçip bu repoyu (`https://github.com/berkaybnc/bt-takip.git`) bağlayın.
2. **Base Directory** alanına `/web` yazın (compose dosyası `/web/docker-compose.yml`).
3. `web/.env.example` içindeki ortam değişkenlerini Coolify'da tanımlayın (`NEXT_PUBLIC_API_URL`, `CORS_ORIGINS`, `POSTGRES_PASSWORD`, `VAULT_MASTER_KEY`).
4. Domainleri atayıp **Deploy** edin:
   - `web-panel` → `https://panel.sirketiniz.com` (Port `3000`)
   - `backend` → `https://api.sirketiniz.com` (Port `5100`)

## Masaüstü Kurulum Dosyalarını Yayınlama

1. `git tag v1.1.0 && git push --tags` gönderdiğinizde `.github/workflows/release-desktop.yml` otomatik olarak Windows, macOS ve Linux paketlerini derleyip GitHub Releases'e yükler.
2. Oluşan paketleri Coolify'daki `backend` servisinin `/app/releases` klasörüne koyduğunuzda Web Panel'deki **⬇ Ajan İndir** butonundan tek tıkla indirilebilir hale gelir.
