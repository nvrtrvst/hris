<?php

use App\Http\Controllers\Auth\PasswordController;
use App\Http\Controllers\ClientErrorController;
use App\Http\Controllers\KpiController;
use App\Http\Controllers\MobileAuthController;
use App\Http\Controllers\MobileController;
use App\Http\Controllers\MobileGajiController;
use App\Http\Controllers\MobileIzinController;
use App\Http\Controllers\MobileKoreksiController;
use App\Http\Controllers\MobilePasswordResetController;
use App\Http\Controllers\MobilePulangCepatController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PengajuanKoreksiController;
use App\Http\Controllers\PengajuanPulangCepatController;
use App\Http\Controllers\PresensiController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\WhatsAppConsentController;
use App\Http\Controllers\PushSubscriptionController;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

// Mobile PWA Routes untuk Pegawai (presensi.nuurulmuttaqiin)
// Route login TANPA middleware guest: web_mobile. Alasan: user yang sesinya
// masih aktif (mis. superadmin yang kena 403 di portal mobile) harus bisa
// membuka halaman login untuk re-login dengan akun lain, tanpa logout.
// Dengan guest, user aktif dipantul ke presensi.dashboard → 403 loop.
Route::get('/login', [MobileAuthController::class, 'create'])
    ->name('presensi.login');
Route::post('/login', [MobileAuthController::class, 'store'])
    ->middleware('throttle:5,1')->name('presensi.login.store');
Route::get('/forgot-password', [MobilePasswordResetController::class, 'create'])
    ->name('presensi.password.request');
Route::post('/forgot-password', [MobilePasswordResetController::class, 'store'])
    ->middleware('throttle:5,1')->name('presensi.password.email');
Route::get('/reset-password/{token}', [MobilePasswordResetController::class, 'edit'])
    ->name('presensi.password.reset');
Route::post('/reset-password', [MobilePasswordResetController::class, 'update'])
    ->middleware('throttle:5,1')->name('presensi.password.store');
// Client error telemetry (ErrorBoundary). Endpoint PUBLIK — user yang sesi-nya
// expired tetap harus bisa kirim laporan error (kalau dibalik auth, justru
// error pertama yang muncul setelah sesi jatuh tidak akan pernah tercatat).
// Payload sudah aman: tidak ada PII (component stack + URL + user_agent saja).
// Throttle 30/menit supaya error loop / device nakal tidak menuhin log.
Route::post('/client-errors', [ClientErrorController::class, 'store'])
    ->middleware('throttle:30,1')->name('presensi.client-errors.store');

Route::post('/logout', [MobileAuthController::class, 'destroy'])
    ->middleware('auth:web_mobile')->name('presensi.logout');

Route::middleware('auth:web_mobile')->group(function () {
    Route::get('/', [MobileController::class, 'dashboard'])->name('presensi.dashboard');
    Route::get('/jadwal', [MobileController::class, 'jadwal'])->name('presensi.jadwal');
    Route::get('/jadwal/kelas', [MobileController::class, 'kelasUnit'])
        ->middleware('throttle:30,1')->name('presensi.jadwal.kelas');
    Route::get('/jadwal/siswa', [MobileController::class, 'siswaKelas'])
        ->middleware('throttle:30,1')->name('presensi.jadwal.siswa');
    Route::get('/riwayat', [MobileController::class, 'riwayat'])->name('presensi.riwayat');
    Route::get('/pengumuman', [MobileController::class, 'pengumuman'])->name('presensi.pengumuman');

    // Gaji Mobile (F1)
    Route::get('/gaji', [MobileGajiController::class, 'index'])->name('presensi.gaji.index');
    Route::get('/gaji/{id}', [MobileGajiController::class, 'show'])->name('presensi.gaji.show');
    Route::get('/kpi', [KpiController::class, 'myKpi'])->middleware('can:view_kpi_self')->name('presensi.kpi');
    Route::post('/kpi/evaluations/{evaluation}/response', [KpiController::class, 'respondToEvaluation'])
        ->whereNumber('evaluation')
        ->middleware(['can:view_kpi_self', 'throttle:30,1'])
        ->name('presensi.kpi.respond');
    Route::get('/kpi', [KpiController::class, 'myKpi'])->middleware('can:view_kpi_self')->name('presensi.kpi');
    Route::post('/kpi/evaluations/{evaluation}/response', [KpiController::class, 'respondToEvaluation'])
        ->whereNumber('evaluation')
        ->middleware(['can:view_kpi_self', 'throttle:30,1'])
        ->name('presensi.kpi.respond');

    // Notifikasi Mobile (F2)
    Route::get('/notifikasi/preview', [NotificationController::class, 'preview'])->middleware('throttle:60,1')->name('presensi.notifikasi.preview');
    Route::get('/notifikasi', [NotificationController::class, 'indexMobile'])->name('presensi.notifikasi.index');
    Route::post('/notifikasi/{id}/read', [NotificationController::class, 'markRead'])->middleware('throttle:60,1')->name('presensi.notifikasi.read');
    Route::post('/notifikasi/read-all', [NotificationController::class, 'markAllRead'])->middleware('throttle:60,1')->name('presensi.notifikasi.read-all');
    Route::post('/notifikasi/{id}/archive', [NotificationController::class, 'archive'])->middleware('throttle:60,1')->name('presensi.notifikasi.archive');
    Route::post('/notifikasi/{id}/restore', [NotificationController::class, 'restore'])->middleware('throttle:60,1')->name('presensi.notifikasi.restore');

    // Rute Izin Mobile — /create SEBELUM /{pengajuan} supaya gak ketangkap wildcard
    Route::get('/izin', [MobileIzinController::class, 'index'])->name('presensi.izin.index');
    Route::get('/izin/create', [MobileIzinController::class, 'create'])->name('presensi.izin.create');
    Route::get('/izin/{pengajuan}', [MobileIzinController::class, 'show'])->name('presensi.izin.show');
    Route::post('/izin', [MobileIzinController::class, 'store'])
        ->middleware('throttle:10,1')->name('presensi.izin.store');
    Route::post('/izin/{pengajuan}/batalkan', [MobileIzinController::class, 'cancel'])
        ->middleware('throttle:10,1')->name('presensi.izin.cancel');
    Route::get('/izin/{pengajuan}/comments', [MobileIzinController::class, 'comments'])
        ->name('presensi.izin.comments');
    Route::post('/izin/{pengajuan}/reply', [MobileIzinController::class, 'reply'])
        ->middleware('throttle:60,1')->name('presensi.izin.reply');

    // Rute Koreksi Presensi Mobile — /create SEBELUM wildcard supaya gak ketangkap
    Route::get('/koreksi', [MobileKoreksiController::class, 'index'])->name('presensi.koreksi.index');
    Route::get('/koreksi/create', [MobileKoreksiController::class, 'create'])->name('presensi.koreksi.create');
    Route::post('/koreksi', [MobileKoreksiController::class, 'store'])
        ->middleware('throttle:10,1')->name('presensi.koreksi.store');
    Route::get('/koreksi/{koreksi}/cetak', [PengajuanKoreksiController::class, 'print'])
        ->name('presensi.koreksi.cetak');

    // Izin Pulang Cepat Mobile — /create SEBELUM wildcard
    Route::get('/pulang-cepat', [MobilePulangCepatController::class, 'index'])->name('presensi.pulang-cepat.index');
    Route::get('/pulang-cepat/create', [MobilePulangCepatController::class, 'create'])->name('presensi.pulang-cepat.create');
    Route::post('/pulang-cepat', [MobilePulangCepatController::class, 'store'])
        ->middleware('throttle:10,1')->name('presensi.pulang-cepat.store');
    Route::get('/pulang-cepat/{id}/cetak', [PengajuanPulangCepatController::class, 'print'])
        ->name('presensi.pulang-cepat.cetak');

    Route::get('/absen', [MobileController::class, 'absen'])->name('presensi.absen');
    Route::post('/absen', [MobileController::class, 'storeAbsen'])
        ->middleware('throttle:10,1') // 10 requests per minute per user
        ->name('presensi.absen.store');
    Route::post('/absen-tetap', [MobileController::class, 'storeAbsenTetap'])
        ->middleware('throttle:10,1')->name('presensi.absen.tetap');
    Route::post('/slide-jadwal', [MobileController::class, 'slideJadwal'])
        ->middleware('throttle:30,1')->name('presensi.absen.slide');

    // Laporan Piket Harian — hanya untuk yang terjadwal piket hari ini
    Route::get('/piket', [MobileController::class, 'piket'])->name('presensi.piket.index');
    Route::get('/piket/riwayat', [MobileController::class, 'piketRiwayat'])->name('presensi.piket.riwayat');
    Route::post('/piket/item', [MobileController::class, 'storePiketItem'])
        ->middleware('throttle:60,1')->name('presensi.piket.item');
    Route::post('/piket/item/hapus', [MobileController::class, 'deletePiketItem'])
        ->middleware('throttle:60,1')->name('presensi.piket.hapus');
    Route::get('/piket/assignment-version', [MobileController::class, 'piketAssignmentVersion'])
        ->middleware('throttle:30,1')->name('presensi.piket.assignment-version');
    Route::post('/piket/absen-siswa', [MobileController::class, 'storeAbsenSiswa'])
        ->middleware('throttle:30,1')->name('presensi.piket.absen-siswa');
    Route::post('/piket/pos', [MobileController::class, 'storePiketPos'])
        ->middleware('throttle:30,1')->name('presensi.piket.pos');
    Route::post('/piket/siswa-terlambat', [MobileController::class, 'storeSiswaTerlambat'])
        ->middleware('throttle:30,1')->name('presensi.piket.siswa-terlambat');
    Route::post('/piket/siswa-terlambat/batch', [MobileController::class, 'storeSiswaTerlambatBatch'])
        ->middleware('throttle:30,1')->name('presensi.piket.siswa-terlambat.batch');
    Route::post('/piket/siswa-terlambat/nihil', [MobileController::class, 'zeroSiswaTerlambat'])
        ->middleware('throttle:30,1')->name('presensi.piket.siswa-terlambat.nihil');
    Route::delete('/piket/siswa-terlambat/{late}', [MobileController::class, 'destroySiswaTerlambat'])
        ->middleware('throttle:30,1')->name('presensi.piket.siswa-terlambat.hapus');
    Route::post('/piket/round/{round}', [MobileController::class, 'storePiketRound'])
        ->middleware('throttle:30,1')->name('presensi.piket.round');
    Route::post('/piket/submit', [MobileController::class, 'submitPiket'])
        ->middleware('throttle:10,1')->name('presensi.piket.submit');

    Route::post('/tugas-luar/{presensi}/bukti', [PresensiController::class, 'storeBuktiTugasLuar'])
        ->middleware('throttle:10,1')->name('presensi.tugas-luar.bukti');

    // Web Push Subscription (notifikasi reminder presensi & status izin)
    Route::post('/push/subscribe', [PushSubscriptionController::class, 'subscribe'])
        ->middleware('throttle:20,1')->name('presensi.push.subscribe');
    Route::post('/push/unsubscribe', [PushSubscriptionController::class, 'unsubscribe'])
        ->middleware('throttle:20,1')->name('presensi.push.unsubscribe');
    Route::get('/push/subscriptions', [PushSubscriptionController::class, 'index'])
        ->middleware('throttle:60,1')->name('presensi.push.subscriptions');
    Route::post('/push/test', [PushSubscriptionController::class, 'test'])
        ->middleware('throttle:5,1')->name('presensi.push.test');

    Route::get('/profile', function (Request $request) {
        $pegawai = $request->user()->pegawai;
        if ($pegawai) {
            $pegawai->load('units', 'jabatans', 'statusRef');
            // Profile.jsx menampilkan sisa_cuti — append eksplisit (P2).
            $pegawai->loadCutiInfo();
        }

        return Inertia::render('Mobile/Profile', [
            'mustVerifyEmail' => $request->user() instanceof MustVerifyEmail,
            'status' => session('status'),
        ]);
    })->name('presensi.profile.edit');
    Route::patch('/profile', [ProfileController::class, 'update'])->middleware('throttle:10,1')->name('presensi.profile.update');
    Route::patch('/profile/data', [ProfileController::class, 'updatePegawaiData'])->middleware('throttle:10,1')->name('presensi.profile.data.update');
    Route::patch('/profile/whatsapp-consent', [WhatsAppConsentController::class, 'update'])->middleware('throttle:10,1')->name('presensi.profile.whatsapp-consent');
    Route::put('/password', [PasswordController::class, 'update'])->middleware('throttle:6,1')->name('presensi.password.update');

    Route::get('/lengkapi-data', [ProfileController::class, 'editPegawai'])->name('presensi.lengkapi-data');
    Route::post('/lengkapi-data', [ProfileController::class, 'updatePegawai'])->middleware('throttle:10,1')->name('presensi.lengkapi-data.store');
});
