# FinUp Web

Offline-capable web client with **2-way sync** against `https://api.finup.yashchauhan.pro`.

## Setup

```bash
npm install
cp .env.example .env   # VITE_API_URL=https://api.finup.yashchauhan.pro
npm run dev
```

## Sync

- Browser keeps the last cloud snapshot (`base`) plus a queue of pending edits (`ops`); the UI renders `replay(base, ops)`.
- No pending edits: cheap `/sync/me` revision check, pull only if the cloud moved.
- Pending edits: push against our base revision. On `409` the newer cloud snapshot becomes the base, the same ops replay on top and are pushed again, so web and phone edits merge without a "keep which side" prompt.
- Triggers: edit (debounced), socket `sync:updated`, socket reconnect, `online`, tab focus, 60s poll, other tabs (`storage` event).
- Rows are addressed by stable keys (txn `ref`, account/goal `created_at`, budget `category_id`), never by the per-device autoincrement `id`.
