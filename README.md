
# Crypto Futures Scanner — PRO (Server)

> Client + Server (Node.js) • Data asli Binance Futures • UI gelap seperti screenshot • Analisa & money management otomatis • Watermark WA aktif.

## Fitur
- Scan **hingga 500** pair USDT-M (perpetual) berdasarkan **quote volume 24h** lalu ambil **40 terbaik**.
- Hitung indikator **EMA(50/200), RSI(14), MACD(12,26,9), BB(20,2), ATR(14)**.
- Deteksi **LONG / SHORT / WAIT** dengan sistem skor.
- Penjelasan **≥100 kata** untuk setiap coin (otomatis).
- Money management: **Entry, SL, TP1/TP2/TP3** dengan RR default **1:3** dan penyesuaian ke support/resistance swing.
- Timeframe **15m, 30m, 1h, 4h, 1d, 1w** (opsi halaman: 15m, 1h, 4h, 1d, 1w).
- Export hasil **CSV/JSON**, History lokal, link **TradingView** per coin.
- **Watermark**: Create by ZAIN.NET — WA:085231176597 (link klik ke WhatsApp).

## Jalankan Lokal
```bash
# 1) Ekstrak zip
cd binance-pro-server

# 2) Install dependencies
npm install

# 3) Start server
npm run dev
# Akses: http://localhost:8080
```

> Catatan: Server melakukan banyak request ke Binance. Jangan menurunkan concurrency terlalu tinggi agar tidak terkena rate-limit. Default aman: `cc=8`.

## Deploy Cepat
- **Render.com / Railway.app / Fly.io**: buat app Node, upload repo, set port `8080`.
- **VPS**: `pm2 start server.js` lalu pasang Nginx reverse proxy.
- Frontend sudah dibundle di folder `public` dan diserve langsung oleh Express.

## Endpoints
- `GET /api/scan?interval=1h&limit=300&topN=500&take=40&cc=8` → hasil scan (JSON).
- `GET /api/health` → cek status.

## Legal & Disclaimer
- Hanya untuk edukasi. **Selalu verifikasi manual** sebelum entry.
- Tidak ada jaminan profit; risiko ditanggung pengguna.
