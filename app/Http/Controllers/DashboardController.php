<?php

namespace App\Http\Controllers;

use App\Exports\LaporanRekapKehadiranExport;
use App\Helpers\HariHelper;
use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Models\Announcement;
use App\Models\HariLibur;
use App\Models\Jadwal;
use App\Models\KomponenGaji;
use App\Models\LaporanPiket;
use App\Models\LaporanTindakLanjut;
use App\Models\Pegawai;
use App\Models\PengajuanIzin;
use App\Models\PengajuanKoreksi;
use App\Models\Penggajian;
use App\Models\Presensi;
use App\Models\StatusKepegawaian;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\JpCalculator;
use App\Services\KepalaSekolahSnapshotService;
use App\Services\PiketService;
use App\Services\TugasVerifikasiService;
use App\Support\HariKerja;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class DashboardController extends Controller
{
    use ScopesPimpinan;

    public function perbandinganUnit(Request $request)
    {
        $user = auth()->user();
        if (! $user->can('view_all_units')) {
            abort(403, 'Akses ditolak.');
        }

        $period = $request->input('period', 'this_month');
        $startDate = $request->input('start_date');
        $endDate = $request->input('end_date');

        if ($period === 'custom' && $startDate && $endDate) {
            // use provided dates
        } elseif ($period === 'last_month') {
            $startDate = Carbon::now('Asia/Jakarta')->subMonth()->startOfMonth()->format('Y-m-d');
            $endDate = Carbon::now('Asia/Jakarta')->subMonth()->endOfMonth()->format('Y-m-d');
        } else {
            $startDate = Carbon::now('Asia/Jakarta')->startOfMonth()->format('Y-m-d');
            $endDate = Carbon::now('Asia/Jakarta')->endOfMonth()->format('Y-m-d');
        }

        $cacheKey = "dashboard:perbandingan-unit:{$startDate}:{$endDate}";
        $data = Cache::remember($cacheKey, now()->addMinutes(5), function () use ($startDate, $endDate) {
            $units = UnitSekolah::pluck('nama', 'id');

            $stats = Presensi::selectRaw('
                unit_sekolah_id,
                COUNT(*) as total,
                SUM(CASE WHEN status = "hadir" THEN 1 ELSE 0 END) as total_hadir,
                SUM(CASE WHEN status = "telat" THEN 1 ELSE 0 END) as total_telat,
                SUM(CASE WHEN status = "sakit" THEN 1 ELSE 0 END) as total_sakit,
                SUM(CASE WHEN status = "izin" THEN 1 ELSE 0 END) as total_izin,
                SUM(CASE WHEN status = "cuti" THEN 1 ELSE 0 END) as total_cuti,
                SUM(CASE WHEN status = "alpa" THEN 1 ELSE 0 END) as total_alpa
            ')
                ->whereBetween('tanggal', [$startDate, $endDate])
                ->where('is_lembur', '!=', true)
                ->groupBy('unit_sekolah_id')
                ->get();

            $results = [];
            foreach ($stats as $row) {
                $totalHadirTelat = $row->total_hadir + $row->total_telat;
                $results[] = [
                    'unit_id' => $row->unit_sekolah_id,
                    'unit_nama' => $units[$row->unit_sekolah_id] ?? 'Unknown',
                    'total' => (int) $row->total,
                    'total_hadir' => (int) $row->total_hadir,
                    'total_telat' => (int) $row->total_telat,
                    'total_sakit' => (int) $row->total_sakit,
                    'total_izin' => (int) $row->total_izin,
                    'total_cuti' => (int) $row->total_cuti,
                    'total_alpa' => (int) $row->total_alpa,
                    'kehadiran_persen' => $row->total > 0 ? round(($totalHadirTelat / $row->total) * 100, 1) : 0,
                ];
            }

            // Include units without data
            $withData = collect($results)->pluck('unit_id')->toArray();
            foreach ($units as $unitId => $unitNama) {
                if (! in_array($unitId, $withData)) {
                    $results[] = [
                        'unit_id' => $unitId,
                        'unit_nama' => $unitNama,
                        'total' => 0,
                        'total_hadir' => 0,
                        'total_telat' => 0,
                        'total_sakit' => 0,
                        'total_izin' => 0,
                        'total_cuti' => 0,
                        'total_alpa' => 0,
                        'kehadiran_persen' => 0,
                    ];
                }
            }

            usort($results, fn ($a, $b) => $a['kehadiran_persen'] <=> $b['kehadiran_persen']);

            return $results;
        });

        return inertia('PerbandinganUnit', [
            'units' => $data,
            'filter' => [
                'period' => $period,
                'start_date' => $startDate,
                'end_date' => $endDate,
            ],
        ]);
    }

    public function index(Request $request)
    {
        $user = auth()->user();

        $isKepalaSekolah = $user->can('view_dashboard')
            && $this->isPimpinanReadOnly($user)
            && $this->isKepsek($user);

        $roleType = 'Staff';
        if ($isKepalaSekolah) {
            $roleType = 'Kepala Sekolah';
        } elseif ($user->can('view_dashboard')) {
            $roleType = 'Admin'; // Any admin module view (superadmin / admin unit)
        }

        // Filter unit (superadmin saja; admin unit sudah ter-scope ke unitnya).
        $unitId = null;
        if ($roleType === 'Admin' && $user->can('view_all_units') && $request->filled('unit_id')) {
            $validatedUnit = $request->validate(['unit_id' => 'nullable|exists:unit_sekolah,id']);
            $unitId = $validatedUnit['unit_id'] ?? null;
        }

        if ($roleType === 'Staff') {
            $pegawai = Pegawai::with(['units.presensiModeHistories', 'jabatans', 'mapels', 'jadwals'])
                ->where('user_id', $user->id)
                ->first();

            $hadirBulanIni = 0;
            $jadwalBulanIni = 0;

            if ($pegawai) {
                $hadirBulanIni = Presensi::where('pegawai_id', $pegawai->id)
                    ->whereBetween('tanggal', [
                        Carbon::now('Asia/Jakarta')->startOfMonth()->format('Y-m-d'),
                        Carbon::now('Asia/Jakarta')->endOfMonth()->format('Y-m-d'),
                    ])
                    ->whereIn('status', ['hadir', 'telat'])
                    ->count();

                $startBulan = Carbon::now('Asia/Jakarta')->startOfMonth();
                $endBulan = Carbon::now('Asia/Jakarta')->endOfMonth();
                $today = Carbon::today('Asia/Jakarta');
                $endKehadiran = $today->gt($endBulan) ? $endBulan->copy() : $today->copy();
                $unitIds = $pegawai->units?->pluck('id')->filter()->unique()->toArray() ?? [];
                $holidayCount = HariLibur::whereBetween('tanggal', [$startBulan->toDateString(), $endKehadiran->toDateString()])
                    ->where(function ($q) use ($unitIds) {
                        $q->whereNull('unit_sekolah_id');
                        if ($unitIds) {
                            $q->orWhereIn('unit_sekolah_id', $unitIds);
                        }
                    })->get(['tanggal'])
                    ->filter(fn ($h) => ! in_array((int) Carbon::parse($h->tanggal)->dayOfWeek, [Carbon::SATURDAY, Carbon::SUNDAY]))
                    ->count();
                $jadwalBulanIni = $this->selfServiceWorkingDays($pegawai, $startBulan, $endKehadiran, $unitIds);
            }

            return inertia('DashboardSelfService', [
                'stats' => [
                    'hadir_bulan_ini' => $hadirBulanIni,
                    'jadwal_bulan_ini' => $jadwalBulanIni,
                ],
            ]);
        }

        // Logic for Admin / HR / Unit Dashboard
        //
        // Data dipisah jadi dua kelompok:
        //  - Cached (5 menit): jumlah pegawai/unit, estimasi payroll, kontrak berakhir,
        //    pengajuan pending - jarang berubah, mahal dihitung.
        //  - Live (per request): kehadiran hari ini, jadwal, presensi, trend - harus segar
        //    karena dashboard admin di-polling tiap 60 detik dari browser.
        $today = Carbon::today('Asia/Jakarta');

        // Pimpinan: Kepsek scope by unit, lainnya scope by bawahan langsung.
        $bawahanIds = null;
        $kepsekUnitId = null;
        if ($isKepalaSekolah) {
            $kepsekUnitId = $user->unit_sekolah_id
                ?? $user->pegawai?->units->first()?->id;
            $bawahanIds = $kepsekUnitId
                ? Pegawai::whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $kepsekUnitId))->pluck('id')->toArray()
                : [];
        } elseif ($this->isPimpinanReadOnly($user)) {
            $userPegawaiId = $user->pegawai?->id;
            $bawahanIds = $userPegawaiId
                ? Pegawai::where('atasan_langsung_id', $userPegawaiId)->pluck('id')->toArray()
                : [];
        }

        $dashboardUnitId = $unitId;
        if ($dashboardUnitId === null && ! $user->can('view_all_units') && $bawahanIds === null) {
            $pegawaiUnits = $user->pegawai?->units;
            $dashboardUnitId = $user->unit_sekolah_id
                ?? $pegawaiUnits?->first(fn ($unit) => (bool) $unit->pivot?->is_primary)?->id
                ?? $pegawaiUnits?->first()?->id;
        }
        $isPayrollOperator = $user->isPayrollOperator();
        $isApprover = $user->isApprover();
        $canViewPayroll = $user->can('view_payroll') || $isPayrollOperator;
        $canViewDashboardPegawai = $user->can('view_pegawai');
        $canSeeIzinQueue = $user->can('view_izin') || $isApprover;
        $canViewDashboardPresensi = $user->can('view_presensi');
        $canViewDashboardJadwal = $user->can('view_jadwal');
        $canViewDashboardPiket = $user->can('view_piket') || $canViewDashboardPresensi;

        $cached = $this->adminCachedStats($user, $dashboardUnitId, $bawahanIds, $canViewPayroll, $isPayrollOperator, $canSeeIzinQueue);
        $live = $this->adminLiveData($user, $today, $dashboardUnitId, $bawahanIds);
        $bebanJp = $canViewDashboardJadwal
            ? $this->bebanMengajarMingguan($dashboardUnitId, $bawahanIds)
            : ['total_mengajar' => 0, 'over_target' => 0, 'target' => JpCalculator::TARGET_JP_MINGGU];
        $queueUnitIds = $user->can('view_all_units')
            ? ($unitId ? [$unitId] : null)
            : ($bawahanIds !== null
                ? Pegawai::whereIn('id', $bawahanIds)->with('units:id')->get()->pluck('units')->flatten()->pluck('id')->unique()->values()->all()
                : ($dashboardUnitId ? [$dashboardUnitId] : []));
        $queue = [
            'izin' => $canSeeIzinQueue ? $cached['pengajuanPending'] : 0,
            'koreksi' => $canSeeIzinQueue ? PengajuanKoreksi::where('status', 'pending')
                ->when($bawahanIds !== null, fn ($q) => $q->whereIn('pegawai_id', $bawahanIds))
                ->when($bawahanIds === null && $queueUnitIds !== null, fn ($q) => $q->whereHas('pegawai.units', fn ($unit) => $unit->whereIn('unit_sekolah.id', $queueUnitIds)))->count() : 0,
            'lembur' => $user->can('view_presensi') ? Presensi::where('is_lembur', true)->where('lembur_status', 'pending')
                ->when($bawahanIds !== null, fn ($q) => $q->whereIn('pegawai_id', $bawahanIds))
                ->when($bawahanIds === null && $queueUnitIds !== null, fn ($q) => $q->whereIn('unit_sekolah_id', $queueUnitIds))->count() : 0,
            'tindak_lanjut' => $user->can('view_presensi') ? LaporanTindakLanjut::where('status', '!=', 'selesai')
                ->when($queueUnitIds !== null, fn ($q) => $q->whereIn('unit_sekolah_id', $queueUnitIds))->count() : 0,
        ];

        $kepsekSnapshot = null;
        $kepsekUnitNama = null;
        if ($isKepalaSekolah) {
            $kepsekUnitNama = $kepsekUnitId ? UnitSekolah::whereKey($kepsekUnitId)->value('nama') : null;
            $kepsekSnapshot = app(KepalaSekolahSnapshotService::class)->build(
                $user,
                $live,
                $cached,
                $kepsekUnitId,
                $kepsekUnitNama,
                $today,
                $user->can('view_absen_siswa'),
            );
        }

        // Polling hanya butuh kartu live; lewati unit dan pengumuman.
        if ($this->wantsDashboardLiveOnly($request)) {
            if ($isKepalaSekolah) {
                return inertia('Dashboard', [
                    'roleType' => $roleType,
                    'kepsekDaily' => $kepsekSnapshot,
                ]);
            }

            return inertia('Dashboard', [
                'stats' => $this->dashboardStats($cached, $live, $bebanJp, $canViewPayroll, $canViewDashboardPresensi, $canViewDashboardJadwal, $canViewDashboardPegawai, $canSeeIzinQueue),
                'trends' => $canViewDashboardPresensi ? $live['attendanceTrend'] : [],
                'jadwalHariIni' => $canViewDashboardJadwal ? $live['jadwalHariIni'] : [],
                'presensiHariIni' => $canViewDashboardPresensi ? $live['presensiHariIni'] : [],
                'kelasKosongMengajar' => $canViewDashboardPresensi ? $live['kelasKosongMengajar'] : [],
                'kelasKosongSummary' => $canViewDashboardPresensi ? $live['kelasKosongSummary'] : [],
                'kelasKosongPiket' => $canViewDashboardPiket ? $live['kelasKosongPiket'] : [],
                'piketHariIni' => $canViewDashboardPiket ? $live['piketHariIni'] : [],
            ]);
        }

        // Daftar unit untuk dropdown filter (superadmin), + unit aktif saat ini.
        $units = $user->can('view_all_units') ? UnitSekolah::orderBy('nama')->get(['id', 'nama', 'singkatan']) : collect();
        $selectedUnit = $unitId ? UnitSekolah::find($unitId) : null;

        // Pengumuman terbaru (5) - admin unit hanya melihat umum + unitnya.
        $announcementQuery = Announcement::with('unitSekolah:id,nama')
            ->orderByDesc('is_pinned')
            ->orderByDesc('published_at');
        if (! $user->can('view_all_units')) {
            $visibleUnitIds = $bawahanIds !== null
                ? $queueUnitIds
                : array_values(array_filter([$dashboardUnitId]));
            $announcementQuery->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $visibleUnitIds));
        }
        $pengumuman = $announcementQuery->limit(5)->get(['id', 'title', 'unit_sekolah_id', 'is_pinned', 'published_at'])
            ->map(fn ($a) => [
                'id' => $a->id,
                'title' => $a->title,
                'unit_nama' => $a->unitSekolah?->nama,
                'is_pinned' => $a->is_pinned,
                'published_at' => $a->published_at?->toISOString(),
            ]);

        if ($isKepalaSekolah) {
            return inertia('Dashboard', [
                'roleType' => $roleType,
                'kepsekDaily' => $kepsekSnapshot,
                'pengumuman' => $pengumuman,
                'stats' => $this->dashboardStats($cached, $live, $bebanJp, $canViewPayroll, $canViewDashboardPresensi, $canViewDashboardJadwal, $canViewDashboardPegawai, $canSeeIzinQueue),
                'kontrakBerakhir' => $canViewDashboardPegawai ? $cached['kontrakBerakhir'] : [],
            ]);
        }

        return inertia('Dashboard', [
            'roleType' => $roleType,
            'units' => $units,
            'workQueue' => $queue,
            'selectedUnitId' => $unitId,
            'selectedUnitNama' => $selectedUnit?->nama,
            'stats' => $this->dashboardStats($cached, $live, $bebanJp, $canViewPayroll, $canViewDashboardPresensi, $canViewDashboardJadwal, $canViewDashboardPegawai, $canSeeIzinQueue),
            'trends' => $canViewDashboardPresensi ? $live['attendanceTrend'] : [],
            'kontrakBerakhir' => $canViewDashboardPegawai ? $cached['kontrakBerakhir'] : [],
            'jadwalHariIni' => $canViewDashboardJadwal ? $live['jadwalHariIni'] : [],
            'presensiHariIni' => $canViewDashboardPresensi ? $live['presensiHariIni'] : [],
            'kelasKosongMengajar' => $canViewDashboardPresensi ? $live['kelasKosongMengajar'] : [],
            'kelasKosongSummary' => $canViewDashboardPresensi ? $live['kelasKosongSummary'] : [],
            'kelasKosongPiket' => $canViewDashboardPiket ? $live['kelasKosongPiket'] : [],
            'piketHariIni' => $canViewDashboardPiket ? $live['piketHariIni'] : [],
            'pengumuman' => $pengumuman,
        ]);
    }

    private function wantsDashboardLiveOnly(Request $request): bool
    {
        $partial = $request->header('X-Inertia-Partial-Data');
        if (! $partial || $request->header('X-Inertia-Partial-Component') !== 'Dashboard') {
            return false;
        }

        $allowed = [
            'stats', 'trends', 'jadwalHariIni', 'presensiHariIni',
            'kelasKosongMengajar', 'kelasKosongSummary', 'kelasKosongPiket', 'piketHariIni',
            'kepsekDaily',
        ];
        $props = array_values(array_filter(array_map('trim', explode(',', $partial))));

        return $props !== [] && array_diff($props, $allowed) === [];
    }

    private function dashboardStats(
        array $cached,
        array $live,
        array $bebanJp,
        bool $canViewPayroll,
        bool $canViewPresensi,
        bool $canViewJadwal,
        bool $canViewPegawai,
        bool $canSeeIzinQueue,
    ): array {
        return [
            'total_pegawai' => $canViewPegawai ? $cached['totalPegawai'] : null,
            'total_unit' => $canViewPegawai ? $cached['totalUnit'] : null,
            'hadir_hari_ini_count' => $canViewPresensi ? $live['hadirHariIniCount'] : null,
            'hadir_count' => $canViewPresensi ? $live['hadirCount'] : null,
            'telat_count' => $canViewPresensi ? $live['telatCount'] : null,
            'izin_count' => $canViewPresensi ? $live['izinCount'] : null,
            'sakit_count' => $canViewPresensi ? $live['sakitCount'] : null,
            'alpa_count' => $canViewPresensi ? $live['alpaCount'] : null,
            'pegawai_dijadwalkan' => $canViewPresensi ? $live['pegawaiDijadwalkan'] : null,
            'pegawai_total' => $canViewPresensi ? $live['pegawaiTotal'] : null,
            'hadir_percentage' => $canViewPresensi ? $live['hadirPercentage'] : null,
            'pengeluaran_gaji' => $canViewPayroll ? $cached['pengeluaranGaji'] : null,
            'is_estimasi_payroll' => $canViewPayroll ? $cached['isEstimasiPayroll'] : null,
            'kontrak_berakhir_count' => $canViewPegawai ? $cached['kontrakBerakhir_count'] : null,
            'pengajuan_pending' => $canSeeIzinQueue ? $cached['pengajuanPending'] : null,
            'guru_mengajar' => $canViewJadwal ? $bebanJp['total_mengajar'] : null,
            'guru_over_jp' => $canViewJadwal ? $bebanJp['over_target'] : null,
            'target_jp_minggu' => $canViewJadwal ? $bebanJp['target'] : null,
        ];
    }

    /**
     * Beban mengajar mingguan (JP) per guru - metrik anti-kelebihan JP (target 24).
     * Sumber bobot sama dengan rekap mengajar (JpCalculator). Cache 5 menit.
     */
    private function bebanMengajarMingguan(?int $unitId = null, ?array $bawahanIds = null): array
    {
        $cacheKey = 'dashboard:beban:'.($unitId ?? 'all').':'.($bawahanIds === null ? 'all' : md5(implode(',', $bawahanIds)));

        return Cache::remember($cacheKey, now()->addMinutes(5), function () use ($unitId, $bawahanIds) {
            $perGuru = Jadwal::with('unitSekolah:id,durasi_jp')
                ->where('jenis_jadwal', 'mengajar')
                ->when($bawahanIds !== null, fn ($q) => $q->whereIn('pegawai_id', $bawahanIds))
                ->when($unitId, fn ($q) => $q->where('unit_sekolah_id', $unitId))
                ->get(['id', 'pegawai_id', 'unit_sekolah_id', 'jam_mulai', 'jam_selesai'])
                ->groupBy('pegawai_id')
                ->map(fn ($rows) => round($rows->sum(fn ($j) => JpCalculator::weightFromJadwal($j)), 2));

            return [
                'total_mengajar' => $perGuru->count(),
                'over_target' => $perGuru->filter(fn ($jp) => $jp > JpCalculator::TARGET_JP_MINGGU)->count(),
                'target' => JpCalculator::TARGET_JP_MINGGU,
            ];
        });
    }

    /**
     * Data dashboard yang jarang berubah - cache 5 menit per user (+ unit).
     */
    private function adminCachedStats(
        User $user,
        ?int $unitId = null,
        ?array $bawahanIds = null,
        bool $canViewPayroll = false,
        bool $isPayrollOperator = false,
        bool $canSeeIzinQueue = false,
    ): array {
        $bawahanKey = $bawahanIds !== null ? md5(implode(',', $bawahanIds)) : 'none';
        $cacheKey = 'dashboard:admin:'.$user->id.':'.($unitId ?? 'all').':'.$bawahanKey;

        return Cache::remember($cacheKey, now()->addMinutes(5), function () use ($user, $unitId, $bawahanIds, $canViewPayroll, $isPayrollOperator, $canSeeIzinQueue) {
            // 1. Total Pegawai Aktif + Total Unit
            $canViewPegawai = $user->can('view_pegawai');
            $canCountPegawai = $canViewPegawai || $canViewPayroll;

            $pegawaiQuery = Pegawai::where('status_aktif', 'aktif');
            if ($bawahanIds !== null) {
                $pegawaiQuery->whereIn('id', $bawahanIds);
            } elseif ($isPayrollOperator && ! $user->can('view_all_units')) {
                $pegawaiQuery->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $user->payrollUnitIds()));
            } elseif ($unitId) {
                $pegawaiQuery->forUnit($unitId);
            } elseif ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
                $pegawaiQuery->forUnit($user->unit_sekolah_id);
            }
            $totalPegawai = $canCountPegawai ? $pegawaiQuery->count() : 0;
            $totalUnit = ! $canViewPegawai
                ? 0
                : ($bawahanIds !== null
                    ? DB::table('pegawai_unit')->whereIn('pegawai_id', $bawahanIds)->distinct('unit_sekolah_id')->count('unit_sekolah_id')
                    : ($unitId ? 1 : ($user->can('view_all_units') ? UnitSekolah::count() : (int) (bool) $user->unit_sekolah_id)));

            // 3. Estimasi Payroll Bulan Ini
            $currentMonthStr = date('m-Y');

            $penggajianQuery = Penggajian::where('periode_bulan', $currentMonthStr);
            if ($bawahanIds !== null) {
                $penggajianQuery->whereIn('pegawai_id', $bawahanIds);
            } elseif ($isPayrollOperator && ! $user->can('view_all_units')) {
                $penggajianQuery->whereHas('pegawai.units', fn ($q) => $q->whereIn('unit_sekolah.id', $user->payrollUnitIds()));
            } elseif ($unitId) {
                $penggajianQuery->whereHas('pegawai', fn ($q) => $q->forUnit($unitId));
            } elseif ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
                $penggajianQuery->whereHas('pegawai', function ($q) use ($user) {
                    $q->forUnit($user->unit_sekolah_id);
                });
            }
            $pengeluaranGaji = $canViewPayroll ? $penggajianQuery->sum('gaji_bersih') : 0;
            $isEstimasiPayroll = false;

            if ($canViewPayroll && $pengeluaranGaji == 0) {
                $isEstimasiPayroll = true;
                $componentQuery = KomponenGaji::where('jenis', 'fixed');
                if ($isPayrollOperator && ! $user->can('view_all_units')) {
                    $payrollUnitIds = $user->payrollUnitIds();
                    $componentQuery->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $payrollUnitIds));
                } elseif ($unitId) {
                    $componentQuery->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhere('unit_sekolah_id', $unitId));
                }
                $baseSalary = $componentQuery->sum('nilai_default');
                $pengeluaranGaji = $totalPegawai * $baseSalary;
            }

            // 5. Kontrak Berakhir (30 hari ke depan) - status non-tetap (ref table).
            // Visibilitas: superadmin semua (filter unit opsional); selain itu
            // HANYA bawahan langsung (aturan: kontrak hanya untuk atasan,
            // superadmin, dan dirinya sendiri).
            $kontrakQuery = Pegawai::whereIn('status_kepegawaian', StatusKepegawaian::activeKodes())
                ->whereNotIn('status_kepegawaian', StatusKepegawaian::activeTetapKodes())
                ->whereNotNull('tanggal_akhir_kontrak')
                ->where('tanggal_akhir_kontrak', '<=', Carbon::today('Asia/Jakarta')->addDays(30))
                ->with('units');

            if ($canViewPegawai) {
                if ($bawahanIds !== null) {
                    $kontrakQuery->whereIn('id', $bawahanIds);
                } elseif ($user->can('view_all_units') || $user->can('manage_users')) {
                    if ($unitId) {
                        $kontrakQuery->forUnit($unitId);
                    }
                } else {
                    $userPegawaiId = $user->pegawai?->id;
                    if (! $userPegawaiId) {
                        $kontrakQuery->whereRaw('1 = 0');
                    } else {
                        $kontrakQuery->where('atasan_langsung_id', $userPegawaiId);
                    }
                }
                $kontrakBerakhir = $kontrakQuery->get();
            } else {
                $kontrakBerakhir = collect();
            }

            // Map eksplisit (unit_nama/kontrak_berakhir bukan accessor model) + sisa hari
            $kontrakBerakhirArr = $kontrakBerakhir->map(function (Pegawai $p) {
                $unit = $p->units->first(fn ($u) => ! empty($u->pivot->is_primary)) ?? $p->units->first();

                return [
                    'id' => $p->id,
                    'nama_lengkap' => $p->nama_lengkap,
                    'unit_nama' => $unit?->nama ?? $unit?->singkatan ?? '-',
                    'kontrak_berakhir' => Carbon::parse($p->tanggal_akhir_kontrak)->format('d M Y'),
                    'sisa_hari' => Carbon::today('Asia/Jakarta')->diffInDays(Carbon::parse($p->tanggal_akhir_kontrak), false),
                ];
            })->values()->all();

            // 5b. Pengajuan izin/cuti pending (nyata, bukan hardcoded 0)
            $pengajuanQuery = PengajuanIzin::where('status', 'pending');
            if ($bawahanIds !== null) {
                $pengajuanQuery->whereIn('pegawai_id', $bawahanIds);
            } elseif ($unitId) {
                $pengajuanQuery->whereHas('pegawai', fn ($q) => $q->forUnit($unitId));
            } elseif ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
                $pengajuanQuery->whereHas('pegawai', fn ($q) => $q->forUnit($user->unit_sekolah_id));
            }
            $pengajuanPending = $canSeeIzinQueue ? $pengajuanQuery->count() : 0;

            return [
                'totalPegawai' => $totalPegawai,
                'totalUnit' => $totalUnit,
                'pengeluaranGaji' => $pengeluaranGaji,
                'isEstimasiPayroll' => $isEstimasiPayroll,
                'kontrakBerakhir' => $kontrakBerakhirArr,
                'kontrakBerakhir_count' => $kontrakBerakhir->count(),
                'pengajuanPending' => $pengajuanPending,
            ];
        });
    }

    /**
     * Data dashboard yang berubah cepat (kehadiran/jadwal/presensi/trend) -
     * dihitung fresh tiap request agar polling 60 detik menampilkan angka terkini.
     */
    private function adminLiveData(User $user, Carbon $today, ?int $unitId = null, ?array $bawahanIds = null): array
    {
        // 2. Kehadiran Hari Ini (Real vs Jadwal)
        $hariIniIndo = HariHelper::hariIniIndo();
        $scopedUnit = $bawahanIds === null
            ? ($unitId ?? ($user->unit_sekolah_id && ! $user->can('view_all_units') ? $user->unit_sekolah_id : null))
            : null;

        $jadwalQuery = Jadwal::where('hari', $hariIniIndo);
        if ($bawahanIds !== null) {
            $jadwalQuery->whereIn('pegawai_id', $bawahanIds);
        } elseif ($scopedUnit) {
            $jadwalQuery->where('unit_sekolah_id', $scopedUnit);
        }
        $pegawaiDijadwalkan = $jadwalQuery->distinct('pegawai_id')->count('pegawai_id');

        // Total pegawai aktif dalam scope untuk % yang masuk akal (hadir <= total)
        $pegawaiTotalQuery = Pegawai::where('status_aktif', 'aktif');
        if ($bawahanIds !== null) {
            $pegawaiTotalQuery->whereIn('id', $bawahanIds);
        } elseif ($scopedUnit) {
            $pegawaiTotalQuery->forUnit($scopedUnit);
        } elseif ($unitId) {
            $pegawaiTotalQuery->forUnit($unitId);
        }
        $pegawaiTotal = $pegawaiTotalQuery->count();

        // 4. Trend Kehadiran 7 Hari Terakhir
        $hariMap = [
            'Sunday' => 'Minggu',
            'Monday' => 'Senin',
            'Tuesday' => 'Selasa',
            'Wednesday' => 'Rabu',
            'Thursday' => 'Kamis',
            'Friday' => 'Jumat',
            'Saturday' => 'Sabtu',
        ];

        $startDate = Carbon::today('Asia/Jakarta')->subDays(6);
        $endDate = Carbon::today('Asia/Jakarta');

        $trendQuery = Presensi::whereBetween('tanggal', [$startDate->format('Y-m-d'), $endDate->format('Y-m-d')])
            ->whereIn('status', ['hadir', 'telat'])
            ->selectRaw('tanggal, count(DISTINCT pegawai_id) as total')
            ->groupBy('tanggal');

        if ($bawahanIds !== null) {
            $trendQuery->whereIn('pegawai_id', $bawahanIds);
        } elseif ($scopedUnit) {
            $trendQuery->where('unit_sekolah_id', $scopedUnit);
        }

        $trendData = $trendQuery->pluck('total', 'tanggal');

        $attendanceTrend = [];
        for ($i = 6; $i >= 0; $i--) {
            $date = Carbon::today('Asia/Jakarta')->subDays($i);
            $dayName = $hariMap[$date->format('l')];
            $count = $trendData->get($date->format('Y-m-d'), 0);

            $attendanceTrend[] = [
                'day' => $dayName,
                'hadir' => $count,
                'date' => $date->format('d/m'),
            ];
        }

        // 6. Jadwal Hari Ini
        $jadwalHariIniQuery = Jadwal::with([
            'pegawai:id,nama_lengkap',
            'pegawaiMapel.mataPelajaran:id,nama',
            'unitSekolah:id,nama,singkatan,durasi_jp',
        ])
            ->where('hari', $hariIniIndo)
            ->orderBy('jam_mulai');

        if ($bawahanIds !== null) {
            $jadwalHariIniQuery->whereIn('pegawai_id', $bawahanIds);
        } elseif ($scopedUnit) {
            $jadwalHariIniQuery->where('unit_sekolah_id', $scopedUnit);
        }
        // `jp` = bobot JP baris (durasi / durasi_jp unit), sama dengan rekap mengajar.
        $jadwalHariIni = $jadwalHariIniQuery->get()
            ->map(fn (Jadwal $j) => array_merge($j->toArray(), ['jp' => JpCalculator::weightFromJadwal($j)]))
            ->values()
            ->toArray();

        // 7. Presensi Hari Ini
        $presensiQuery = Presensi::with('pegawai:id,nama_lengkap')
            ->where('tanggal', $today->toDateString())
            ->select(['pegawai_id', 'jadwal_id', 'jam_masuk', 'jam_keluar', 'status', 'lokasi_perlu_review', 'is_lembur', 'tipe_presensi', 'is_tugas_luar', 'tugas_luar_id', 'tujuan']);

        if ($bawahanIds !== null) {
            $presensiQuery->whereIn('pegawai_id', $bawahanIds);
        } elseif ($scopedUnit) {
            $presensiQuery->where('unit_sekolah_id', $scopedUnit);
        }
        $presensiHariIni = $presensiQuery->get()
            ->map(function ($p) {
                $p->withoutAppends();
                if ($p->pegawai) {
                    $p->setRelation('pegawai', $p->pegawai->withoutAppends());
                }

                return $p;
            })
            ->toArray();

        // Pakai presensi terakhir per pegawai, sama dengan ringkasan di tabel jadwal.
        $presensiTerakhir = [];
        foreach ($presensiHariIni as $presensi) {
            $pegawaiId = $presensi['pegawai_id'];
            if (! isset($presensiTerakhir[$pegawaiId])
                || ($presensi['jam_masuk'] ?? '') > ($presensiTerakhir[$pegawaiId]['jam_masuk'] ?? '')) {
                $presensiTerakhir[$pegawaiId] = $presensi;
            }
        }
        $statusCounts = collect($presensiTerakhir)->countBy('status');
        $hadirHariIniCount = collect($presensiTerakhir)->whereIn('status', ['hadir', 'telat'])->count();
        $hadirCount = (int) $statusCounts->get('hadir', 0);
        $telatCount = (int) $statusCounts->get('telat', 0);
        $izinCount = (int) $statusCounts->get('izin', 0);
        $sakitCount = (int) $statusCounts->get('sakit', 0);
        $alpaCount = (int) $statusCounts->get('alpa', 0);
        $hadirPercentage = $pegawaiTotal > 0
            ? min(100, round(($hadirHariIniCount / $pegawaiTotal) * 100))
            : 0;

        // Kelas kosong & piket - terpisah mengajar vs piket
        $presensiJadwalIds = Presensi::where('tanggal', $today->toDateString())
            ->whereNotNull('jadwal_id')
            ->where(function ($query) {
                $query->whereNull('tugas_luar_id')
                    ->orWhereNotIn('status', ['hadir', 'telat']);
            })
            ->when($bawahanIds !== null, fn ($q) => $q->whereIn('pegawai_id', $bawahanIds))
            ->when($scopedUnit && $bawahanIds === null, fn ($q) => $q->where('unit_sekolah_id', $scopedUnit))
            ->pluck('jadwal_id')
            ->toArray();
        $penugasanByJadwal = collect($presensiHariIni)
            ->filter(fn ($presensi) => ! empty($presensi['jadwal_id'])
                && ! empty($presensi['tugas_luar_id'])
                && in_array($presensi['status'], ['hadir', 'telat'], true))
            ->keyBy('jadwal_id');
        $baseKelasKosong = Jadwal::with(['pegawai:id,nama_lengkap', 'pegawaiMapel.mataPelajaran:id,nama', 'unitSekolah:id,nama,singkatan,durasi_jp'])
            ->where('hari', $hariIniIndo)->whereNotIn('id', $presensiJadwalIds);
        if ($bawahanIds !== null) {
            $baseKelasKosong->whereIn('pegawai_id', $bawahanIds);
        } elseif ($scopedUnit) {
            $baseKelasKosong->where('unit_sekolah_id', $scopedUnit);
        }
        $kelasKosongMengajarModels = (clone $baseKelasKosong)->where('jenis_jadwal', 'mengajar')->orderBy('jam_mulai')->get();
        $kelasKosongPiket = (clone $baseKelasKosong)->where('jenis_jadwal', 'piket')->orderBy('jam_mulai')->get()->toArray();

        // Status per baris untuk kartu dashboard:
        // - jp          : bobot JP (bukan hitung baris; blok 2 JP dihitung 2)
        // - status_waktu: lewat | berjalan | belum_mulai (jam server, bukan jam perangkat)
        // - guru_hadir  : guru sudah presensi harian hari ini (tinggal catat JP-nya)
        // ponytail: pakai jam_selesai tanpa toleransi slide; cukup untuk triage.
        $nowH = Carbon::now('Asia/Jakarta')->format('H:i:s');
        $hadirHarianIds = collect($presensiHariIni)
            ->whereNull('jadwal_id')
            ->where('is_lembur', false)
            ->whereNotNull('jam_masuk')
            ->pluck('pegawai_id')
            ->flip();
        $kelasKosongMengajar = $kelasKosongMengajarModels->map(function (Jadwal $j) use ($nowH, $hadirHarianIds, $penugasanByJadwal) {
            $penugasan = $penugasanByJadwal->get($j->id);

            return array_merge($j->toArray(), [
                'jp' => JpCalculator::weightFromJadwal($j),
                'status_waktu' => $j->jam_mulai > $nowH ? 'belum_mulai' : ($j->jam_selesai <= $nowH ? 'lewat' : 'berjalan'),
                'guru_hadir' => $hadirHarianIds->has($j->pegawai_id),
                'penugasan' => $penugasan !== null,
                'tujuan_penugasan' => $penugasan['tujuan'] ?? null,
            ]);
        })->values();

        $kelasKosongTanpaPenugasan = $kelasKosongMengajar->where('penugasan', false);
        $kelasKosongPenugasan = $kelasKosongMengajar->where('penugasan', true);
        $jpKosong = round($kelasKosongTanpaPenugasan->sum('jp'), 2);
        $jpPenugasan = round($kelasKosongPenugasan->sum('jp'), 2);

        $kelasKosongSummary = [
            'jp_total' => round(collect($jadwalHariIni)->where('jenis_jadwal', 'mengajar')->sum('jp'), 2),
            'jp_kosong' => $jpKosong,
            'jp_penugasan' => $jpPenugasan,
            'jp_kelas_kosong' => round($jpKosong + $jpPenugasan, 2),
            'jp_lewat' => round($kelasKosongTanpaPenugasan->where('status_waktu', 'lewat')->sum('jp'), 2),
            'jp_berjalan' => round($kelasKosongTanpaPenugasan->where('status_waktu', 'berjalan')->sum('jp'), 2),
            'jp_belum_mulai' => round($kelasKosongTanpaPenugasan->where('status_waktu', 'belum_mulai')->sum('jp'), 2),
            'jp_guru_hadir' => round($kelasKosongTanpaPenugasan->where('guru_hadir', true)->sum('jp'), 2),
            'per_unit' => $kelasKosongMengajar->groupBy('unit_sekolah_id')->map(function ($rows, $unitId) {
                $unit = $rows->first()['unit_sekolah'] ?? [];

                return [
                    'id' => (int) $unitId,
                    'nama' => $unit['nama'] ?? 'Tanpa unit',
                    'singkatan' => $unit['singkatan'] ?? null,
                    'jp' => round($rows->sum('jp'), 2),
                ];
            })->sortByDesc('jp')->values()->all(),
            // Libur hanya level global; libur khusus unit belum ditangani.
            'hari_libur' => HariLibur::whereDate('tanggal', $today->toDateString())->whereNull('unit_sekolah_id')->value('nama'),
        ];
        $kelasKosongMengajar = $kelasKosongMengajar->toArray();

        $piketHariIni = Jadwal::with(['pegawai:id,nama_lengkap', 'pegawaiMapel.mataPelajaran:id,nama', 'unitSekolah:id,nama'])
            ->where('hari', $hariIniIndo)->where('jenis_jadwal', 'piket')
            ->when($bawahanIds !== null, fn ($q) => $q->whereIn('pegawai_id', $bawahanIds))
            ->when($scopedUnit && $bawahanIds === null, fn ($q) => $q->where('unit_sekolah_id', $scopedUnit))
            ->orderBy('jam_mulai')->get()->toArray();

        // Laporan piket hari ini per petugas (badge kelengkapan + flag perlu_cek).
        $laporanMap = LaporanPiket::with(['unitSekolah:id,nama,piket_mode', 'sesi.petugas'])
            ->where('tanggal', $today->toDateString())
            ->whereIn('pegawai_id', collect($piketHariIni)->pluck('pegawai.id')->filter()->unique()->all())
            ->get()
            ->keyBy('pegawai_id');
        foreach ($piketHariIni as &$jp) {
            $lap = $laporanMap->get($jp['pegawai']['id'] ?? 0);
            $petugas = $lap?->sesi?->petugas->firstWhere('pegawai_id', $lap->pegawai_id);
            $wajib = $lap ? PiketService::wajibCodes($lap->unitSekolah, $petugas) : [];

            $jp['laporan'] = $lap ? [
                'id' => $lap->id,
                'status' => $lap->status,
                'done' => count(array_filter($wajib, fn ($kode) => $lap->isItemDone($kode))),
                'total' => count($wajib),
                'perlu_cek' => $lap->perluCekCount(),
                'items' => $lap->items ?? [],
            ] : null;
        }
        unset($jp);

        return [
            'pegawaiDijadwalkan' => $pegawaiDijadwalkan,
            'pegawaiTotal' => $pegawaiTotal,
            'hadirHariIniCount' => $hadirHariIniCount,
            'hadirCount' => $hadirCount,
            'hadirPercentage' => $hadirPercentage,
            'telatCount' => $telatCount,
            'izinCount' => $izinCount,
            'sakitCount' => $sakitCount,
            'alpaCount' => $alpaCount,
            'attendanceTrend' => $attendanceTrend,
            'jadwalHariIni' => $jadwalHariIni,
            'presensiHariIni' => $presensiHariIni,
            'kelasKosongMengajar' => $kelasKosongMengajar,
            'kelasKosongSummary' => $kelasKosongSummary,
            'kelasKosongPiket' => $kelasKosongPiket,
            'piketHariIni' => $piketHariIni,
        ];
    }

    private function selfServiceWorkingDays(Pegawai $pegawai, Carbon $start, Carbon $end, array $unitIds): int
    {
        $unit = $pegawai->unitUtama();
        if (! $unit) {
            return 0;
        }

        $holidayMap = LaporanRekapKehadiranExport::buildHolidayWeekdayMap($unitIds, $start, $end);

        return HariKerja::hariKerjaGuru($pegawai, $unit, $start, $end, $holidayMap, false);
    }

    /**
     * Verifikasi admin atas satu entry kelas_kosong laporan piket
     * (hasil cross-check otomatis: cocok vs perlu_cek).
     */
    public function validasiPiketEntry(Request $request, LaporanPiket $laporan)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('view_presensi')) {
            abort(403);
        }

        $validated = $request->validate([
            'entry_index' => 'required|integer|min:0',
            'aksi' => 'required|in:setujui,tolak,klarifikasi',
            'kode' => 'nullable|in:kelas_kosong,cek_absen,insiden',
            'alasan' => 'required_if:kode,cek_absen|required_if:aksi,klarifikasi|nullable|string|min:5|max:1000',
        ], [
            'alasan.required_if' => 'Tuliskan alasan pemeriksaan agar petugas memahami hasilnya.',
            'alasan.min' => 'Alasan pemeriksaan minimal 5 karakter.',
            'alasan.max' => 'Alasan pemeriksaan maksimal 1.000 karakter.',
            'aksi.in' => 'Pilih hasil pemeriksaan yang tersedia.',
        ]);

        $kode = $validated['kode'] ?? LaporanPiket::ITEM_KELAS_KOSONG;

        DB::transaction(function () use ($laporan, $validated, $user, $kode) {
            $laporan = LaporanPiket::with('pegawai')->lockForUpdate()->findOrFail($laporan->id);

            if ($user->unit_sekolah_id && ! $user->can('view_all_units')
                && (int) $laporan->unit_sekolah_id !== (int) $user->unit_sekolah_id) {
                abort(403, 'Akses ditolak.');
            }

            $items = $laporan->items ?? [];
            $entries = $items[$kode]['entries'] ?? [];
            if (! isset($entries[$validated['entry_index']])) {
                throw ValidationException::withMessages(['entry_index' => 'Entry tidak ditemukan.']);
            }

            $entry = $entries[$validated['entry_index']];
            $entry['verified'] = $validated['aksi'];
            $entry['verified_by'] = $user->id;
            $entry['verified_at'] = $validated['aksi'] === 'klarifikasi' ? null : Carbon::now()->format('Y-m-d H:i:s');
            $entry['reviewed_at'] = Carbon::now()->format('Y-m-d H:i:s');
            $entry['reviewer_name'] = $user->name;
            $entry['review_reason'] = $validated['alasan'] ?? null;
            $entry['review_history'][] = [
                'hasil' => $validated['aksi'], 'alasan' => $entry['review_reason'],
                'oleh' => $user->name, 'user_id' => $user->id, 'waktu' => $entry['reviewed_at'],
            ];
            if ($kode === LaporanPiket::ITEM_CEK_ABSEN) {
                $entry['validasi'] = match ($validated['aksi']) {
                    'tolak' => 'diabaikan', 'klarifikasi' => 'perlu_cek', default => 'cocok',
                };
            }
            $entries[$validated['entry_index']] = $entry;
            $items[$kode]['entries'] = $entries;
            $laporan->items = $items;
            $laporan->save();

            if ($kode === LaporanPiket::ITEM_KELAS_KOSONG && $validated['aksi'] === 'setujui') {
                TugasVerifikasiService::dariPiket($laporan, $entry, $user);
            }
        });

        return back()->with('message', 'Hasil pemeriksaan tersimpan. Presensi guru tidak diubah.');
    }
}
