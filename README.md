# Ular Tangga Multiplayer

## Menjalankan lokal
Gunakan Python 3.11+.

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Buka http://127.0.0.1:8000

## Alur
1. Host membuat room dan membagikan kode.
2. Pemain bergabung dengan nama dan karakter unik.
3. Host membuka dashboard lalu memulai permainan.
4. Pemain meminta pertanyaan acak. Jawaban benar membuka dadu.
5. Server mengacak dadu, menerapkan ular/tangga, dan memeriksa kemenangan tepat di petak 100.

## Catatan prototipe
Room disimpan di memori sehingga hilang saat server restart. Sebelum deployment produksi perlu PostgreSQL/Redis, autentikasi host lebih kuat, rate limiting, reconnect, dan tes beban. Leaderboard memerlukan token host dan tidak ditampilkan di halaman pemain.
