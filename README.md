# FinUp Web

Offline-capable web client with **2-way sync** against `https://api.finup.yashchauhan.pro`.

## Setup

```bash
npm install
cp .env.example .env   # VITE_API_URL=https://api.finup.yashchauhan.pro
npm run dev
```

## Sync

- Local dataset mirrors the FinUp SQLite backup tables in `localStorage`
- `POST /sync/push` / `GET /sync/pull` with revision-based conflict detection
- On conflict: Keep cloud or Keep this browser (force LWW)
- Socket `sync:updated` + hourly timer for background refresh
