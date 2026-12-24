<?php

namespace App\Constants;

/**
 * Konstanta untuk pesan-pesan terkait presensi
 * Terpusat untuk memudahkan maintenance dan lokalization di masa depan
 */
class PresensiMessages
{
    // Geofence Messages
    public const GEOFENCE_OUTSIDE = 'Anda berada di luar jangkauan Unit Sekolah. Jarak Anda: %s meter (Batas: %sm)';

    public const GEOFENCE_INSIDE = 'Dalam radius %s (%sm)';

    public const GEOFENCE_ACCURACY_ZERO = 'Akurasi lokasi 0 meter (dicurigai lokasi palsu / mock GPS). Gunakan GPS asli.';

    public const GEOFENCE_ACCURACY_POOR = 'Akurasi GPS buruk (%sm > batas %sm). Coba dari tempat terbuka.';

    // Presensi Status Messages
    public const ABSEN_MASUK_SUCCESS = 'Absen masuk berhasil dicatat! Jarak: %sm';

    public const ABSEN_KELUAR_SUCCESS = 'Absen keluar berhasil dicatat! Jarak: %sm';

    public const LEMBUR_MASUK_SUCCESS = 'Lembur masuk berhasil dicatat! Jarak: %sm';

    public const LEMBUR_KELUAR_SUCCESS = 'Lembur keluar berhasil dicatat! Jarak: %sm';

    public const LEMBUR_BELUM_WAKTUNYA = 'Mode lembur tersedia setelah jam kerja semua unit. Batas hari ini: %s.';

    public const LEMBUR_JAM_TIDAK_LENGKAP = 'Jam kerja unit belum lengkap. Hubungi admin.';

    public const LEMBUR_UNIT_TUTUP = 'Hari ini semua unit tutup. Lembur tetap bisa dicatat.';

    // Validation Messages
    public const PEMILIH_JADWAL_DULU = 'Pilih jadwal terlebih dahulu.';

    public const PEGAWAI_TIDAK_PUNYA_UNIT = 'Pegawai tidak memiliki unit sekolah.';

    public const SUDAH_ABSEN_MASUK = 'Anda sudah melakukan absen masuk.';

    public const SUDAH_ABSEN_KELUAR = 'Anda sudah melakukan absen keluar.';

    public const BELUM_ABSEN_MASUK = 'Anda belum absen masuk.';

    public const PIKET_TANPA_SLIDE = 'Piket tidak perlu slide. Lakukan presensi kantor, lalu isi checklist Laporan Piket.';

    public const PIKET_KELUAR_TERTAHAN = 'Laporan piket belum terkirim (%s). Selesaikan dan kirim di menu Piket dulu sebelum absen pulang.';

    // Ukuran foto (satu sumber kebenaran agar request & service konsisten)
    // Batas binary (decoded) — dipakai ImageUploadService & job foto.
    public const MAX_FOTO_BYTES = 5 * 1024 * 1024;

    // Batas string base64 untuk validasi request: 4*ceil(binary/3) = 6990508,
    // sehingga base64 yang lolos request pasti ≤ MAX_FOTO_BYTES setelah decode.
    public const MAX_FOTO_BASE64 = 6990508;

    // Label
    public const LABEL_ABSEN = 'Absen';

    public const LABEL_LEMBUR = 'Lembur';

    public const LABEL_MASUK = 'masuk';

    public const LABEL_KELUAR = 'keluar';

    // Anti-spoof
    public const ATTESTATION_MISSING = 'Sesi absen tidak ditemukan. Muat ulang halaman, lalu ambil foto baru.';

    public const ATTESTATION_SESSION_CHANGED = 'Akun atau sesi berubah. Muat ulang halaman, periksa nama akun, lalu ambil foto baru.';

    public const ATTESTATION_EXPIRED = 'Foto sudah lebih dari 10 menit. Ambil foto baru agar waktu presensi akurat.';

    public const ATTESTATION_USED = 'Presensi ini sudah terkirim. Buka Riwayat untuk memastikan, jangan kirim ulang.';

    public const ATTESTATION_INVALID = 'Sesi absen tidak valid. Muat ulang halaman, lalu ambil foto baru.';

    public const ATTESTATION_CAPTURED_BEFORE = 'Waktu foto tidak sesuai sesi. Muat ulang halaman dan ambil foto baru.';

    public const ATTESTATION_CLOCK_AHEAD = 'Jam HP sekitar %s lebih cepat dari server. Aktifkan tanggal dan waktu otomatis, lalu coba lagi.';

    public const ATTESTATION_CLOCK_BEHIND = 'Jam HP sekitar %s lebih lambat dari server. Aktifkan tanggal dan waktu otomatis, lalu coba lagi.';

    // Unit Types
    public const UNIT_LEMBUR = 'lembur';

    public const UNIT_REGULER = 'reguler';

    // Slide jadwal (pegawai tetap): jadwal hanya bisa di-slide dalam rentang
    // [sesi_start, sesi_end + SLIDE_GRACE_MINUTES] — cegah presensi retroaktif.
    public const SLIDE_GRACE_MINUTES = 15;

    // Sesi mengajar: batas gap antar JP dalam satu sesi (menit).
    // JP dengan gap ≤ ini digabung; gap > ini = sesi terpisah.
    public const GAP_SESI_MENIT = 60;

    public const SLIDE_BELUM_DIMULAI = 'Jadwal belum dimulai.';

    public const SLIDE_SUDAH_BERAKHIR = 'Jadwal sudah berakhir. Batas slide: %s.';

    /** Toggle unit wajib_pulang_mengajar: tombol keluar hanya >= sesiEnd - N menit. */
    public const PULANG_BELUM_WAKTUNYA = 'Tombol pulang tersedia pukul %s.';

    // Penugasan
    public const LABEL_TUGAS_LUAR = 'Penugasan';

    public const TUJUAN_REQUIRED = 'Tujuan penugasan wajib diisi.';

    public const TUJUAN_LUAR_RADIUS = 'Penugasan dikecualikan dari cek radius. Pastikan foto & akurasi valid.';

    // Pulang kantor
    public const PULANG_SEBELUM_JAM_KANTOR = 'Anda belum bisa pulang. Jam pulang kantor: %s.';

    /** Slide JP diblokir setelah absen pulang kantor (mis. realisasi izin pulang cepat). */
    public const SUDAH_PULANG_HARI_INI = 'Anda sudah absen pulang hari ini.';

    // Hari non-kerja
    public const HARI_TIDAK_AKTIF = 'Unit ini tidak beroperasi di hari %s.';

    public const LIBUR_NASIONAL = 'Hari ini libur: %s. Presensi dinonaktifkan.';
}
