# Pesan Pegawai

## Konfigurasi

1. Jalankan migrasi dan `RolePermissionSeeder` untuk permission `send_pegawai_messages`.
2. Konfigurasikan Brevo SMTP lewat `MAIL_MAILER=smtp`, `MAIL_HOST=smtp-relay.brevo.com`, `MAIL_PORT=587`, `MAIL_USERNAME`, `MAIL_PASSWORD`, dan alamat pengirim terverifikasi.
3. Buat API key pada WA Gateway Lite. Isi `GOWA_URL`, `GOWA_API_KEY`, dan `GOWA_DEVICE_ID` di environment HRIS. URL diarahkan ke **wrapper** WA Gateway Lite, bukan container GOWA langsung.
4. Email dikirim langsung dari request, tanpa worker queue. WhatsApp memakai queue default; jalankan queue listener lokal melalui `composer run dev` atau worker produksi. Interval WhatsApp tetap diatur gateway per device (default 30 detik). Jalankan `php artisan schedule:run` tiap menit untuk sinkron status gateway.
5. Deploy ulang wrapper WA Gateway Lite agar `/api/v1/send/media` tersedia. Jangan mengirim pesan nyata untuk uji otomatis.

## Operasi

- Pegawai memberi atau mencabut persetujuan WhatsApp di Profil mobile. Admin dapat mencatat persetujuan yang sudah diperoleh di luar aplikasi, dengan sumbernya, sehingga akun mobile tidak wajib. Tanpa persetujuan, pesan WA dilewati. Email memakai `pegawai.email`; WA memakai `pegawai.no_hp` yang dinormalisasi ke awalan `62`.
- Pratinjau menunjukkan jumlah kontak valid. Server menghitung ulang penerima dan scope unit saat konfirmasi, lalu menyimpan snapshot tujuan sebelum masuk antrean.
- Status `pending`/`sending` = pekerjaan HRIS; `queued` = diterima gateway; `sent` = diterima GOWA, belum membuktikan dibaca; `unknown` = hasil tidak pasti. Jangan kirim ulang `unknown` tanpa pemeriksaan manual.
- Maksimal tiga gambar/PDF, masing-masing 5 MB. Berkas HRIS disimpan privat; gateway menerima byte multipart dan menyimpan sementara di luar webroot. Berkas gateway dihapus setelah hasil akhir `sent` atau `failed`; hasil `unknown` ditahan untuk rekonsiliasi. Berkas HRIS dihapus setelah semua tujuan sukses.
