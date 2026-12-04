<?php

use App\Http\Controllers\AnnouncementController;
use App\Http\Controllers\ApprovalPolicyController;
use App\Http\Controllers\BackupController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DokumenController;
use App\Http\Controllers\EducationReferenceController;
use App\Http\Controllers\HariLiburController;
use App\Http\Controllers\JabatanController;
use App\Http\Controllers\JadwalController;
use App\Http\Controllers\KomponenGajiController;
use App\Http\Controllers\KpiController;
use App\Http\Controllers\LaporanAbsenSiswaController;
use App\Http\Controllers\LaporanController;
use App\Http\Controllers\LaporanKeterlambatanSiswaController;
use App\Http\Controllers\LaporanPengawasanController;
use App\Http\Controllers\LaporanPresensiGuruController;
use App\Http\Controllers\LaporanTindakLanjutController;
use App\Http\Controllers\MataPelajaranController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PayrollPreparationController;
use App\Http\Controllers\PayrollReferenceTypeController;
use App\Http\Controllers\PayrollReferenceValueController;
use App\Http\Controllers\PegawaiController;
use App\Http\Controllers\PegawaiDokumenController;
use App\Http\Controllers\PegawaiKomponenController;
use App\Http\Controllers\PekanUjianController;
use App\Http\Controllers\PengajuanIzinController;
use App\Http\Controllers\PengajuanKoreksiController;
use App\Http\Controllers\PengajuanPulangCepatController;
use App\Http\Controllers\PenggajianController;
use App\Http\Controllers\PiketMonitorController;
use App\Http\Controllers\PiketSettingController;
use App\Http\Controllers\PresensiController;
use App\Http\Controllers\PresensiPayrollReviewController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\RekapTuController;
use App\Http\Controllers\ReminderController;
use App\Http\Controllers\RoleManagementController;
use App\Http\Controllers\SkalaMasaBaktiController;
use App\Http\Controllers\TugasLuarController;
use App\Http\Controllers\UnitSekolahController;
use App\Http\Controllers\UserManagementController;
use App\Http\Controllers\WaliKelasController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return redirect()->route('dashboard');
});

// Rute Desktop (Manajemen & Portal Staff)
Route::get('/dashboard', [DashboardController::class, 'index'])
    ->middleware(['auth:web_admin', 'verified'])
    ->name('dashboard');

Route::get('/dashboard/perbandingan-unit', [DashboardController::class, 'perbandinganUnit'])
    ->middleware(['auth:web_admin', 'verified', 'can:view_all_units'])
    ->name('dashboard.perbandingan-unit');

Route::middleware('auth:web_admin')->group(function () {
    // Rute yang bisa diakses SEMUA user yang login (termasuk Staff)
    Route::get('/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::delete('/profile', [ProfileController::class, 'destroy'])->name('profile.destroy');
    // Update parsial data pegawai dari halaman profil web (diri sendiri).
    Route::patch('/profile/data', [ProfileController::class, 'updatePegawaiData'])->name('profile.data.update');

    Route::get('/lengkapi-data', [ProfileController::class, 'editPegawai'])->name('lengkapi-data');
    Route::post('/lengkapi-data', [ProfileController::class, 'updatePegawai'])->name('lengkapi-data.store');

    // Pegawai — index/show bisa diakses staff, tapi create/edit/delete dikontrol di controller
    // Route statis template/export/import DIDAHULUKAN agar tidak tertelan wildcard {pegawai} (anti-shadowing).
    Route::get('pegawai/template', [PegawaiController::class, 'downloadTemplate'])->name('pegawai.template');
    Route::get('pegawai/export', [PegawaiController::class, 'export'])->name('pegawai.export');
    Route::get('pegawai/export-pdf', [PegawaiController::class, 'exportPdf'])->name('pegawai.export-pdf');
    Route::post('pegawai/import', [PegawaiController::class, 'import'])
        ->middleware('throttle:30,1')
        ->name('pegawai.import');
    Route::resource('pegawai', PegawaiController::class)->middleware('throttle:60,1');

    // Jadwal — index bisa diakses staff (lihat jadwal sendiri)
    Route::get('jadwal', [JadwalController::class, 'index'])->name('jadwal.index');

    // Presensi — index bisa diakses staff (lihat presensi sendiri)
    Route::get('presensi', [PresensiController::class, 'index'])->name('presensi.index');
    Route::get('presensi/laporan-saya/excel', [PresensiController::class, 'exportPersonalPresensiExcel'])
        ->middleware('throttle:10,1')
        ->name('presensi.laporan-saya.excel');
    Route::get('presensi/laporan-saya/pdf', [PresensiController::class, 'exportPersonalPresensiPdf'])
        ->middleware('throttle:10,1')
        ->name('presensi.laporan-saya.pdf');
    Route::get('lembur', [PresensiController::class, 'lemburIndex'])
        ->middleware('can:view_presensi')
        ->name('lembur.index');
    Route::post('absen-siswa/{sesi}/koreksi', [PresensiController::class, 'koreksiAbsenSiswa'])
        ->middleware(['can:view_presensi', 'throttle:30,1'])
        ->name('absen-siswa.koreksi');
    Route::get('absen-siswa/{sesi}/detail', [PresensiController::class, 'detailAbsenSiswa'])
        ->middleware('can:view_presensi')
        ->name('absen-siswa.detail');
    Route::get('absen-siswa', [PresensiController::class, 'absenSiswaRekap'])
        ->middleware('can:view_presensi')
        ->name('absen-siswa.index');
    Route::get('presensi/belum-presensi/pdf', [PresensiController::class, 'exportBelumPresensiPdf'])
        ->middleware('throttle:30,1')
        ->name('presensi.belum-presensi-pdf');
    Route::get('presensi/rekap-pdf', [PresensiController::class, 'exportRekapPresensiPdf'])
        ->middleware('throttle:30,1')
        ->name('presensi.rekap-pdf');

    // Penggajian — index/show bisa diakses staff (lihat slip gaji sendiri)
    Route::get('penggajian', [PenggajianController::class, 'index'])->name('penggajian.index');

    // Notifikasi
    Route::get('notifications', [NotificationController::class, 'index'])->name('notifications.index');
    Route::get('notifications/preview', [NotificationController::class, 'preview'])->middleware('throttle:60,1')->name('notifications.preview');
    Route::post('notifications/read-all', [NotificationController::class, 'markAllRead'])->middleware('throttle:60,1')->name('notifications.read-all');
    Route::post('notifications/{id}/read', [NotificationController::class, 'markRead'])->middleware('throttle:60,1')->name('notifications.read');
    Route::post('notifications/{id}/archive', [NotificationController::class, 'archive'])->middleware('throttle:60,1')->name('notifications.archive');
    Route::post('notifications/{id}/restore', [NotificationController::class, 'restore'])->middleware('throttle:60,1')->name('notifications.restore');

    // ─── Rute Modul (Semua auth, perizinan diurus UI & Controller) ───
    // Pegawai Keuangan Khusus
    Route::get('pegawai/{pegawai}/keuangan', [PegawaiController::class, 'keuangan'])->name('pegawai.keuangan');
    Route::post('pegawai/{pegawai}/keuangan', [PegawaiController::class, 'updateKeuangan'])
        ->middleware('throttle:60,1')
        ->name('pegawai.keuangan.update');

    // Pegawai — NIK plaintext khusus HR/admin (gate view_sensitive_data)
    Route::get('pegawai/{pegawai}/nik-asli', [PegawaiController::class, 'nikAsli'])
        ->middleware('throttle:30,1')
        ->name('pegawai.nik-asli');

    // Pegawai — Username plaintext (akun mobile login, gate view_sensitive_data)
    Route::get('pegawai/{pegawai}/username-asli', [PegawaiController::class, 'usernameAsli'])
        ->middleware('throttle:30,1')
        ->name('pegawai.username-asli');

    // Dokumen pegawai — upload/download/hapus (file private, unduh terproteksi)
    Route::post('pegawai/{pegawai}/dokumen', [PegawaiDokumenController::class, 'store'])
        ->middleware('throttle:30,1')
        ->name('pegawai.dokumen.store');
    Route::get('pegawai/{pegawai}/dokumen/{dokumen}/download', [PegawaiDokumenController::class, 'download'])
        ->name('pegawai.dokumen.download');
    Route::delete('pegawai/{pegawai}/dokumen/{dokumen}', [PegawaiDokumenController::class, 'destroy'])
        ->middleware('throttle:30,1')
        ->name('pegawai.dokumen.destroy');

    // Dokumen yayasan/unit (file private, unduh terproteksi)
    Route::get('dokumen', [DokumenController::class, 'index'])
        ->middleware('can:view_dokumen')
        ->name('dokumen.index');
    Route::post('dokumen', [DokumenController::class, 'store'])
        ->middleware(['can:manage_dokumen', 'throttle:30,1'])
        ->name('dokumen.store');
    Route::put('dokumen/{dokumen}', [DokumenController::class, 'update'])
        ->middleware(['can:manage_dokumen', 'throttle:30,1'])
        ->name('dokumen.update');
    Route::get('dokumen/{dokumen}/download', [DokumenController::class, 'download'])
        ->middleware('can:view_dokumen')
        ->name('dokumen.download');
    Route::delete('dokumen/{dokumen}', [DokumenController::class, 'destroy'])
        ->middleware(['can:manage_dokumen', 'throttle:30,1'])
        ->name('dokumen.destroy');

    // Jadwal — create/store/generate/swap/destroy hanya admin
    Route::get('jadwal/create', [JadwalController::class, 'create'])->name('jadwal.create');
    Route::post('jadwal', [JadwalController::class, 'store'])
        ->middleware('throttle:60,1')
        ->name('jadwal.store');
    Route::get('jadwal/{jadwal}/edit', [JadwalController::class, 'edit'])->name('jadwal.edit');
    Route::put('jadwal/{jadwal}', [JadwalController::class, 'update'])
        ->middleware('throttle:60,1')
        ->name('jadwal.update');
    Route::post('jadwal/generate', [JadwalController::class, 'generate'])
        ->middleware('throttle:30,1')
        ->name('jadwal.generate');
    Route::post('jadwal/swap', [JadwalController::class, 'swap'])
        ->middleware('throttle:30,1')
        ->name('jadwal.swap');
    Route::get('jadwal/swap-candidates', [JadwalController::class, 'swapCandidates'])
        ->middleware('throttle:30,1')
        ->name('jadwal.swap-candidates');
    Route::post('jadwal/swap-hari', [JadwalController::class, 'swapHari'])
        ->middleware('throttle:30,1')
        ->name('jadwal.swap-hari');
    Route::post('jadwal/swap-bulk', [JadwalController::class, 'swapBulk'])
        ->middleware('throttle:30,1')
        ->name('jadwal.swap-bulk');
    Route::post('jadwal/swap-slot', [JadwalController::class, 'swapSlot'])
        ->middleware('throttle:30,1')
        ->name('jadwal.swap-slot');
    Route::delete('jadwal/{jadwal}', [JadwalController::class, 'destroy'])
        ->middleware('throttle:60,1')
        ->name('jadwal.destroy');
    Route::get('jadwal/kelas-by-unit', [JadwalController::class, 'kelasByUnit'])
        ->middleware('throttle:30,1')
        ->name('jadwal.kelas-by-unit');
    Route::get('jadwal/export-pdf', [JadwalController::class, 'exportPdf'])
        ->name('jadwal.export-pdf');
    Route::get('jadwal/template', [JadwalController::class, 'downloadTemplate'])->name('jadwal.template');
    Route::post('jadwal/import', [JadwalController::class, 'importExcel'])->name('jadwal.import');
    Route::post('jadwal/import-pdf', [JadwalController::class, 'importPdf'])
        ->middleware('throttle:10,1')
        ->name('jadwal.import-pdf');

    // Presensi — create/store/update hanya admin
    Route::get('presensi/create', [PresensiController::class, 'create'])->name('presensi.create');
    Route::post('presensi', [PresensiController::class, 'store'])
        ->middleware('throttle:60,1')
        ->name('presensi.store');
    Route::put('presensi/{presensi}', [PresensiController::class, 'update'])
        ->middleware('throttle:60,1')
        ->name('presensi.update');
    Route::get('presensi/{presensi}/koreksi-mode/opsi', [PresensiController::class, 'koreksiModeOpsi'])
        ->middleware('throttle:60,1')
        ->name('presensi.koreksi-mode.opsi');
    Route::post('presensi/{presensi}/koreksi-mode', [PresensiController::class, 'koreksiMode'])
        ->middleware('throttle:30,1')
        ->name('presensi.koreksi-mode');
    Route::post('presensi/{presensi}/approve-lembur', [PresensiController::class, 'approveLembur'])
        ->middleware('throttle:60,1')
        ->name('presensi.approveLembur');
    Route::post('presensi/{presensi}/reject-lembur', [PresensiController::class, 'rejectLembur'])
        ->middleware('throttle:60,1')
        ->name('presensi.rejectLembur');
    Route::post('presensi/{presensi}/approve-tugas-luar', [PresensiController::class, 'approveTugasLuar'])
        ->middleware('throttle:60,1')
        ->name('presensi.approveTugasLuar');
    Route::post('presensi/{presensi}/reject-tugas-luar', [PresensiController::class, 'rejectTugasLuar'])
        ->middleware('throttle:60,1')
        ->name('presensi.rejectTugasLuar');
    Route::post('laporan-piket/{laporan}/validasi', [DashboardController::class, 'validasiPiketEntry'])
        ->middleware('throttle:60,1')
        ->name('laporan-piket.validasi');
    Route::get('presensi/{presensi}/audit', [PresensiController::class, 'audit'])
        ->name('presensi.audit');
    Route::get('presensi/{presensi}/review', [PresensiController::class, 'reviewDetail'])
        ->name('presensi.review');

    // Komponen Gaji Matrix
    Route::get('komponen-gaji/matrix', [PegawaiKomponenController::class, 'matrix'])
        ->middleware('can:manage_payroll')
        ->name('komponen-gaji.matrix');
    Route::post('komponen-gaji/matrix', [PegawaiKomponenController::class, 'updateMatrix'])
        ->middleware(['throttle:60,1', 'can:manage_payroll'])
        ->name('komponen-gaji.matrix.update');

    // Komponen Gaji — hanya route yang method-nya ada di controller (create/show/edit
    // tidak diimplementasikan; UI memakai modal di index). Menghindari GET → 500.
    Route::resource('komponen-gaji', KomponenGajiController::class)->only(['index', 'store', 'update', 'destroy'])->middleware(['throttle:60,1', 'can:manage_payroll']);
    Route::resource('skala-masa-bakti', SkalaMasaBaktiController::class)->only(['index', 'store', 'destroy'])->middleware(['throttle:60,1', 'can:manage_payroll']);
    Route::put('skala-masa-bakti/{skalaMasaBakti}', [SkalaMasaBaktiController::class, 'update'])
        ->middleware(['throttle:60,1', 'can:manage_payroll'])
        ->name('skala-masa-bakti.update');
    Route::get('payroll/preparation', [PayrollPreparationController::class, 'index'])
        ->middleware('can:manage_payroll')->name('payroll-preparation.index');
    Route::post('payroll/preparation', [PayrollPreparationController::class, 'store'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('payroll-preparation.store');
    Route::get('payroll/preparation/worksheet-export', [PayrollPreparationController::class, 'exportWorksheet'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('payroll-preparation.worksheet-export');
    Route::delete('payroll/preparation/{preparation}', [PayrollPreparationController::class, 'destroy'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('payroll-preparation.destroy');
    Route::get('payroll/preparation/{preparation}/export', [PayrollPreparationController::class, 'export'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('payroll-preparation.export');
    Route::get('payroll/education-reference', [EducationReferenceController::class, 'index'])
        ->middleware('can:manage_payroll')->name('education-reference.index');
    Route::put('payroll/education-reference/levels/{educationLevel}', [EducationReferenceController::class, 'updateLevel'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('education-reference.levels.update');
    Route::post('payroll/education-reference/rates', [EducationReferenceController::class, 'storeRate'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('education-reference.rates.store');
    Route::put('payroll/education-reference/rates/{unitEducationRate}', [EducationReferenceController::class, 'updateRate'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])->name('education-reference.rates.update');
    Route::resource('tugas-luar', TugasLuarController::class)->only(['index', 'store', 'destroy'])->middleware(['throttle:60,1', 'can:manage_master_data']);

    // Payroll Reference (lookup_reference komponen gaji)
    Route::resource('payroll/reference-types', PayrollReferenceTypeController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->middleware(['throttle:30,1', 'can:manage_payroll']);
    Route::post('payroll/reference-types/{reference_type}/values', [PayrollReferenceValueController::class, 'store'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])
        ->name('payroll.reference-values.store');
    Route::put('payroll/reference-values/{value}', [PayrollReferenceValueController::class, 'update'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])
        ->name('payroll.reference-values.update');
    Route::delete('payroll/reference-values/{value}', [PayrollReferenceValueController::class, 'destroy'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])
        ->name('payroll.reference-values.destroy');

    // Atur Nominal Spesifik per Pegawai (Manual / Import Excel)
    Route::get('komponen-gaji/{komponen_gaji}/pegawai', [PegawaiKomponenController::class, 'index'])->name('komponen-gaji.pegawai.index');
    Route::post('komponen-gaji/{komponen_gaji}/pegawai/batch', [PegawaiKomponenController::class, 'updateBatch'])
        ->middleware(['throttle:60,1', 'can:manage_payroll'])
        ->name('komponen-gaji.pegawai.batch');
    Route::get('komponen-gaji/{komponen_gaji}/pegawai/template', [PegawaiKomponenController::class, 'downloadTemplate'])
        ->middleware('can:manage_payroll')
        ->name('komponen-gaji.pegawai.template');
    Route::post('komponen-gaji/{komponen_gaji}/pegawai/import', [PegawaiKomponenController::class, 'import'])
        ->middleware(['throttle:30,1', 'can:manage_payroll'])
        ->name('komponen-gaji.pegawai.import');

    // Penggajian — Run Payroll Wizard
    Route::get('penggajian/pemeriksaan-presensi', [PresensiPayrollReviewController::class, 'index'])
        ->name('penggajian.presensi-review');
      Route::get('penggajian/pemeriksaan-presensi/rekap', [PresensiPayrollReviewController::class, 'bulkData'])
          ->middleware('throttle:30,1')->name('penggajian.presensi-review.bulk-data');
      Route::get('penggajian/pemeriksaan-presensi/unduh', [PresensiPayrollReviewController::class, 'download'])
          ->middleware('throttle:30,1')->name('penggajian.presensi-review.download');
      Route::post('penggajian/pemeriksaan-presensi/setujui-batch', [PresensiPayrollReviewController::class, 'approveBatch'])
          ->middleware('throttle:10,1')->name('penggajian.presensi-review.approve-batch');
    Route::get('penggajian/pemeriksaan-presensi/{pegawai}/data', [PresensiPayrollReviewController::class, 'data'])
        ->middleware('throttle:60,1')->name('penggajian.presensi-review.data');
    Route::post('penggajian/pemeriksaan-presensi', [PresensiPayrollReviewController::class, 'store'])
        ->middleware('throttle:60,1')->name('penggajian.presensi-review.store');
    Route::get('penggajian/run', [PenggajianController::class, 'indexRun'])->name('penggajian.run');
    Route::post('penggajian/run/init', [PenggajianController::class, 'createDraft'])
        ->middleware('throttle:30,1')
        ->name('penggajian.run.init');
    Route::get('penggajian/run/draft/{month}/{year}', [PenggajianController::class, 'worksheet'])->name('penggajian.run.worksheet');
    Route::get('penggajian/run/draft/{month}/{year}/data', [PenggajianController::class, 'getWorksheetData'])->name('penggajian.run.worksheet_data');
    Route::post('penggajian/run/draft/{month}/{year}/save', [PenggajianController::class, 'saveWorksheet'])
        ->middleware('throttle:60,1')
        ->name('penggajian.run.worksheet_save');
    Route::post('penggajian/run/draft/{month}/{year}/finalize', [PenggajianController::class, 'finalizeWorksheet'])
        ->middleware('throttle:30,1')
        ->name('penggajian.run.worksheet_finalize');

    Route::delete('penggajian/destroy-period', [PenggajianController::class, 'destroyPeriod'])
        ->middleware('throttle:30,1')
        ->name('penggajian.destroy-period');
    Route::delete('penggajian/{id}', [PenggajianController::class, 'destroy'])
        ->middleware('throttle:60,1')
        ->name('penggajian.destroy');

    // Pengajuan Izin — approve/reject hanya admin
    Route::resource('pengajuan-izin', PengajuanIzinController::class)->only(['index']);
    Route::post('/pengajuan-izin/{id}/approve', [PengajuanIzinController::class, 'approve'])
        ->middleware('throttle:60,1')
        ->name('pengajuan-izin.approve');
    Route::post('/pengajuan-izin/{id}/reject', [PengajuanIzinController::class, 'reject'])
        ->middleware('throttle:60,1')
        ->name('pengajuan-izin.reject');
    Route::get('/pengajuan-izin/{id}/comments', [PengajuanIzinController::class, 'comments'])
        ->name('pengajuan-izin.comments');
    Route::post('/pengajuan-izin/{id}/reply', [PengajuanIzinController::class, 'reply'])
        ->middleware('throttle:60,1')
        ->name('pengajuan-izin.reply');

    // Koreksi Presensi — otorisasi di controller/UI
    Route::get('koreksi-presensi', [PengajuanKoreksiController::class, 'index'])->name('koreksi-presensi.index');
    Route::post('koreksi-presensi/jp', [PengajuanKoreksiController::class, 'koreksiJp'])
        ->middleware(['can:koreksi_presensi', 'throttle:30,1'])
        ->name('koreksi-presensi.koreksi-jp');
    Route::post('/koreksi-presensi/{id}/approve', [PengajuanKoreksiController::class, 'approve'])
        ->middleware('throttle:60,1')
        ->name('koreksi-presensi.approve');
    Route::post('/koreksi-presensi/{id}/reject', [PengajuanKoreksiController::class, 'reject'])
        ->middleware('throttle:60,1')
        ->name('koreksi-presensi.reject');
    Route::get('/koreksi-presensi/{id}/cetak', [PengajuanKoreksiController::class, 'print'])
        ->name('koreksi-presensi.cetak');

    // Izin Pulang Cepat — otorisasi di controller/UI
    Route::get('pulang-cepat', [PengajuanPulangCepatController::class, 'index'])->name('pulang-cepat.index');
    Route::post('/pulang-cepat/{id}/approve', [PengajuanPulangCepatController::class, 'approve'])
        ->middleware('throttle:60,1')
        ->name('pulang-cepat.approve');
    Route::post('/pulang-cepat/{id}/reject', [PengajuanPulangCepatController::class, 'reject'])
        ->middleware('throttle:60,1')
        ->name('pulang-cepat.reject');
    Route::get('/pulang-cepat/{id}/cetak', [PengajuanPulangCepatController::class, 'print'])
        ->name('pulang-cepat.cetak');

    // Laporan
    Route::get('kpi', [KpiController::class, 'index'])->name('kpi.index');
    Route::get('kpi/templates', [KpiController::class, 'templates'])
        ->middleware('can:manage_kpi_templates')
        ->name('kpi.templates.index');
    Route::put('kpi/templates/{template}', [KpiController::class, 'updateTemplate'])
        ->middleware(['can:manage_kpi_templates', 'throttle:30,1'])
        ->name('kpi.templates.update');
    Route::post('kpi/templates/overrides', [KpiController::class, 'createUnitOverride'])
        ->middleware(['can:manage_kpi_templates', 'throttle:30,1'])
        ->name('kpi.templates.override');
    Route::get('kpi/assignments/{assignment}/evaluation', [KpiController::class, 'editEvaluation'])
        ->whereNumber('assignment')
        ->name('kpi.evaluations.edit');
    Route::post('kpi/evaluations', [KpiController::class, 'storeEvaluation'])
        ->middleware(['can:evaluate_kpi', 'throttle:30,1'])
        ->name('kpi.evaluations.store');
    Route::post('kpi/evaluations/{evaluation}/reopen', [KpiController::class, 'reopenEvaluation'])
        ->whereNumber('evaluation')
        ->middleware(['can:manage_kpi_templates', 'throttle:30,1'])
        ->name('kpi.evaluations.reopen');
    Route::post('kpi/evaluations/{evaluation}/response', [KpiController::class, 'respondToEvaluation'])
        ->middleware(['can:view_kpi_self', 'throttle:30,1'])
        ->name('kpi.evaluations.respond');
    Route::get('laporan', [LaporanController::class, 'index'])->name('laporan.index');
    Route::middleware('can:view_presensi')->group(function () {
        Route::get('laporan/rekap-tu', [RekapTuController::class, 'index'])->name('laporan.rekap-tu');
        Route::get('laporan/rekap-tu/preview', [RekapTuController::class, 'preview'])->name('laporan.rekap-tu.preview');
        Route::get('laporan/rekap-tu/excel', [RekapTuController::class, 'excel'])->name('laporan.rekap-tu.excel');
    });
    Route::get('laporan/preview', [LaporanController::class, 'preview'])->name('laporan.preview');
    Route::get('laporan/presensi', [LaporanController::class, 'exportPresensi'])->name('laporan.presensi');
    Route::get('laporan/penggajian', [LaporanController::class, 'exportPenggajian'])->name('laporan.penggajian');
    Route::get('laporan/lemburan', [LaporanController::class, 'exportLemburan'])->name('laporan.lemburan');

    Route::get('laporan/rekap-mengajar', [LaporanController::class, 'exportRekapMengajar'])->name('laporan.rekap-mengajar');
    Route::get('laporan/rekap-kehadiran', [LaporanController::class, 'exportRekapKehadiran'])->name('laporan.rekap-kehadiran');
    Route::get('laporan/rekap-kehadiran-harian', [LaporanController::class, 'exportRekapKehadiranHarian'])->name('laporan.rekap-kehadiran-harian');
    Route::get('laporan/detail-harian', [LaporanController::class, 'exportDetailHarian'])->name('laporan.detail-harian');
    Route::get('laporan/mengajar-harian', [LaporanController::class, 'exportMengajarHarian'])->name('laporan.mengajar-harian');
    Route::get('laporan/rekap-detail', [LaporanController::class, 'rekapDetail'])->name('laporan.rekap-detail');
    Route::get('laporan/rekap-mengajar-detail', [LaporanController::class, 'rekapMengajarDetail'])->name('laporan.rekap-mengajar-detail');

    Route::get('laporan/pdf', [LaporanController::class, 'exportPdf'])->name('laporan.pdf');
    Route::get('laporan/piket', [LaporanController::class, 'laporanPiket'])->name('laporan.piket');
    Route::get('laporan/piket/alpa/excel', [LaporanController::class, 'exportKetidakhadiranPiketExcel'])
        ->middleware('throttle:30,1')
        ->name('laporan.piket.alpa.excel');
    Route::get('laporan/piket/alpa/pdf', [LaporanController::class, 'exportKetidakhadiranPiketPdf'])
        ->middleware('throttle:30,1')
        ->name('laporan.piket.alpa.pdf');
    Route::middleware('can:view_presensi')->group(function () {
        Route::get('laporan/presensi-guru', [LaporanPresensiGuruController::class, 'index'])->name('laporan.presensi-guru');
        Route::get('laporan/presensi-guru/preview', [LaporanPresensiGuruController::class, 'preview'])->name('laporan.presensi-guru.preview');
        Route::get('laporan/presensi-guru/pdf', [LaporanPresensiGuruController::class, 'pdf'])
            ->middleware('throttle:30,1')
            ->name('laporan.presensi-guru.pdf');
        Route::post('laporan/presensi-guru/tugas', [LaporanPresensiGuruController::class, 'updateTugas'])
            ->middleware(['can:manage_tugas_piket', 'throttle:30,1'])
            ->name('laporan.presensi-guru.tugas');

        Route::post('laporan/pengawasan/tindak-lanjut', [LaporanTindakLanjutController::class, 'store'])->middleware('throttle:30,1')->name('laporan.pengawasan.tindak-lanjut');
        Route::get('laporan/pengawasan', [LaporanPengawasanController::class, 'index'])->name('laporan.pengawasan');
        Route::get('laporan/pengawasan/preview', [LaporanPengawasanController::class, 'preview'])->name('laporan.pengawasan.preview');
        Route::get('laporan/pengawasan/pdf', [LaporanPengawasanController::class, 'pdf'])
            ->middleware('throttle:30,1')
            ->name('laporan.pengawasan.pdf');
        Route::get('laporan/pengawasan/excel', [LaporanPengawasanController::class, 'excel'])
            ->middleware('throttle:30,1')
            ->name('laporan.pengawasan.excel');
    });
    Route::get('laporan/keterlambatan-siswa', [LaporanKeterlambatanSiswaController::class, 'index'])->name('laporan.keterlambatan-siswa');
    Route::get('laporan/keterlambatan-siswa/export', [LaporanKeterlambatanSiswaController::class, 'exportExcel'])->name('laporan.keterlambatan-siswa.export');
    Route::get('laporan/keterlambatan-siswa/pdf', [LaporanKeterlambatanSiswaController::class, 'exportPdf'])->name('laporan.keterlambatan-siswa.pdf');
    Route::post('laporan-piket/{laporan}/buat-izin', [LaporanController::class, 'buatIzinPiket'])
        ->middleware(['can:create_izin_from_piket', 'throttle:30,1'])
        ->name('laporan-piket.buat-izin');
    Route::middleware('can:view_absen_siswa')->group(function () {
        Route::get('laporan/absen-siswa', [LaporanAbsenSiswaController::class, 'index'])->name('laporan.absen-siswa');
        Route::get('laporan/absen-siswa/detail', [LaporanAbsenSiswaController::class, 'detail'])->name('laporan.absen-siswa.detail');
        Route::get('laporan/absen-siswa/export', [LaporanAbsenSiswaController::class, 'exportExcel'])->name('laporan.absen-siswa.export');
        Route::get('laporan/absen-siswa/pdf', [LaporanAbsenSiswaController::class, 'exportPdf'])->name('laporan.absen-siswa.pdf');
    });
    Route::post('laporan/piket/{laporan}/unlock', [LaporanController::class, 'unlockPiket'])
        ->middleware(['can:view_presensi', 'throttle:60,1'])
        ->name('laporan.piket.unlock');

    // Piket v2: pengaturan (superadmin) + override pos (kepsek/admin unit).
    Route::get('piket', [PiketMonitorController::class, 'index'])
        ->middleware('can:view_presensi')
        ->name('piket.index');
    Route::get('piket/pengaturan', [PiketSettingController::class, 'index'])
        ->middleware('can:manage_master_data')
        ->name('piket.settings.index');
    Route::post('piket/pengaturan/mode', [PiketSettingController::class, 'toggleMode'])
        ->middleware(['can:manage_master_data', 'throttle:30,1'])
        ->name('piket.settings.mode');
    Route::post('piket/pengaturan/area', [PiketSettingController::class, 'saveArea'])
        ->middleware(['can:manage_master_data', 'throttle:60,1'])
        ->name('piket.settings.area');
    Route::post('piket/pengaturan/kelas', [PiketSettingController::class, 'saveKelas'])
        ->middleware(['can:manage_master_data', 'throttle:60,1'])
        ->name('piket.settings.kelas');
    Route::post('piket/pengaturan/pos', [PiketSettingController::class, 'savePos'])
        ->middleware(['can:manage_master_data', 'throttle:60,1'])
        ->name('piket.settings.pos');
    Route::post('piket/pengaturan/item', [PiketSettingController::class, 'saveItem'])
        ->middleware(['can:manage_master_data', 'throttle:60,1'])
        ->name('piket.settings.item');
    Route::post('piket/pengaturan/penugasan', [PiketSettingController::class, 'savePenugasan'])
        ->middleware(['can:manage_master_data', 'throttle:60,1'])
        ->name('piket.settings.penugasan');
    Route::delete('piket/pengaturan/penugasan/{penugasan}', [PiketSettingController::class, 'hapusPenugasan'])
        ->middleware('can:manage_master_data')
        ->name('piket.settings.penugasan.hapus');
    Route::post('piket/round/{round}/buka', [PiketSettingController::class, 'waiveRound'])
        ->middleware('throttle:60,1')
        ->name('piket.round.buka');
    Route::post('piket/sesi/{sesi}/pos/{pos}/layani', [PiketSettingController::class, 'servePos'])
        ->middleware('throttle:60,1')
        ->name('piket.sesi.pos.layani');
    Route::post('piket/sesi/{sesi}/pos/{pos}/nonaktif', [PiketSettingController::class, 'disablePos'])
        ->middleware('throttle:60,1')
        ->name('piket.sesi.pos.nonaktif');
    // Laporan KCD (daftar hadir bulanan untuk sertifikasi KCD)
    Route::middleware('can:view_laporan_kcd')->group(function () {
        Route::get('laporan/kcd', [LaporanController::class, 'kcdIndex'])->name('laporan.kcd');
        Route::get('laporan/kcd/preview', [LaporanController::class, 'kcdPreview'])->name('laporan.kcd.preview');
        Route::get('laporan/kcd/pdf', [LaporanController::class, 'kcdPdf'])
            ->middleware('throttle:30,1')
            ->name('laporan.kcd.pdf');
    });

    // Rute slip gaji ditempatkan setelah rute admin agar tidak tabrakan dengan /penggajian/run.
    // whereNumber: cegah shadowing — '/penggajian/export-bank' tidak boleh masuk ke {id}.
    Route::get('penggajian/{id}', [PenggajianController::class, 'show'])->whereNumber('id')->name('penggajian.show');

    Route::middleware('can:manage_users')->group(function () {
        Route::get('/users', [UserManagementController::class, 'index'])->name('users.index');
        Route::get('/users/create', [UserManagementController::class, 'create'])->name('users.create');
        Route::post('/users', [UserManagementController::class, 'store'])
            ->middleware('throttle:60,1')
            ->name('users.store');
        Route::get('/users/{user}/edit', [UserManagementController::class, 'edit'])->name('users.edit');
        Route::put('/users/{user}', [UserManagementController::class, 'update'])
            ->middleware('throttle:60,1')
            ->name('users.update');
    });

    // Pengumuman yayasan (admin unit scope di controller)
    Route::get('pengumuman', [AnnouncementController::class, 'index'])->name('pengumuman.index');
    Route::post('pengumuman', [AnnouncementController::class, 'store'])->middleware('throttle:30,1')->name('pengumuman.store');
    Route::put('pengumuman/{announcement}', [AnnouncementController::class, 'update'])->middleware('throttle:30,1')->name('pengumuman.update');
    Route::delete('pengumuman/{announcement}', [AnnouncementController::class, 'destroy'])->middleware('throttle:30,1')->name('pengumuman.destroy');

    Route::resource('roles', RoleManagementController::class)
        ->except(['show'])
        ->middleware(['can:manage_roles', 'throttle:60,1']);

    // PDF slip gaji + export bank (F3)
    Route::get('penggajian/{id}/pdf', [PenggajianController::class, 'pdf'])->whereNumber('id')->name('penggajian.pdf');
    Route::get('penggajian/export-bank', [PenggajianController::class, 'exportBank'])
        ->middleware(['throttle:10,1', 'can:view_sensitive_data'])
        ->name('penggajian.export-bank');

    // Pengaturan Master (Superadmin)
    Route::middleware('can:manage_master_data')->group(function () {
        Route::get('backup', [BackupController::class, 'index'])->name('backup.index');
        Route::get('backup/download', [BackupController::class, 'download'])
            ->middleware('throttle:10,1')
            ->name('backup.download');
        Route::resource('mata-pelajaran', MataPelajaranController::class)->only(['index', 'store', 'update', 'destroy'])->middleware('throttle:60,1');
        Route::resource('jabatan', JabatanController::class)->except(['show', 'create', 'edit'])->middleware('throttle:60,1');
        Route::resource('hari-libur', HariLiburController::class)->except(['show', 'create', 'edit'])->middleware('throttle:60,1');
        Route::resource('pekan-ujian', PekanUjianController::class)
            ->only(['index', 'store', 'update', 'destroy'])
            ->middleware(['throttle:60,1', 'can:view_jadwal']);
        Route::post('hari-libur/import', [HariLiburController::class, 'importLokal'])
            ->middleware('throttle:10,1')
            ->name('hari-libur.import');
        Route::post('hari-libur/sync-api', [HariLiburController::class, 'syncApi'])
            ->middleware('throttle:10,1')
            ->name('hari-libur.sync-api');
        // Unit Sekolah
        Route::resource('unit-sekolah', UnitSekolahController::class)->only(['index', 'create', 'store', 'edit', 'update'])->middleware('throttle:60,1');
        Route::post('unit-sekolah/{unit_sekolah}/lokasi', [UnitSekolahController::class, 'storeLokasi'])->name('unit-sekolah.store-lokasi')->middleware('throttle:30,1');
        Route::put('unit-sekolah/{unit_sekolah}/lokasi/{lokasi}', [UnitSekolahController::class, 'updateLokasi'])->name('unit-sekolah.update-lokasi')->middleware('throttle:30,1');
        Route::delete('unit-sekolah/{unit_sekolah}/lokasi/{lokasi}', [UnitSekolahController::class, 'destroyLokasi'])->name('unit-sekolah.destroy-lokasi')->middleware('throttle:30,1');
        Route::post('unit-sekolah/{unit_sekolah}/presensi-mode', [UnitSekolahController::class, 'storePresensiMode'])->name('unit-sekolah.store-presensi-mode')->middleware('throttle:30,1');
        Route::put('unit-sekolah/{unit_sekolah}/presensi-mode/{presensi_mode_history}', [UnitSekolahController::class, 'updatePresensiMode'])->name('unit-sekolah.update-presensi-mode')->middleware('throttle:30,1');
        Route::delete('unit-sekolah/{unit_sekolah}/presensi-mode/{presensi_mode_history}', [UnitSekolahController::class, 'destroyPresensiMode'])->name('unit-sekolah.destroy-presensi-mode')->middleware('throttle:30,1');

        // Aturan persetujuan: jumlah tahap, ambang cuti, batas waktu.
        Route::get('pengaturan/persetujuan', [ApprovalPolicyController::class, 'index'])->name('approval-policies.index');
        Route::put('pengaturan/persetujuan', [ApprovalPolicyController::class, 'update'])
            ->middleware('throttle:30,1')
            ->name('approval-policies.update');

        Route::get('pengaturan/wali-kelas', [WaliKelasController::class, 'index'])
            ->name('wali-kelas.index');
        Route::post('pengaturan/wali-kelas', [WaliKelasController::class, 'store'])
            ->middleware('throttle:30,1')
            ->name('wali-kelas.store');
        Route::delete('pengaturan/wali-kelas/{mapping}', [WaliKelasController::class, 'nonaktifkan'])
            ->middleware('throttle:30,1')
            ->name('wali-kelas.nonaktifkan');

    });

    // Reminder Management — superadmin + admin_unit + pimpinan
    Route::middleware('can:manage_reminders')->group(function () {
        Route::get('reminders', [ReminderController::class, 'index'])->name('reminders.index');
        Route::post('reminders', [ReminderController::class, 'store'])
            ->middleware('throttle:30,1')->name('reminders.store');
        Route::put('reminders/{reminder}', [ReminderController::class, 'update'])
            ->middleware('throttle:30,1')->name('reminders.update');
        Route::delete('reminders/{reminder}', [ReminderController::class, 'destroy'])
            ->middleware('throttle:30,1')->name('reminders.destroy');
        Route::post('reminders/{reminder}/send', [ReminderController::class, 'sendNow'])
            ->middleware('throttle:10,1')->name('reminders.send');
        Route::post('reminders/{reminder}/revoke', [ReminderController::class, 'revoke'])
            ->middleware('throttle:10,1')->name('reminders.revoke');
    });
});

require __DIR__.'/auth.php';
