<?php

namespace App\Http\Controllers;

use App\Constants\BobotKehadiran;
use App\Exports\TransferBankExport;
use App\Helpers\DownloadFilename;
use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Models\EducationLevel;
use App\Models\HariLibur;
use App\Models\Jadwal;
use App\Models\KomponenGaji;
use App\Models\LaporanPiket;
use App\Models\Pegawai;
use App\Models\PengajuanIzin;
use App\Models\Penggajian;
use App\Models\PenggajianDetail;
use App\Models\PresensiPayrollReview;
use App\Models\SkalaMasaBakti;
use App\Models\StatusKepegawaian;
use App\Models\UnitEducationRate;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\LaporanPdfService;
use App\Services\PresensiAggregator;
use App\Services\UasDutyCalendar;
use App\Support\HariKerja;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Maatwebsite\Excel\Facades\Excel;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class PenggajianController extends Controller
{
    use ScopesPimpinan;

    /** Batas honor ekskul per ekskul per bulan (mis. 4 × Rp 60.000). */
    private const EKSKUL_CAP_NOMINAL = 240000;

    /**
     * Cache kode status tetap (ref table) per-request — dipakai loop payroll
     * agar tidak query berulang per komponen × pegawai. Injectable utk test.
     *
     * @var list<string>|null
     */
    protected ?array $tetapKodeCache = null;

    /**
     * Cache kode status grup guru (GTYS/GTY/GTT) per-request.
     *
     * @var list<string>|null
     */
    protected ?array $guruKodeCache = null;

    protected ?array $componentCalculation = null;

    public function __construct(
        private readonly PresensiAggregator $presensiAggregator,
    ) {}

    /**
     * Kode status grup tetap (GTYS/PTY) — cache per-request.
     *
     * @return list<string>
     */
    protected function tetapKodes(): array
    {
        return $this->tetapKodeCache ??= StatusKepegawaian::activeTetapKodes();
    }

    /**
     * Kode status grup guru — cache per-request.
     *
     * @return list<string>
     */
    protected function guruKodes(): array
    {
        return $this->guruKodeCache ??= StatusKepegawaian::activeGuruKodes();
    }

    public function index(Request $request)
    {
        $request->validate(['status' => 'nullable|in:draft,finalized,paid']);

        $user = auth()->user();
        $isAdmin = $user && $this->isPayrollAdmin($user);
        $query = Penggajian::with(['pegawai.units:id,singkatan,nama']);

        if ($this->isPimpinanReadOnly($user)) {
            // Pimpinan (kepsek/kepala TU/ketua yayasan): HANYA penggajian bawahan langsung.
            $this->scopePimpinanBawahan($query, $user);
        } elseif (! $isAdmin) {
            $pegawai = Pegawai::where('user_id', auth()->id())->first();
            if ($pegawai) {
                $query->where('pegawai_id', $pegawai->id);
            } else {
                $query->where('id', -1);
            }
        } elseif ($user && ! $this->canViewAllUnits($user)) {
            $this->scopePayrollQuery($query, $user);
        }

        if ($request->filled('periode_bulan')) {
            $query->where('periode_bulan', $request->periode_bulan);
        }

        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        // Stats ringkasan: 1 query agregat (tanpa memuat baris)
        $stats = (clone $query)->selectRaw("
            COUNT(*) as total,
            COALESCE(SUM(gaji_bersih), 0) as total_bersih,
            COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) as draft,
            COALESCE(SUM(CASE WHEN status = 'finalized' THEN 1 ELSE 0 END), 0) as finalized,
            COALESCE(SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END), 0) as paid
        ")->first();

        // Daftar periode unik untuk dropdown filter
        $periodeOptions = (clone $query)->select('periode_bulan')
            ->distinct()
            ->orderByDesc('periode_bulan')
            ->pluck('periode_bulan');

        $penggajians = $query->orderByDesc('periode_bulan')->orderByDesc('id')->paginate(10)->withQueryString();

        return inertia('Payroll/Index', [
            'penggajians' => $penggajians,
            'stats' => $stats,
            'periodeOptions' => $periodeOptions,
            'filters' => $request->only(['periode_bulan', 'status']),
        ]);
    }

    public function indexRun(Request $request)
    {
        $user = auth()->user();
        abort_unless($this->isPayrollAdmin($user), 403, 'Akses ditolak.');
        $canPickAll = $user && $this->canViewAllUnits($user);

        // Dropdown unit: superadmin lihat semua unit (+ opsi "Semua Unit"),
        // admin unit/operator terbatas unit yang dikelola.
        $units = $canPickAll
            ? UnitSekolah::orderBy('nama')->get(['id', 'nama', 'singkatan'])
            : UnitSekolah::whereIn('unit_sekolah.id', $this->payrollUnitScope($user))
                ->orderBy('nama')->get(['id', 'nama', 'singkatan']);

        // Step 1: Layar Pilih Periode + Unit
        return inertia('Payroll/Run/Index', [
            'units' => $units,
            'canPickAll' => $canPickAll,
            'educationIssues' => $request->session()->get('payroll_education_issues', []),
        ]);
    }

    public function createDraft(Request $request)
    {
        $user = auth()->user();
        $isAdmin = $user && $this->isPayrollAdmin($user);
        if (! $isAdmin) {
            abort(403, 'Akses ditolak.');
        }

        $request->validate([
            'month' => ['required', 'regex:/^(0[1-9]|1[0-2])$/'],
            'year' => ['required', 'integer', 'between:2020,2100'],
            'unit_sekolah_id' => 'nullable|integer|exists:unit_sekolah,id',
        ]);

        $periode = $request->month.'-'.$request->year;
        $month = $request->month;
        $year = $request->year;

        // [FIX] N+1: Eager load komponenGaji, jadwal + mapel (honor ekskul), jabatan.
        $query = Pegawai::where('status_aktif', 'aktif')->with(['komponenGaji', 'units.presensiModeHistories', 'mapels', 'jadwals.unitSekolah', 'jadwals.pegawaiMapel.mataPelajaran', 'jabatans:id,is_guru']);

        // Validasi unit terpilih termasuk dalam cakupan user, lalu filter per-unit.
        $unitTerpilih = $request->filled('unit_sekolah_id') ? (int) $request->unit_sekolah_id : null;
        if ($user && ! $this->canViewAllUnits($user)) {
            $unitIds = $this->payrollUnitScope($user);
            if (empty($unitIds) || ($unitTerpilih !== null && ! in_array($unitTerpilih, $unitIds, true))) {
                abort(403, 'Akses ditolak.');
            }
            $ids = $unitTerpilih !== null ? [$unitTerpilih] : $unitIds;
            $query->whereHas('units', function ($q) use ($ids) {
                $q->whereIn('unit_sekolah.id', $ids);
            });
        } elseif ($unitTerpilih !== null) {
            $query->whereHas('units', function ($q) use ($unitTerpilih) {
                $q->where('unit_sekolah.id', $unitTerpilih);
            });
        }

        $pegawais = $query->get();

        // Payroll baru hanya boleh dibuat setelah petugas menyetujui presensi
        // setiap pegawai untuk unit dan bulan yang sama.
        $primaryUnitByEmployee = DB::table('pegawai_unit')
            ->whereIn('pegawai_id', $pegawais->pluck('id'))
            ->orderByDesc('is_primary')
            ->get(['pegawai_id', 'unit_sekolah_id', 'is_primary'])
            ->groupBy('pegawai_id')
            ->map(fn ($rows) => (int) $rows->first()->unit_sekolah_id);
        $reviewUnitByEmployee = $pegawais->mapWithKeys(fn ($employee) => [
            $employee->id => $unitTerpilih ?: $primaryUnitByEmployee->get($employee->id),
        ]);
        $approvedReviews = PresensiPayrollReview::query()
            ->whereIn('pegawai_id', $pegawais->pluck('id'))
            ->whereIn('unit_sekolah_id', $reviewUnitByEmployee->values()->filter()->unique())
            ->where('periode_bulan', $year.'-'.$month)
            ->where('status', 'disetujui')
            ->get(['pegawai_id', 'unit_sekolah_id'])
            ->mapWithKeys(fn ($review) => [$review->unit_sekolah_id.':'.$review->pegawai_id => true]);
        $unapprovedEmployees = $pegawais->filter(function ($employee) use ($reviewUnitByEmployee, $approvedReviews) {
            $unitId = $reviewUnitByEmployee->get($employee->id);

            return ! $unitId || ! $approvedReviews->has($unitId.':'.$employee->id);
        })->map(fn ($employee) => ['id' => $employee->id, 'nama' => $employee->nama_lengkap])->values();
        $pegawais = $pegawais->reject(fn ($employee) => $unapprovedEmployees->contains('id', $employee->id))->values();
        if ($pegawais->isEmpty()) {
            $names = $unapprovedEmployees->pluck('nama')->take(5)->implode(', ');
            $remaining = $unapprovedEmployees->count() - min(5, $unapprovedEmployees->count());
            $message = $unapprovedEmployees->isEmpty()
                ? 'Tidak ada pegawai aktif yang dapat dihitung untuk unit dan periode ini.'
                : 'Worksheet belum dibuat. Setujui presensi pegawai berikut terlebih dahulu: '.$names.($remaining > 0 ? ' dan '.$remaining.' pegawai lainnya.' : '.');

            return back()->withErrors(['attendance_review' => $message])
                ->with('payroll_attendance_issues', $unapprovedEmployees)
                ->withInput();
        }

        // [FIX] N+1: Fetch data referensi di luar loop
        $globalKomponens = KomponenGaji::where('is_active', true)
            ->with(['referenceValues'])
            ->get();
        $skalas = SkalaMasaBakti::orderBy('masa_kerja_tahun', 'desc')->get();
        // [FIX] N+1: mapping tunjangan jabatan per komponen (dinamis_jabatan).
        $jabatanRates = DB::table('komponen_jabatan')->get(['komponen_gaji_id', 'jabatan_id', 'nominal'])
            ->groupBy('komponen_gaji_id');

        $periodeStart = Carbon::createFromDate($year, $month, 1)->startOfMonth();
        $periodeEnd = Carbon::createFromDate($year, $month, 1)->endOfMonth();
        $educationContext = ['amounts' => [], 'details' => [], 'issues' => []];
        $educationComponent = $globalKomponens->first(fn ($component) => $component->kode === 'tunjangan_pendidikan' && $component->jenis === 'dinamis_pendidikan');
        if ($educationComponent) {
            $educationContext = $this->educationPayrollContext($pegawais, $unitTerpilih, $periodeStart);
            if ($educationContext['issues']) {
                return back()->withErrors(['education_setup' => implode(' ', $educationContext['issues'])])
                    ->with('payroll_education_issues', $educationContext['employees'])->withInput();
            }
        }
        $today = Carbon::today();
        $isCurrentMonth = ((int) $today->year === (int) $year && (int) $today->month === (int) $month);
        $attendanceCutoff = $isCurrentMonth ? $today : $periodeEnd;

        $unitScope = ($user && $user->unit_sekolah_id && ! $this->canViewAllUnits($user) && ! $user->isPayrollOperator())
            ? $user->unit_sekolah_id
            : null;

        // [PERF] Satu query scan presensi untuk SEMUA kebutuhan payroll,
        // agregasi di PHP (PresensiAggregator) — hemat 4 query scan.
        $presensiAgg = $this->presensiAggregator->aggregate(
            $pegawais->pluck('id'),
            $periodeStart,
            $periodeEnd,
            $attendanceCutoff,
            $unitScope,
        );

        $attendanceByPegawai = $presensiAgg['attendance'];
        $sakitProrata = $presensiAgg['sakit_prorata'];
        $sakitSplitByPegawai = $presensiAgg['sakit_split'];
        $presentDaysByPegawai = $presensiAgg['present_days'];
        $kantorDaysByPegawai = $presensiAgg['kantor_days'];
        $activeDatesByPegawai = $presensiAgg['active_dates'];
        $lemburByPegawai = $presensiAgg['lembur'];
        $attendedJadwalByPegawai = $presensiAgg['attended_jadwal'];
        $harianPagiByPegawai = $presensiAgg['harian_pagi'];
        $alpaRowsByPegawai = $presensiAgg['alpa_dates'];

        // Hari ½ (izin + tugas, flag admin): 1 query untuk semua pegawai,
        // tanggal overlap dihitung di PHP, lewati tanggal berkehadiran fisik.
        $setengahCountByPegawai = $this->setengahCountByPegawai(
            $pegawais->pluck('id'), $periodeStart, $attendanceCutoff, $activeDatesByPegawai
        );

        // [OPT] Satu query ambil hari libur (nasional + unit pegawai) untuk seluruh run.
        // Dipetakan ke weekday→count agar exclude libur O(1) per jadwal (hindari N+1).
        $allUnitIds = $pegawais->flatMap->units->pluck('id')->filter()->unique()->toArray();
        $holidayMap = $this->buildHolidayWeekdayMap($allUnitIds, $periodeStart, $attendanceCutoff);
        $uasCalendar = app(UasDutyCalendar::class)->forEmployees($pegawais, $allUnitIds, $periodeStart, $attendanceCutoff);

        // Honor piket: jumlah laporan piket submitted per pegawai dalam periode
        // (numerator). 1 query untuk semua pegawai.
        $piketSubmittedByPegawai = LaporanPiket::whereIn('pegawai_id', $pegawais->pluck('id'))
            ->where('status', LaporanPiket::STATUS_SUBMITTED)
            ->whereBetween('tanggal', [$periodeStart->toDateString(), $attendanceCutoff->toDateString()])
            ->get()
            ->groupBy('pegawai_id')
            ->map->count();

        DB::beginTransaction();
        try {
            if ($unapprovedEmployees->isNotEmpty()) {
                $skippedDrafts = Penggajian::whereIn('pegawai_id', $unapprovedEmployees->pluck('id'))
                    ->where('periode_bulan', $periode)->where('status', 'draft')->lockForUpdate()->get();
                foreach ($skippedDrafts as $skippedDraft) {
                    $skippedDraft->details()->delete();
                    $skippedDraft->delete();
                }
            }
            $existingByPegawai = Penggajian::whereIn('pegawai_id', $pegawais->pluck('id'))
                ->where('periode_bulan', $periode)
                ->lockForUpdate()
                ->get()
                ->keyBy('pegawai_id');

            $detailRows = [];

            foreach ($pegawais as $pegawai) {
                // Prevent duplicate generation for finalized payroll
                $existing = $existingByPegawai->get($pegawai->id);

                if ($existing) {
                    if ($existing->status !== 'draft') {
                        continue;
                    }
                    // Jika masih draft, kita hapus yang lama agar bisa direkalkulasi (overwrite)
                    $existing->details()->delete();
                    $existing->delete();
                }

                $pegawaiKomponens = $pegawai->komponenGaji->keyBy('id');
                $counts = $this->computeAttendance($pegawai, $attendanceByPegawai, $periodeStart, $attendanceCutoff, $holidayMap, $setengahCountByPegawai, $sakitSplitByPegawai, $alpaRowsByPegawai, $uasCalendar);

                $totalPendapatan = '0.00';
                $totalPotongan = '0.00';
                $totalTaxable = '0.00';
                $details = [];

                $pegawaiUnitIds = $pegawai->units->pluck('id')->toArray();

                // Dua-pass: pendapatan dulu (akumulasi taxable), lalu potongan —
                // agar persentase ber-dasar 'taxable'/'total_pendapatan' akurat.
                $ordered = $globalKomponens->sortBy(fn ($k) => $k->tipe === 'potongan' ? 1 : 0)->values();

                foreach ([0, 1] as $pass) {
                    foreach ($ordered as $komponen) {
                        if (($komponen->tipe === 'potongan') !== ($pass === 1)) {
                            continue;
                        }
                        if ($komponen->unit_sekolah_id && ! in_array($komponen->unit_sekolah_id, $pegawaiUnitIds, true)) {
                            continue;
                        }
                        $nominal = round((float) $this->computeComponentNominal(
                            $komponen, $pegawai, $pegawaiKomponens, $globalKomponens, $counts, $skalas, $periodeEnd, $periodeStart, $attendanceCutoff, $lemburByPegawai, $sakitProrata, $presentDaysByPegawai, $attendedJadwalByPegawai, $holidayMap, $jabatanRates, $kantorDaysByPegawai, (float) $totalTaxable, (float) $totalPendapatan, $piketSubmittedByPegawai, $harianPagiByPegawai, $educationContext['amounts']
                        ), 2);

                        $isZeroTransport = $komponen->kode === 'transport_harian'
                            && ($this->componentCalculation['group'] ?? null) === 'Transport';
                        if ($nominal <= 0 && ! $isZeroTransport) {
                            continue;
                        }

                        if ($komponen->tipe === 'potongan') {
                            $totalPotongan = bcadd($totalPotongan, (string) $nominal, 2);
                        } else {
                            $totalPendapatan = bcadd($totalPendapatan, (string) $nominal, 2);
                            if ($komponen->is_taxable) {
                                $totalTaxable = bcadd($totalTaxable, (string) $nominal, 2);
                            }
                        }

                        $details[] = [
                            'komponen_gaji_id' => $komponen->id,
                            'nama_komponen' => $komponen->jenis === 'dinamis_pendidikan'
                                ? $this->educationDetailName($educationContext['details'][$pegawai->id])
                                : $this->detailNama(
                                    $komponen, $pegawai, $pegawaiKomponens,
                                    $kantorDaysByPegawai, $attendedJadwalByPegawai, $piketSubmittedByPegawai
                                ),
                            'tipe' => $komponen->tipe,
                            'nominal' => $nominal,
                            'calculation' => $komponen->jenis === 'dinamis_pendidikan'
                                ? $this->calculationSnapshot('Pendidikan & masa bakti', 'Poin pendidikan × pengali',
                                    $educationContext['details'][$pegawai->id]['points'].' × Rp '.number_format($educationContext['details'][$pegawai->id]['rate'], 2, ',', '.'),
                                    'Referensi pendidikan dan tarif unit yang berlaku saat draft dibuat.', $nominal,
                                    ['education_points' => $educationContext['details'][$pegawai->id]['points'], 'point_rate' => $educationContext['details'][$pegawai->id]['rate']])
                                : ($this->componentCalculation ? array_merge($this->componentCalculation, ['amount' => $nominal]) : null),
                            'is_taxable' => (bool) $komponen->is_taxable,
                        ];
                    }
                }

                // Potongan kehadiran otomatis (baris virtual, komponen_gaji_id NULL):
                // tetap di bawah 90% → gaji × (1−rate); honorer → (honor ÷ hari) × hari_nol.
                $this->appendKehadiranAdjustments($pegawai, $pegawaiKomponens, $globalKomponens, $counts, $details, $totalPotongan);

                $penggajian = Penggajian::create([
                    'pegawai_id' => $pegawai->id,
                    'periode_bulan' => $periode,
                    'tanggal_generate' => Carbon::today(),
                    'total_pendapatan' => (float) $totalPendapatan,
                    'total_potongan' => (float) $totalPotongan,
                    'gaji_bersih' => (float) bcsub($totalPendapatan, $totalPotongan, 2),
                    'total_taxable' => (float) $totalTaxable,
                    'status' => 'draft',
                ]);

                $now = Carbon::now();
                foreach ($details as $d) {
                    $d['penggajian_id'] = $penggajian->id;
                    $d['calculation'] = isset($d['calculation']) ? json_encode($d['calculation'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE) : null;
                    $d['is_taxable'] = (int) $d['is_taxable'];
                    $d['created_at'] = $now;
                    $d['updated_at'] = $now;
                    $detailRows[] = $d;
                }
            }

            foreach (array_chunk($detailRows, 500) as $chunk) {
                PenggajianDetail::insert($chunk);
            }

            DB::commit();

            $worksheetParams = ['month' => $month, 'year' => $year];
            if ($unitTerpilih !== null) {
                $worksheetParams['unit'] = $unitTerpilih;
            }

            $redirect = redirect()->route('penggajian.run.worksheet', $worksheetParams);

            return $unapprovedEmployees->isNotEmpty()
                ? $redirect->with('payroll_attendance_skipped', $unapprovedEmployees->values())
                : $redirect;
        } catch (\Exception $e) {
            DB::rollBack();

            return redirect()->back()->withErrors(['error' => 'Gagal generate: '.$e->getMessage()]);
        }
    }

    public function worksheet($month, $year, Request $request)
    {
        $user = $request->user();
        abort_unless($this->isPayrollAdmin($user), 403, 'Akses ditolak.');
        $periode = $month.'-'.$year;
        $unit = $request->query('unit');

        // Cek apakah ada draft untuk periode ini (scope unit bila dipilih).
        $query = Penggajian::where('periode_bulan', $periode)->where('status', 'draft');
        $query->whereIn('pegawai_id', $this->approvedPayrollEmployeeIds($periode, $unit !== null ? (int) $unit : null));
        if ($unit) {
            $unitId = (int) $unit;
            if (! $this->canViewAllUnits($user) && ! in_array($unitId, $this->payrollUnitScope($user), true)) {
                abort(403, 'Unit di luar cakupan akses.');
            }
            $query->whereHas('pegawai.units', fn ($units) => $units->where('unit_sekolah.id', $unitId));
        }
        if (! $this->canViewAllUnits($user)) {
            $this->scopePayrollQuery($query, $user);
        }
        $drafts = $query->count();
        if ($drafts === 0) {
            return redirect()->route('penggajian.run')->withErrors(['error' => 'Draft belum di-generate untuk periode ini.']);
        }

        return inertia('Payroll/Run/Worksheet', [
            'month' => $month,
            'year' => $year,
            'periode' => $periode,
            'unit' => $unit !== null ? (int) $unit : null,
            'attendanceSkipped' => $request->session()->get('payroll_attendance_skipped', []),
        ]);
    }

    public function getWorksheetData($month, $year, Request $request)
    {
        $user = $request->user();
        abort_unless($this->isPayrollAdmin($user), 403, 'Akses ditolak.');
        $periode = $month.'-'.$year;

        $query = Penggajian::with(['pegawai.units:id,nama,singkatan', 'pegawai.jabatans:id,nama', 'details.komponenGaji:id,jenis,kode'])
            ->where('periode_bulan', $periode)
            ->where('status', 'draft');

        // Per-unit run: hanya draft pegawai unit terpilih.
        $unit = $request->query('unit');
        $query->whereIn('pegawai_id', $this->approvedPayrollEmployeeIds($periode, $unit ? (int) $unit : null));
        if ($unit) {
            $unitId = (int) $unit;
            if (! $this->canViewAllUnits($user) && ! in_array($unitId, $this->payrollUnitScope($user), true)) {
                abort(403, 'Unit di luar cakupan akses.');
            }
            $query->whereHas('pegawai.units', fn ($units) => $units->where('unit_sekolah.id', $unitId));
        }

        $user = auth()->user();
        if ($user && ! $this->canViewAllUnits($user)) {
            $this->scopePayrollQuery($query, $user);
        }

        $statuses = StatusKepegawaian::query()->get(['kode', 'is_guru'])->keyBy('kode');
        $rows = $query->get();
        foreach ($rows as $row) {
            $status = $statuses->get($row->pegawai?->status_kepegawaian);
            $row->setAttribute('employee_group', $status ? ($status->is_guru ? 'guru' : 'tu') : 'unknown');
        }

        return response()->json($rows);
    }

    public function saveWorksheet(Request $request, $month, $year)
    {
        $this->authorizePayrollModification();
        $periode = $month.'-'.$year;

        $validated = $request->validate([
            'penggajian_id' => ['required', 'integer', 'exists:penggajian,id'],
            'details' => ['required', 'array', 'max:200'],
            'details.*.komponen_gaji_id' => ['nullable', 'integer', 'exists:komponen_gaji,id'],
            'details.*.nama_komponen' => ['required', 'string', 'max:150'],
            'details.*.tipe' => ['required', 'in:pendapatan,potongan'],
            'details.*.nominal' => ['required', 'numeric', 'min:0', 'max:9999999999999'],
        ], [
            'required' => 'Isi :attribute sebelum menyimpan.',
            'numeric' => ':attribute harus berupa angka. Masukkan nominal tanpa tulisan Rp.',
            'min' => ':attribute tidak boleh kurang dari :min.',
            'max' => ':attribute melebihi batas :max.',
            'exists' => ':attribute tidak ditemukan. Muat ulang data sebelum mencoba lagi.',
            'in' => ':attribute tidak sesuai pilihan yang tersedia.',
            'array' => 'Data komponen gaji tidak lengkap. Muat ulang halaman sebelum mencoba lagi.',
            'string' => ':attribute harus berupa teks.',
        ], [
            'penggajian_id' => 'draft gaji', 'details' => 'daftar komponen',
            'details.*.komponen_gaji_id' => 'komponen gaji', 'details.*.nama_komponen' => 'nama komponen',
            'details.*.tipe' => 'jenis pendapatan/potongan', 'details.*.nominal' => 'nominal komponen',
        ]);

        DB::beginTransaction();
        try {
            $penggajian = Penggajian::whereKey($validated['penggajian_id'])->lockForUpdate()->firstOrFail();
            abort_unless($penggajian->periode_bulan === $periode && $penggajian->status === 'draft', 409, 'Draf tidak lagi dapat diubah.');
            $user = auth()->user();
            if (! $user || ! $this->userCanAccessPegawai($penggajian->pegawai_id)) {
                abort(403, 'Akses ditolak.');
            }

            $komponenIds = collect($validated['details'])->pluck('komponen_gaji_id')->filter()->unique()->values();
            $komponenQuery = KomponenGaji::whereIn('id', $komponenIds);
            if (! $this->canViewAllUnits($user)) {
                $unitIds = $this->payrollUnitScope($user);
                $komponenQuery->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $unitIds));
            }
            $komponenById = $komponenQuery->get()->keyBy('id');
            if ($komponenById->count() !== $komponenIds->count()) {
                abort(422, 'Ada komponen gaji yang tidak dapat digunakan pada unit ini.');
            }

            $originalDetails = $penggajian->details()->get()->keyBy(fn ($detail) => $detail->komponen_gaji_id
                ? 'component:'.$detail->komponen_gaji_id : 'name:'.$detail->nama_komponen);
            // Hapus semua detail lama
            $penggajian->details()->delete();

            $totalPendapatan = '0.00';
            $totalPotongan = '0.00';
            $totalTaxable = '0.00';

            // [PERF] Hindari N+1: KomponenGaji::find() per baris detail (dulu bisa
            // 1000+ query untuk 100 pegawai × 10 komponen). Prefetch 1 query;
            // jika semua detail ad-hoc (tanpa komponen id) langsung lewati.
            foreach ($validated['details'] as $d) {
                // Konversi dari data array
                $nominal = round((float) ($d['nominal'] ?? 0), 2);
                if ($nominal > 0) {
                    $component = ! empty($d['komponen_gaji_id']) ? $komponenById[$d['komponen_gaji_id']] : null;
                    if ($component && $component->tipe !== $d['tipe']) {
                        abort(422, 'Jenis komponen tidak cocok dengan data master.');
                    }
                    $tipe = $component?->tipe ?? $d['tipe'];
                    if ($tipe === 'pendapatan') {
                        $totalPendapatan = bcadd($totalPendapatan, (string) $nominal, 2);
                    } else {
                        $totalPotongan = bcadd($totalPotongan, (string) $nominal, 2);
                    }

                    $isTaxable = false;
                    if (! empty($d['komponen_gaji_id']) && isset($komponenById[$d['komponen_gaji_id']])) {
                        $isTaxable = (bool) $component->is_taxable;
                    }
                    if ($isTaxable && $tipe === 'pendapatan') {
                        $totalTaxable = bcadd($totalTaxable, (string) $nominal, 2);
                    }

                    $original = $originalDetails->get(! empty($d['komponen_gaji_id']) ? 'component:'.$d['komponen_gaji_id'] : 'name:'.$d['nama_komponen']);
                    $calculation = $original?->calculation;
                    if ($calculation && bccomp((string) $nominal, (string) $calculation['amount'], 2) !== 0) {
                        $calculation['manual_amount'] = $nominal;
                    } elseif ($calculation) {
                        unset($calculation['manual_amount']);
                    }

                    PenggajianDetail::create([
                        'penggajian_id' => $penggajian->id,
                        'komponen_gaji_id' => $d['komponen_gaji_id'] ?? null,
                        'nama_komponen' => $original?->nama_komponen ?? $component?->nama ?? $d['nama_komponen'],
                        'tipe' => $tipe,
                        'nominal' => $nominal,
                        'is_taxable' => $isTaxable,
                        'calculation' => $calculation,
                    ]);
                }
            }

            // Update Gaji Bersih
            $penggajian->update([
                'total_pendapatan' => (float) $totalPendapatan,
                'total_potongan' => (float) $totalPotongan,
                'gaji_bersih' => (float) bcsub($totalPendapatan, $totalPotongan, 2),
                'total_taxable' => (float) $totalTaxable,
            ]);

            DB::commit();

            return response()->json(['message' => 'Berhasil disimpan', 'penggajian' => $penggajian->load('details')]);
        } catch (HttpExceptionInterface $e) {
            DB::rollBack();
            throw $e;
        } catch (\Exception $e) {
            DB::rollBack();

            report($e);

            return response()->json(['error' => 'Perubahan belum tersimpan karena sistem mengalami kendala. Data sebelumnya tetap tersimpan. Coba lagi; jika berulang, hubungi pengelola.'], 500);
        }
    }

    public function finalizeWorksheet(Request $request, $month, $year)
    {
        $this->authorizePayrollModification();

        $periode = $month.'-'.$year;

        $validated = $request->validate(['unit' => ['nullable', 'integer', 'exists:unit_sekolah,id']]);

        DB::beginTransaction();
        try {
            $query = Penggajian::where('periode_bulan', $periode)
                ->where('status', 'draft')
                ->lockForUpdate();

            $user = auth()->user();
            if ($user && ! $this->canViewAllUnits($user)) {
                $this->scopePayrollQuery($query, $user);
            }
            if (! empty($validated['unit'])) {
                $unitId = (int) $validated['unit'];
                if (! $this->canViewAllUnits($user) && ! in_array($unitId, $this->payrollUnitScope($user), true)) {
                    abort(403, 'Unit di luar cakupan akses.');
                }
                $query->whereHas('pegawai.units', fn ($units) => $units->where('unit_sekolah.id', $unitId));
            }

            $query->update(['status' => 'finalized']);

            DB::commit();

            return redirect()->route('penggajian.index')->with('message', 'Payroll berhasil dikunci (Finalize).');
        } catch (HttpExceptionInterface $e) {
            DB::rollBack();
            throw $e;
        } catch (\Exception $e) {
            DB::rollBack();
            report($e);

            return redirect()->back()->withErrors(['error' => 'Payroll belum dikunci karena sistem mengalami kendala. Coba lagi; jika berulang, hubungi pengelola.']);
        }
    }

    public function finalizePeriod(Request $request)
    {
        $user = auth()->user();
        $isAdmin = $user && $this->isPayrollAdmin($user);
        if (! $isAdmin) {
            abort(403, 'Akses ditolak.');
        }

        if ($this->canViewAllUnits($user)) {
            abort(403, 'Hanya Admin Unit yang berhak.');
        }

        $request->validate(['periode_bulan' => 'required|string']);

        $query = Penggajian::where('periode_bulan', $request->periode_bulan)->where('status', 'draft');

        $this->scopePayrollQuery($query, $user);

        $updated = $query->update(['status' => 'finalized']);

        return redirect()->back()->with('message', "Sebanyak {$updated} data slip gaji periode {$request->periode_bulan} berhasil di-Finalisasi.");
    }

    public function finalize($id)
    {
        $this->authorizePayrollModification();

        $penggajian = Penggajian::with('pegawai')->findOrFail($id);

        if (! $this->userCanAccessPegawai($penggajian->pegawai_id)) {
            abort(403, 'Akses ditolak.');
        }

        $penggajian->update(['status' => 'finalized']);

        return redirect()->back()->with('message', 'Satu data penggajian berhasil di-Finalisasi.');
    }

    public function destroyPeriod(Request $request)
    {
        $user = $request->user();
        abort_unless($this->isPayrollAdmin($user), 403, 'Akses ditolak.');

        if (! $this->canViewAllUnits($user)) {
            $this->authorizePayrollModification();
        }

        $request->validate(['periode_bulan' => ['required', 'regex:/^(0[1-9]|1[0-2])-\d{4}$/']]);

        $query = Penggajian::where('periode_bulan', $request->periode_bulan)->where('status', 'draft');

        if (! $this->canViewAllUnits($user)) {
            $this->scopePayrollQuery($query, $user);
        }

        $deleted = $query->delete();

        return redirect()->back()->with('message', "Sebanyak {$deleted} data draft slip gaji periode {$request->periode_bulan} berhasil dihapus/dibatalkan.");
    }

    public function destroy($id)
    {
        $user = auth()->user();

        // Superadmin (view_all_units) melewati authorizePayrollModification,
        // tetapi tetap wajib punya akses pegawai.
        // Admin Unit dan Pegawai lain tetap terlentang penuh.
        if (! $this->canViewAllUnits($user)) {
            $this->authorizePayrollModification();
        }

        $penggajian = Penggajian::with('pegawai')->findOrFail($id);

        if (! $this->userCanAccessPegawai($penggajian->pegawai_id)) {
            abort(403, 'Akses ditolak.');
        }

        if ($penggajian->status !== 'draft') {
            return redirect()->back()->withErrors(['error' => 'Hanya slip gaji berstatus DRAFT yang bisa dihapus.']);
        }
        $penggajian->delete();

        return redirect()->back()->with('message', 'Draft slip gaji berhasil dihapus.');
    }

    public function show($id)
    {
        $user = auth()->user();
        $isSuperadmin = $user && $this->canViewAllUnits($user);
        $isPayrollAdmin = $user && $this->isPayrollAdmin($user);
        $penggajian = Penggajian::with(['pegawai.jabatans', 'pegawai.units', 'pegawai.statusRef', 'details'])->findOrFail($id);

        if ($isPayrollAdmin && ! $isSuperadmin) {
            if (! $this->userCanAccessPegawai($penggajian->pegawai_id)) {
                abort(403, 'Akses ditolak.');
            }
        } elseif (! $isSuperadmin) {
            $pegawai = Pegawai::where('user_id', $user->id)->first();
            if (! $pegawai || $penggajian->pegawai_id !== $pegawai->id) {
                abort(403, 'Akses ditolak.');
            }
        }

        return inertia('Payroll/Show', ['penggajian' => $penggajian]);
    }

    /**
     * PDF slip gaji (F3).
     */
    public function pdf($id)
    {
        $penggajian = Penggajian::with(['pegawai.units', 'pegawai.jabatans', 'details'])->findOrFail($id);

        // Verifikasi akses: hanya payroll operator/admin unit/pegawai sendiri/superadmin
        $user = auth()->user();
        if (! $user) {
            abort(403);
        }
        if (! $this->canViewAllUnits($user)) {
            if ($user->isPayrollOperator()) {
                if (! $this->userCanAccessPegawai($penggajian->pegawai_id)) {
                    abort(403);
                }
            } elseif ($user->unit_sekolah_id) {
                if (! $penggajian->pegawai?->belongsToUnit($user->unit_sekolah_id)) {
                    abort(403);
                }
            } else {
                $peg = Pegawai::where('user_id', $user->id)->first();
                if (! $peg || $penggajian->pegawai_id !== $peg->id) {
                    abort(403);
                }
            }
        }

        $primaryUnit = $penggajian->pegawai?->units?->first(fn ($unit) => (bool) $unit->pivot?->is_primary)
            ?? $penggajian->pegawai?->units?->first();
        $letterhead = app(LaporanPdfService::class)->kopData($primaryUnit?->id);

        $pdf = Pdf::loadView('exports.pdf-slip', [
            'penggajian' => $penggajian,
            ...$letterhead,
        ])->setPaper('A4', 'portrait');

        $filename = DownloadFilename::person('Slip_Gaji', $penggajian->pegawai, $penggajian->periode_bulan, 'pdf');

        return $pdf->download($filename);
    }

    /**
     * Export daftar gaji untuk transfer bank (Excel) per periode (F3).
     */
    public function exportBank(Request $request)
    {
        $user = $request->user();
        abort_unless($user && $user->can('view_sensitive_data') && $this->isPayrollAdmin($user), 403, 'Akses ekspor rekening ditolak.');

        $request->validate([
            'periode_bulan' => ['required', 'regex:/^(0[1-9]|1[0-2])-\d{4}$/'],
        ]);

        $unitIds = $this->canViewAllUnits($user) ? null : $this->payrollUnitScope($user);

        return Excel::download(
            new TransferBankExport($request->periode_bulan, $unitIds),
            'transfer-bank-'.$request->periode_bulan.'.xlsx'
        );
    }

    public function markPaid($id)
    {
        $this->authorizePayrollModification();

        $penggajian = Penggajian::with('pegawai')->findOrFail($id);

        if (! $this->userCanAccessPegawai($penggajian->pegawai_id)) {
            abort(403, 'Akses ditolak.');
        }

        if ($penggajian->status !== 'finalized') {
            return redirect()->back()->withErrors(['error' => 'Hanya slip gaji berstatus FINALIZED yang bisa ditandai dibayar.']);
        }

        $penggajian->update(['status' => 'paid']);

        return redirect()->back()->with('message', 'Slip gaji berhasil ditandai DIBAYAR.');
    }

    /**
     * Hitung jumlah hari kerja dan kehadiran per status untuk pegawai.
     *
     * Logic:
     * 1. Count kehadiran berdasarkan status dari Presensi (hadir/telat/sakit/izin/cuti/alpa_manual)
     * 2. Calculate working days berdasarkan jadwal reguler / hari kerja unit (tanpa kuota)
     * 3. Auto-fill alpa: working days - (hadir + telat + sakit + izin + cuti + alpa_manual)
     *
     * @param  Pegawai  $pegawai  Pegawai yang dihitung kehadiran
     * @param  Collection  $attendanceByPegawai  Data presensi grouping
     * @param  Carbon  $periodeStart  Awal periode penggajian
     * @param  Carbon  $attendanceCutoff  Batas cut-off presensi
     * @param  array  $holidayMap  Map hari libur (buildHolidayWeekdayMap) untuk exclude libur
     * @param  Collection|null  $setengahCountByPegawai  Map hari ½ per pegawai
     * @param  Collection|null  $sakitSplitByPegawai  Map pegawai => [surat, tanpa_surat] (PresensiAggregator)
     * @return array<string,int|float> hadir/telat/alpa/sakit/izin/cuti/setengah (int), hadir_eq (weighted float), working_days
     */
    protected function computeAttendance(Pegawai $pegawai, $attendanceByPegawai, Carbon $periodeStart, Carbon $attendanceCutoff, array $holidayMap = [], $setengahCountByPegawai = null, $sakitSplitByPegawai = null, $alpaRowsByPegawai = null, ?array $uasCalendar = null): array
    {
        $pAtt = $attendanceByPegawai->get($pegawai->id, collect());
        $countHadir = (int) $pAtt->where('status', 'hadir')->sum('total');
        $countTelat = (int) $pAtt->where('status', 'telat')->sum('total');
        $countSakit = (int) $pAtt->where('status', 'sakit')->sum('total');
        $countIzin = (int) $pAtt->where('status', 'izin')->sum('total');
        $countCuti = (int) $pAtt->where('status', 'cuti')->sum('total');
        $countAlpaManual = $alpaRowsByPegawai instanceof Collection
            ? $this->countAlpaManualByMode($pegawai, $alpaRowsByPegawai->get($pegawai->id, collect()), $uasCalendar)
            : (int) $pAtt->where('status', 'alpa')->sum('total');

        $workingDays = $this->workingDaysByMode($pegawai, $periodeStart, $attendanceCutoff, $holidayMap, $uasCalendar);
        $presentOrLeave = $countHadir + $countTelat + $countSakit + $countIzin + $countCuti + $countAlpaManual;
        $countAlpa = $countAlpaManual + max(0, $workingDays - $presentOrLeave);
        $setengah = (int) ($setengahCountByPegawai[$pegawai->id] ?? 0);

        // Bobot kehadiran (unit utama ?? default). Sakit dibagi surat-dokter.
        // $setengah diasumsikan subset izin → pisah agar tidak dobel bobot.
        $bobot = $pegawai->unitUtama()?->bobotHadiran() ?? BobotKehadiran::DEFAULTS;
        $sakitSurat = min($countSakit, (int) ($sakitSplitByPegawai?->get($pegawai->id)['surat'] ?? 0));
        $sakitTanpa = $countSakit - $sakitSurat;
        $hadirEq = BobotKehadiran::hadirEq(
            $countHadir, $countTelat, $sakitSurat, $sakitTanpa, $countIzin, $setengah, $countCuti, $bobot
        );
        // Alpa bobotnya diperuntukkan rekap display; rate payroll tetap 0 (tidak masuk numerator).

        return [
            'hadir' => $countHadir,
            'telat' => $countTelat,
            'alpa' => $countAlpa,
            'sakit' => $countSakit,
            'sakit_surat' => $sakitSurat,
            'sakit_tanpa_surat' => $sakitTanpa,
            'izin' => $countIzin,
            'cuti' => $countCuti,
            'setengah' => $setengah,
            'hadir_eq' => $hadirEq,
            'working_days' => $workingDays,
        ];
    }

    private function workingDaysByMode(Pegawai $pegawai, Carbon $start, Carbon $end, array $holidayMap, ?array $uasCalendar = null): int
    {
        $unit = $pegawai->unitUtama();

        if ($pegawai->isPendidik()) {
            return $unit
                ? HariKerja::hariKerjaGuru($pegawai, $unit, $start, $end, $holidayMap, true, $uasCalendar)
                : 0;
        }

        // Non-guru: hitung hari operasi unit (tanggal jadwal bila ada, fallback
        // hari kerja unit), dikurangi libur — semantik HEAD.
        $total = 0;
        $seenHariUnit = [];
        foreach ($pegawai->jadwals as $jadwal) {
            if (in_array($jadwal->jenis_jadwal, ['lembur', 'piket'], true)) {
                continue;
            }

            $key = $jadwal->hari.'|'.$jadwal->unit_sekolah_id;
            if (isset($seenHariUnit[$key])) {
                continue;
            }
            $seenHariUnit[$key] = true;
            $total += max(0, $this->countWeekdayInRange(
                $jadwal->hari,
                $start,
                $end,
                $this->holidayCountFor($holidayMap, $jadwal->unit_sekolah_id, $jadwal->hari),
            ));
        }

        if ($total === 0 && $unit) {
            foreach (Pegawai::hariKerjaUnit($unit) as $hari) {
                $total += max(0, $this->countWeekdayInRange(
                    $hari,
                    $start,
                    $end,
                    $this->holidayCountFor($holidayMap, $unit->id, $hari),
                ));
            }
        }

        return $total;
    }

    private function countAlpaManualByMode(Pegawai $pegawai, Collection $rows, ?array $uasCalendar = null): int
    {
        if ($rows->isEmpty()) {
            return 0;
        }

        if (! $pegawai->isPendidik()) {
            return $rows->count();
        }

        return $rows->filter(function (array $row) use ($pegawai, $uasCalendar) {
            $tanggal = Carbon::parse($row['tanggal']);
            if (($row['keterangan'] ?? null) === 'Tidak hadir (otomatis)'
                && UasDutyCalendar::state($uasCalendar, $pegawai->id, $row['unit_sekolah_id'] ?? 0, $tanggal) === UasDutyCalendar::LIBUR) {
                return false;
            }
            if (! $pegawai->presensiHanyaJadwalPada($tanggal)) {
                return true;
            }

            $hari = $tanggal->locale('id')->translatedFormat('l');

            return $pegawai->jadwals->contains(
                fn ($jadwal) => $jadwal->hari === $hari && $jadwal->jenis_jadwal === 'mengajar'
            );
        })->count();
    }

    /**
     * Jumlah hari ½ per pegawai: izin disetujui berflag dalam periode
     * (dipotong tanggal cutoff + tanggal berkehadiran fisik).
     */
    protected function setengahCountByPegawai($pegawaiIds, Carbon $periodeStart, Carbon $attendanceCutoff, $activeDatesByPegawai): Collection
    {
        $rows = PengajuanIzin::whereIn('pegawai_id', $pegawaiIds instanceof Collection ? $pegawaiIds->all() : $pegawaiIds)
            ->where('status', 'disetujui')
            ->where('dihitung_setengah', true)
            ->whereDate('tanggal_mulai', '<=', $attendanceCutoff->toDateString())
            ->whereDate('tanggal_selesai', '>=', $periodeStart->toDateString())
            ->get(['pegawai_id', 'tanggal_mulai', 'tanggal_selesai']);

        return $rows->groupBy('pegawai_id')->map(function ($items, $pid) use ($periodeStart, $attendanceCutoff, $activeDatesByPegawai) {
            $active = $activeDatesByPegawai[$pid] ?? [];
            $days = [];
            foreach ($items as $r) {
                $s = max(Carbon::parse($r->tanggal_mulai)->startOfDay(), $periodeStart->copy()->startOfDay());
                $e = min(Carbon::parse($r->tanggal_selesai)->startOfDay(), $attendanceCutoff->copy()->startOfDay());
                for ($d = $s->copy(); $d->lte($e); $d->addDay()) {
                    $key = $d->format('Y-m-d');
                    if (! isset($active[$key])) {
                        $days[$key] = true;
                    }
                }
            }

            return count($days);
        });
    }

    /**
     * Potongan kehadiran harian — HANYA non-guru (baris virtual, komponen_gaji_id
     * NULL): (gaji_pokok ÷ hari kerja) × hari nol. Guru tidak dipotong kehadiran
     * (gajinya murni JP dihadiri × tarif).
     */
    protected function appendKehadiranAdjustments(Pegawai $pegawai, $pegawaiKomponens, $globalKomponens, array $counts, array &$details, string &$totalPotongan): void
    {
        if (in_array($pegawai->status_kepegawaian, $this->guruKodes(), true)) {
            return;
        }

        $setengah = (int) ($counts['setengah'] ?? 0);
        $workingDays = (int) ($counts['working_days'] ?? 0);
        $hadirEq = (float) ($counts['hadir_eq'] ?? ($counts['hadir'] + $counts['telat'] + $counts['sakit'] + $counts['cuti'] + 0.5 * $setengah));
        $hariNol = max(0, $workingDays - $hadirEq);
        if ($hariNol <= 0 || $workingDays <= 0) {
            return;
        }

        $gajiPokok = $this->findKomponenByKode($globalKomponens, 'gaji_pokok', [], $pegawai);
        if (! $gajiPokok) {
            return;
        }
        $base = $this->resolveFixedNominal($gajiPokok, $pegawaiKomponens);
        if ($base <= 0) {
            return;
        }

        $potongan = round($base / $workingDays * $hariNol, 2);
        if ($potongan <= 0) {
            return;
        }
        $details[] = [
            'komponen_gaji_id' => null,
            'nama_komponen' => sprintf(
                'Potongan Kehadiran — (Rp %s ÷ %d hari × %s hari)',
                number_format($base, 0, ',', '.'),
                $workingDays,
                $this->fmtId($hariNol)
            ),
            'tipe' => 'potongan',
            'nominal' => $potongan,
            'calculation' => $this->calculationSnapshot('Potongan', 'Gaji pokok ÷ hari kerja × hari tidak dibayar',
                'Rp '.number_format($base, 2, ',', '.').' ÷ '.$workingDays.' hari × '.$hariNol.' hari',
                'Hari tidak dibayar = hari kerja dikurangi nilai kehadiran berbobot. Batas periode mengikuti tanggal perhitungan payroll.', $potongan),
            'is_taxable' => false,
        ];
        $totalPotongan = bcadd($totalPotongan, (string) $potongan, 2);
    }

    /**
     * Nominal fixed: override pivot per pegawai menang, else nilai_default.
     * Pola yang sama dipakai semua cabang fixed/rate agar konsisten.
     */
    protected function resolveFixedNominal(KomponenGaji $komponen, $pegawaiKomponens): float
    {
        if ($pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null) {
            return (float) $pegawaiKomponens[$komponen->id]->pivot->nominal;
        }

        return (float) ($komponen->nilai_default ?? 0);
    }

    /**
     * Nama baris detail. Transport diberi keterangan (N × Rp rate); sisanya
     * nama komponen apa adanya.
     */
    protected function detailNama(KomponenGaji $komponen, Pegawai $pegawai, $pegawaiKomponens, $kantorDaysByPegawai, $attendedJadwalByPegawai, $piketSubmittedByPegawai = null): string
    {
        if ($komponen->kode === 'transport_harian') {
            $hari = $kantorDaysByPegawai[$pegawai->id] ?? [];

            return sprintf(
                'Transport (%d × Rp %s)',
                count($hari),
                number_format($this->resolveFixedNominal($komponen, $pegawaiKomponens), 0, ',', '.')
            );
        }

        return $komponen->nama;
    }

    /** Format angka gaya Indonesia: 17,5 (bukan 17.5), bulat tanpa koma. */
    protected function fmtId(float $n): string
    {
        $s = number_format(round($n, 1), 1, ',', '.');

        return str_ends_with($s, ',0') ? substr($s, 0, -2) : $s;
    }

    /**
     * Prepare education allowance inputs in bulk before payroll transaction.
     * Missing primary unit, point, or applicable unit tariff blocks generation.
     *
     * @return array{amounts: array<int, float>, details: array<int, array>, issues: list<string>, employees: list<array{id: int, nama: string, reason: string}>}
     */
    private function educationPayrollContext(Collection $pegawais, ?int $selectedUnitId, Carbon $periodeStart): array
    {
        $levels = EducationLevel::orderBy('urutan')->get()->keyBy('kode');
        $employeeInputs = [];
        $payrollUnitIds = [];
        $missingPrimaryCount = 0;
        $missingPointValues = [];
        $employeeIssues = [];

        foreach ($pegawais as $pegawai) {
            if ($selectedUnitId) {
                $unit = $pegawai->units->firstWhere('id', $selectedUnitId);
            } else {
                $primaryUnits = $pegawai->units->filter(fn ($item) => (bool) $item->pivot?->is_primary);
                $unit = $primaryUnits->count() === 1 ? $primaryUnits->first() : null;
            }

            if (! $unit) {
                $missingPrimaryCount++;
                $employeeIssues[] = ['id' => $pegawai->id, 'nama' => $pegawai->nama_lengkap,
                    'reason' => 'Unit utama belum ditentukan. Periksa penempatan unit pegawai.'];

                continue;
            }

            $levelCode = EducationLevel::canonicalCode($pegawai->pendidikan_terakhir);
            $level = $levelCode ? $levels->get($levelCode) : null;
            if (! $level || $level->poin === null) {
                $label = trim((string) $pegawai->pendidikan_terakhir) ?: '(kosong)';
                $missingPointValues[$label] = ($missingPointValues[$label] ?? 0) + 1;
                $employeeIssues[] = [
                    'id' => $pegawai->id, 'nama' => $pegawai->nama_lengkap,
                    'reason' => $label === '(kosong)' ? 'Pendidikan terakhir belum diisi.'
                        : (! $level ? "Pendidikan terakhir belum dikenali: $label. Periksa data pendidikannya."
                            : "Poin pendidikan $label belum diatur di Penggajian → Pendidikan."),
                ];

                continue;
            }

            $employeeInputs[$pegawai->id] = [
                'unit_id' => (int) $unit->id,
                'unit_name' => $unit->nama,
                'level_name' => $level->nama,
                'points' => (int) $level->poin,
            ];
            $payrollUnitIds[] = (int) $unit->id;
        }

        $rateUnitIds = array_values(array_unique($payrollUnitIds));
        $rates = collect();
        if ($rateUnitIds) {
            $latestRates = DB::table('unit_education_rates')
                ->select('unit_sekolah_id')
                ->selectRaw('MAX(berlaku_mulai) as latest_date')
                ->whereIn('unit_sekolah_id', $rateUnitIds)
                ->whereDate('berlaku_mulai', '<=', $periodeStart->toDateString())
                ->groupBy('unit_sekolah_id');

            $rates = UnitEducationRate::query()
                ->joinSub($latestRates, 'latest_rates', function ($join) {
                    $join->on('unit_education_rates.unit_sekolah_id', '=', 'latest_rates.unit_sekolah_id')
                        ->on('unit_education_rates.berlaku_mulai', '=', 'latest_rates.latest_date');
                })
                ->get(['unit_education_rates.id', 'unit_education_rates.unit_sekolah_id', 'unit_education_rates.tarif_per_poin', 'unit_education_rates.berlaku_mulai'])
                ->keyBy('unit_sekolah_id');
        }

        $amounts = [];
        $details = [];
        $missingRates = [];
        foreach ($employeeInputs as $pegawaiId => $input) {
            $rate = $rates->get($input['unit_id']);
            if (! $rate) {
                $missingRates[$input['unit_id']] = $input['unit_name'];

                continue;
            }

            $rateValue = (float) $rate->tarif_per_poin;
            $amounts[$pegawaiId] = round($input['points'] * $rateValue, 2);
            $details[$pegawaiId] = $input + ['rate' => $rateValue];
        }

        $issues = [];
        if ($missingPrimaryCount > 0) {
            $issues[] = $selectedUnitId
                ? "$missingPrimaryCount pegawai tidak terhubung dengan unit yang dipilih. Periksa penempatan unit pegawai."
                : "$missingPrimaryCount pegawai tidak memiliki tepat satu unit utama. Tetapkan satu unit utama sebelum payroll semua unit.";
        }
        if ($missingPointValues) {
            $count = array_sum($missingPointValues);
            $issues[] = "Data pendidikan $count pegawai perlu diperiksa. Lihat nama dan alasan pada daftar di bawah.";
        }
        if ($missingRates) {
            $unitNames = implode(', ', array_values($missingRates));
            $issues[] = "Tarif per poin belum berlaku pada periode payroll untuk unit: $unitNames. Tambahkan tarif dengan tanggal berlaku yang sesuai di Penggajian → Pendidikan.";
        }

        return ['amounts' => $amounts, 'details' => $details, 'issues' => $issues, 'employees' => $employeeIssues];
    }

    private function educationDetailName(array $detail): string
    {
        $rate = number_format($detail['rate'], 0, ',', '.');

        return "Tunjangan Pendidikan ({$detail['level_name']}, {$detail['points']} poin × Rp{$rate} · {$detail['unit_name']})";
    }

    /**
     * Hitung nominal satu komponen gaji untuk pegawai pada periode tertentu.
     *
     * Mendukung beberapa jenis komponen:
     * - fixed: Override pegawai komponen nominal → nilai_default
     * - persentase: Hitung dari gaji pokok (base salary)
     * - dinamis_kehadiran: Rate × count (hadir/telat/alpa/sakit/izin/cuti/tunjangan)
     * - dinamis_masa_bakti: Lookup pada SkalaMasaBakti berdasarkan masa kerja
     * - dinamis_jam_mengajar: Rate × total jam jadwal dalam periode
     * - dinamis_lembur: Rate × total jam lembur disetujui
     * - dinamis_jabatan: Jumlah nominal mapping komponen-jabatan utk semua jabatan pegawai
     *
     * @param  KomponenGaji  $komponen  Komponen gaji yang dihitung
     * @param  Pegawai  $pegawai  Pegawai yang dihitung gajinya
     * @param  Collection  $pegawaiKomponens  Komponen spesifik pegawai (pivot data)
     * @param  Collection  $globalKomponens  Semua komponen gaji aktif
     * @param  array  $counts  Array kehadiran per status dari computeAttendance
     * @param  Collection  $skalas  Skala masa bakti diurut descending
     * @param  Carbon  $periodeEnd  Akhir periode penggajian
     * @param  Carbon  $periodeStart  Awal periode penggajian
     * @param  Carbon  $attendanceCutoff  Batas cut-off presensi (untuk periode current)
     * @param  Collection|null  $lemburByPegawai  Data presensi lembur (prefetched)
     * @param  Collection|null  $sakitProrata  Total persen bayar per pegawai utk status sakit
     * @param  Collection|null  $presentDays  Jumlah hari kalender hadir/telat per pegawai (dedup per tanggal)
     * @param  Collection|null  $attendedJadwalByPegawai  Map pegawai_id => [jadwal_id => jumlah hadir]
     * @param  array  $holidayMap  Map hari libur untuk exclude libur di sesi mengajar
     * @param  Collection|null  $piketSubmittedByPegawai  Jumlah laporan piket terkirim per pegawai
     * @param  Collection|null  $harianPagiByPegawai  Map pegawai_id => [tanggal => jam_masuk paling awal]
     * @return float nominal komponen gaji
     */
    protected function computeComponentNominal(KomponenGaji $komponen, Pegawai $pegawai, $pegawaiKomponens, $globalKomponens, array $counts, $skalas, Carbon $periodeEnd, Carbon $periodeStart, Carbon $attendanceCutoff, $lemburByPegawai = null, $sakitProrata = null, $presentDays = null, $attendedJadwalByPegawai = null, array $holidayMap = [], $jabatanRatesByKomponen = null, $kantorDaysByPegawai = null, float $totalTaxable = 0, float $totalPendapatan = 0, $piketSubmittedByPegawai = null, $harianPagiByPegawai = null, array $educationAmounts = []): float
    {
        $this->componentCalculation = null;
        $nominal = 0;

        // Filter by grup status kepegawaian (group-key, bukan kode individual):
        // 'tetap'/'honorer' = grup tetap/non-tetap; 'guru'/'non_guru' = grup guru.
        // Nilai legacy di DB tetap valid — match via flag tabel referensi.
        if ($komponen->applies_to_status_kepegawaian) {
            $kode = $pegawai->status_kepegawaian;
            $cocok = match ($komponen->applies_to_status_kepegawaian) {
                'tetap' => in_array($kode, $this->tetapKodes(), true),
                'honorer' => ! in_array($kode, $this->tetapKodes(), true),
                'guru' => in_array($kode, $this->guruKodes(), true),
                'non_guru' => ! in_array($kode, $this->guruKodes(), true),
                default => true,
            };
            if (! $cocok) {
                return 0;
            }
        }

        if ($komponen->jenis === 'fixed') {
            $this->componentCalculation = $this->calculationSnapshot('Tunjangan & pendapatan lain', 'Nominal yang ditetapkan',
                'Rp '.number_format($this->resolveFixedNominal($komponen, $pegawaiKomponens), 2, ',', '.'),
                'Nominal khusus pegawai jika diisi; jika tidak, nominal komponen saat draft dibuat.', $this->resolveFixedNominal($komponen, $pegawaiKomponens));
            if ($pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null) {
                $nominal = $pegawaiKomponens[$komponen->id]->pivot->nominal;
            } else {
                $nominal = $komponen->nilai_default ?? 0;
            }
        } elseif ($komponen->jenis === 'persentase') {
            // Dasar persentase: 'gaji_pokok' (default/legacy), 'taxable' (penghasilan
            // kena pajak — PPh 21), atau 'total_pendapatan' (bruto).
            $baseKind = $komponen->persentase_base ?: 'gaji_pokok';
            if ($baseKind === 'taxable') {
                $base = $totalTaxable;
            } elseif ($baseKind === 'total_pendapatan') {
                $base = $totalPendapatan;
            } else {
                $gajiPokok = $this->findKomponenByKode($globalKomponens, 'gaji_pokok', ['Gaji Pokok', 'Basic Salary'], $pegawai);
                $base = $gajiPokok ? $this->resolveFixedNominal($gajiPokok, $pegawaiKomponens) : 0;
            }
            $nominal = ($komponen->nilai_default / 100) * $base;
            $this->componentCalculation = $this->calculationSnapshot($komponen->tipe === 'potongan' ? 'Potongan' : 'Tunjangan & pendapatan lain', 'Dasar × persentase',
                'Rp '.number_format($base, 2, ',', '.').' × '.$komponen->nilai_default.'%',
                'Dasar persentase: '.($komponen->persentase_base ?: 'gaji_pokok').'. Nilai disimpan saat draft dibuat.', $nominal);
        } elseif ($komponen->jenis === 'dinamis_kehadiran') {
            // Transport harian: tarif × hari kantor-masuk (bukan semua hadir).
            // Override pivot menang sebagai TARIF (bukan nominal flat) — jenis
            // ini dibayar per hari, jadi tetap dikali hari.
            if ($komponen->kode === 'transport_harian') {
                $rateHarian = $this->resolveFixedNominal($komponen, $pegawaiKomponens);
                $hariKantor = $kantorDaysByPegawai && isset($kantorDaysByPegawai[$pegawai->id])
                    ? count($kantorDaysByPegawai[$pegawai->id])
                    : 0;

                $this->componentCalculation = $this->calculationSnapshot('Transport', 'Hari kantor tercatat × tarif/hari',
                    $hariKantor.' hari × Rp '.number_format($rateHarian, 2, ',', '.'),
                    'Tanggal masuk kantor yang memenuhi aturan payroll saat draft dibuat, dihitung sekali per tanggal.', $rateHarian * $hariKantor,
                    ['days' => $hariKantor, 'rate' => $rateHarian]);

                return (float) ($rateHarian * $hariKantor);
            }

            $rate = $pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null
                ? $pegawaiKomponens[$komponen->id]->pivot->nominal
                : ($komponen->nilai_default ?? 0);

            $quantity = 0;
            $multiplier = 1;
            if ($this->isKehadiranType($komponen, 'kehadiran_telat', ['telat'])) {
                $quantity = $counts['telat'];
                $nominal = $rate * $counts['telat'];
            } elseif ($this->isKehadiranType($komponen, 'kehadiran_alpa', ['alpa'])) {
                $quantity = $counts['alpa'];
                $nominal = $rate * $counts['alpa'];
            } elseif ($this->isKehadiranType($komponen, 'kehadiran_sakit', ['sakit'])) {
                // Potongan/honor sakit hanya atas hari TANPA surat dokter
                // (dengan surat dianggap tetap bayaran penuh via bobot).
                $sakitTanpa = (int) ($counts['sakit_tanpa_surat'] ?? $counts['sakit']);
                $quantity = $sakitTanpa;
                $multiplier = ($sakitProrata && $sakitTanpa > 0 && $sakitProrata->has($pegawai->id))
                    ? min(1, (int) $sakitProrata[$pegawai->id] / ($counts['sakit'] * 100))
                    : 1;
                $nominal = $rate * $sakitTanpa * $multiplier;
            } elseif ($this->isKehadiranType($komponen, 'kehadiran_izin', ['izin'])) {
                $quantity = $counts['izin'];
                $nominal = $rate * $counts['izin'];
            } elseif ($this->isKehadiranType($komponen, 'kehadiran_cuti', ['cuti'])) {
                $quantity = $counts['cuti'];
                $nominal = $rate * $counts['cuti'];
            } elseif ($this->isKehadiranType($komponen, 'tunjangan_kehadiran', ['makan', 'transport', 'hadir'])) {
                // Dibayar 1x per hari kalender (dedup per tanggal), bukan per record jadwal.
                $present = $presentDays && isset($presentDays[$pegawai->id])
                    ? (int) $presentDays[$pegawai->id]
                    : $counts['hadir'] + $counts['telat'];
                $nominal = $rate * $present;
                $quantity = $present;
            } else {
                $nominal = 0;
            }
            $this->componentCalculation = $this->calculationSnapshot($komponen->tipe === 'potongan' ? 'Potongan' : 'Tunjangan & pendapatan lain',
                'Hari sesuai aturan × tarif/hari'.($multiplier !== 1 ? ' × faktor pembayaran' : ''),
                $quantity.' hari × Rp '.number_format((float) $rate, 2, ',', '.').($multiplier !== 1 ? ' × '.$multiplier : ''),
                'Hari dihitung menurut jenis komponen '.$komponen->nama.' dan aturan kehadiran saat draft dibuat.', (float) $nominal);
        } elseif ($komponen->jenis === 'dinamis_masa_bakti') {
            if ($pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null) {
                $nominal = $pegawaiKomponens[$komponen->id]->pivot->nominal;
            } else {
                if ($pegawai->tmt_mengajar) {
                    $joinDate = Carbon::parse($pegawai->tmt_mengajar);
                    $yearsOfService = $joinDate->diffInYears($periodeEnd);

                    $skala = $skalas->first(function ($item) use ($yearsOfService) {
                        return $item->masa_kerja_tahun <= $yearsOfService;
                    });
                    $nominal = $skala ? $skala->nominal_gaji : 0;
                } else {
                    $nominal = 0;
                }
            }
        } elseif ($komponen->jenis === 'dinamis_jam_mengajar') {
            $rate = $pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null
                ? $pegawaiKomponens[$komponen->id]->pivot->nominal
                : ($komponen->nilai_default ?? 0);

            $syarat = $komponen->syarat_bayar_jam_mengajar ?: 'hanya_hadir';

            $attendedJadwalIds = $attendedJadwalByPegawai && isset($attendedJadwalByPegawai[$pegawai->id])
                ? $attendedJadwalByPegawai[$pegawai->id]
                : collect();
            $harianPagi = $harianPagiByPegawai && isset($harianPagiByPegawai[$pegawai->id])
                ? $harianPagiByPegawai[$pegawai->id]
                : [];
            $firstStartByHari = $pegawai->jadwals
                ->where('jenis_jadwal', 'mengajar')
                ->groupBy('hari')
                ->map(fn ($rows) => substr((string) $rows->min('jam_mulai'), 0, 8))
                ->all();

            $totalHoursMonthly = 0;
            foreach ($pegawai->jadwals as $jadwal) {
                // Hanya JP mengajar. Piket/ekskul/shift punya komponen sendiri.
                if ($jadwal->jenis_jadwal !== 'mengajar') {
                    continue;
                }
                $unit = $jadwal->unitSekolah;
                if ($komponen->unit_sekolah_id && (! $unit || $unit->id !== $komponen->unit_sekolah_id)) {
                    continue;
                }
                $mulai = Carbon::parse($jadwal->jam_mulai);
                $selesai = Carbon::parse($jadwal->jam_selesai);
                $durasiJp = (int) ($unit->durasi_jp ?? 45);
                if ($durasiJp <= 0) {
                    $durasiJp = 45;
                }
                $sessionHours = $mulai->diffInMinutes($selesai) / $durasiJp;

                if (in_array($syarat, ['hadir_harian', 'hadir_harian_pagi'], true)) {
                    $count = $this->countHarianPaid(
                        $jadwal,
                        $harianPagi,
                        $firstStartByHari,
                        $periodeStart,
                        $attendanceCutoff,
                        $holidayMap,
                        $syarat === 'hadir_harian_pagi',
                    );
                } else {
                    $count = $syarat === 'hanya_hadir'
                        ? ($attendedJadwalIds[$jadwal->id] ?? 0)
                        : max(0, $this->countWeekdayInRange(
                            $jadwal->hari, $periodeStart, $attendanceCutoff,
                            $this->holidayCountFor($holidayMap, $jadwal->unit_sekolah_id, $jadwal->hari)
                        ));
                }

                $totalHoursMonthly += $sessionHours * $count;
            }
            $nominal = $rate * $totalHoursMonthly;
            $this->componentCalculation = $this->calculationSnapshot('Honor kerja', 'JP dibayar bulan ini × tarif/JP',
                number_format($totalHoursMonthly, 4, ',', '.').' JP × Rp '.number_format((float) $rate, 2, ',', '.'),
                'JP dari jadwal dan syarat bayar: '.$syarat.'. Periode '.$periodeStart->toDateString().' sampai '.$attendanceCutoff->toDateString().'. Ini JP bulanan, bukan beban JP mingguan.', $nominal,
                ['quantity' => $totalHoursMonthly, 'quantity_unit' => 'JP/bulan', 'rate' => $rate]);
        } elseif ($komponen->jenis === 'dinamis_lembur') {
            $rate = $pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null
                ? $pegawaiKomponens[$komponen->id]->pivot->nominal
                : ($komponen->nilai_default ?? 0);

            $totalMinutes = 0;
            if ($lemburByPegawai && $lemburByPegawai->has($pegawai->id)) {
                $totalMinutes = $lemburByPegawai[$pegawai->id]
                    ->sum(fn ($p) => Carbon::parse($p->jam_masuk)->diffInMinutes(Carbon::parse($p->jam_keluar)));
            }

            $nominal = $rate * ($totalMinutes / 60);
        } elseif ($komponen->jenis === 'dinamis_jabatan') {
            // Override manual per pegawai menang (pola komponen lain).
            if ($pegawaiKomponens->has($komponen->id) && $pegawaiKomponens[$komponen->id]->pivot->nominal !== null) {
                $nominal = $pegawaiKomponens[$komponen->id]->pivot->nominal;
            } else {
                // Rangkap jabatan = jumlahkan semua mapping yang cocok (full).
                $jabatanIds = $pegawai->jabatans->pluck('id')->unique()->all();
                $rates = $jabatanRatesByKomponen && isset($jabatanRatesByKomponen[$komponen->id])
                    ? $jabatanRatesByKomponen[$komponen->id]
                    : collect();
                $nominal = $rates->whereIn('jabatan_id', $jabatanIds)->sum('nominal');
            }
            $this->componentCalculation = $this->calculationSnapshot('Tunjangan & pendapatan lain', 'Jumlah tunjangan jabatan yang berlaku',
                'Rp '.number_format((float) $nominal, 2, ',', '.'),
                'Jumlah tarif jabatan pegawai saat draft dibuat, atau nominal khusus pegawai jika ditetapkan.', (float) $nominal);
        } elseif ($komponen->jenis === 'dinamis_piket') {
            $rate = $this->resolveFixedNominal($komponen, $pegawaiKomponens);

            // Penyebut = pertemuan piket nyata bulan itu (mis. 5 Senin), minus
            // libur. Dibayar rasio, dibatasi 1 JP/bulan.
            $dijadwalkan = 0;
            $seenPiket = [];
            foreach ($pegawai->jadwals as $jadwal) {
                if ($jadwal->jenis_jadwal !== 'piket') {
                    continue;
                }
                if ($komponen->unit_sekolah_id && $jadwal->unit_sekolah_id !== $komponen->unit_sekolah_id) {
                    continue;
                }
                $key = $jadwal->hari.'|'.$jadwal->unit_sekolah_id;
                if (isset($seenPiket[$key])) {
                    continue;
                }
                $seenPiket[$key] = true;
                $dijadwalkan += max(0, $this->countWeekdayInRange(
                    $jadwal->hari, $periodeStart, $attendanceCutoff,
                    $this->holidayCountFor($holidayMap, $jadwal->unit_sekolah_id, $jadwal->hari)
                ));
            }
            if ($dijadwalkan <= 0) {
                return 0;
            }

            // Numerator = laporan piket submitted (akuntabilitas harian piket).
            $hadir = $piketSubmittedByPegawai ? ($piketSubmittedByPegawai[$pegawai->id] ?? 0) : 0;
            $nominal = $rate * min(1.0, $hadir / $dijadwalkan);
        } elseif ($komponen->jenis === 'dinamis_ekskul') {
            if (! $komponen->mata_pelajaran_id) {
                return 0;
            }
            $rate = $this->resolveFixedNominal($komponen, $pegawaiKomponens);
            $attendedJadwalIds = $attendedJadwalByPegawai && isset($attendedJadwalByPegawai[$pegawai->id])
                ? $attendedJadwalByPegawai[$pegawai->id]
                : collect();

            // Pertemuan ekskul dihadiri (identitas ekskul = mata pelajaran).
            $pertemuan = 0;
            foreach ($pegawai->jadwals as $jadwal) {
                if ($jadwal->jenis_jadwal !== 'ekskul') {
                    continue;
                }
                if ((int) ($jadwal->pegawaiMapel?->mata_pelajaran_id) !== (int) $komponen->mata_pelajaran_id) {
                    continue;
                }
                if ($komponen->unit_sekolah_id && $jadwal->unit_sekolah_id !== $komponen->unit_sekolah_id) {
                    continue;
                }
                $pertemuan += (int) ($attendedJadwalIds[$jadwal->id] ?? 0);
            }

            $nominal = min($rate * $pertemuan, self::EKSKUL_CAP_NOMINAL);
        } elseif ($komponen->jenis === 'dinamis_pendidikan') {
            $nominal = $educationAmounts[$pegawai->id] ?? 0;
        } elseif ($komponen->jenis === 'dinamis_pengawasan') {
            $rate = $this->resolveFixedNominal($komponen, $pegawaiKomponens);
            $attendedJadwalIds = $attendedJadwalByPegawai && isset($attendedJadwalByPegawai[$pegawai->id])
                ? $attendedJadwalByPegawai[$pegawai->id]
                : collect();

            $sesiHadir = 0;
            foreach ($pegawai->jadwals as $jadwal) {
                if ($jadwal->jenis_jadwal !== 'pengawas_ujian') {
                    continue;
                }
                if ($komponen->unit_sekolah_id && (int) $jadwal->unit_sekolah_id !== (int) $komponen->unit_sekolah_id) {
                    continue;
                }
                $sesiHadir += (int) ($attendedJadwalIds[$jadwal->id] ?? 0);
            }

            $nominal = $rate * $sesiHadir;
        } elseif ($komponen->jenis === 'lookup_reference') {
            $refType = $komponen->payrollReferenceType;
            if (! $refType) {
                return 0;
            }

            $refKey = $this->resolveReferenceKey($refType->source_field, $pegawai);
            if ($refKey === null || $refKey === '') {
                return 0;
            }

            $nominal = $komponen->referenceValues
                ->first(fn ($v) => (string) $v->reference_key === (string) $refKey && (int) $v->payroll_reference_type_id === (int) $refType->id)
                ?->nominal ?? 0;
        }

        return (float) $nominal;
    }

    protected function calculationSnapshot(string $group, string $formula, string $equation, string $source, float $amount, array $inputs = []): array
    {
        return ['group' => $group, 'formula' => $formula, 'equation' => $equation, 'source' => $source, 'amount' => round($amount, 2), 'inputs' => $inputs];
    }

    /**
     * Whitelist kolom Pegawai yang boleh dipakai untuk lookup_reference.
     * Cegah akses kolom sensitif (password, email, dll) via FE.
     */
    public static function referenceSourceFields(): array
    {
        return [
            'jenis_kelamin',
            'status_pernikahan',
            'status_kepegawaian',
            'tmt_mengajar',
        ];
    }

    private function resolveReferenceKey(string $sourceField, Pegawai $pegawai): ?string
    {
        if (! in_array($sourceField, self::referenceSourceFields(), true)) {
            return null;
        }

        $value = $pegawai->{$sourceField};

        if ($value === null || $value === '') {
            return null;
        }

        return (string) $value;
    }

    /**
     * Helper untuk mencari komponen berdasarkan kode dengan fallback ke pattern matching nama.
     * Ini backward compatibility untuk komponen yang sudah ada sebelum migration.
     *
     * @param  Collection  $komponens  Collection komponen yang dicari
     * @param  string  $targetKode  Kode target (primary lookup)
     * @param  array  $namePatterns  Array pattern untuk stripos fallback (opsional)
     * @param  Pegawai|null  $pegawai  Pegawai (untuk filter unit_sekolah_id)
     * @return Komponen|null Komponen yang ditemukan atau null
     */
    private function findKomponenByKode($komponens, string $targetKode, array $namePatterns = [], $pegawai = null): ?KomponenGaji
    {
        if ($pegawai && $pegawai->units->isNotEmpty()) {
            $unitIds = $pegawai->units->sortByDesc('pivot.is_primary')->pluck('id')->toArray();

            foreach ($unitIds as $uid) {
                $komponen = $komponens->first(fn ($k) => $k->kode === $targetKode && $k->unit_sekolah_id === $uid);
                if ($komponen) {
                    return $komponen;
                }
            }
        }

        $komponen = $komponens->first(fn ($k) => $k->kode === $targetKode && is_null($k->unit_sekolah_id));
        if ($komponen) {
            return $komponen;
        }

        if (! empty($namePatterns)) {
            if ($pegawai && $pegawai->units->isNotEmpty()) {
                $unitIds = $pegawai->units->sortByDesc('pivot.is_primary')->pluck('id')->toArray();
                foreach ($unitIds as $uid) {
                    foreach ($namePatterns as $pattern) {
                        $komponen = $komponens->first(fn ($k) => $k->unit_sekolah_id === $uid && stripos($k->nama, $pattern) !== false);
                        if ($komponen) {
                            return $komponen;
                        }
                    }
                }
            }

            foreach ($namePatterns as $pattern) {
                $komponen = $komponens->first(fn ($k) => is_null($k->unit_sekolah_id) && stripos($k->nama, $pattern) !== false);
                if ($komponen) {
                    return $komponen;
                }
            }
        }

        return null;
    }

    /**
     * Helper untuk mengecek apakah komponen adalah jenis kehadiran tertentu.
     * Prioritas kode > pattern nama untuk backward compatibility.
     *
     * @param  KomponenGaji  $komponen  Komponen yang dicek
     * @param  string  $targetKode  Kode target (primary)
     * @param  array  $namePatterns  Array pattern untuk stripos fallback (opsional)
     * @return bool true jika komponen match target type
     */
    private function isKehadiranType(KomponenGaji $komponen, string $targetKode, array $namePatterns = []): bool
    {
        // Priority 1: Kode exact match
        if ($komponen->kode === $targetKode) {
            return true;
        }

        // Priority 2: Pattern matching nama (backward compatibility)
        if (! empty($namePatterns)) {
            foreach ($namePatterns as $pattern) {
                if (stripos($komponen->nama, $pattern) !== false) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Hitung jumlah hari tertentu (nama Indonesia) dalam rentang tanggal [start, end].
     * Optimized: O(1) formula daripada loop O(n).
     *
     * @param  int  $exclude  Jumlah hari libur di weekday yg sama dalam rentang (dikurangi).
     */
    protected function countWeekdayInRange(string $hari, Carbon $start, Carbon $end, int $exclude = 0): int
    {
        $map = [
            'Minggu' => 0, 'Senin' => 1, 'Selasa' => 2, 'Rabu' => 3,
            'Kamis' => 4, 'Jumat' => 5, 'Sabtu' => 6,
        ];
        $target = $map[$hari] ?? null;
        if ($target === null || $start->gt($end)) {
            return 0;
        }

        $totalDays = $start->diffInDays($end) + 1;
        $fullWeeks = intdiv($totalDays, 7);
        $remainderDays = $totalDays % 7;

        $count = $fullWeeks;

        $startDayOfWeek = $start->dayOfWeek;
        for ($i = 0; $i < $remainderDays; $i++) {
            if ((($startDayOfWeek + $i) % 7) === $target) {
                $count++;
            }
        }

        return max(0, $count - $exclude);
    }

    /**
     * Bangun map hari libur → count per weekday, dipisah nasional & per-unit.
     * Satu query untuk seluruh run payroll (hindari N+1 per pegawai/jadwal).
     *
     * @param  array  $unitIds  Unit yang relevan (dari pegawai terpilih)
     * @return array{static: array<string,int>, units: array<int, array<string,int>>}
     */
    protected function buildHolidayWeekdayMap(array $unitIds, Carbon $start, Carbon $end): array
    {
        $rows = HariLibur::whereBetween('tanggal', [$start->toDateString(), $end->toDateString()])
            ->where(function ($q) use ($unitIds) {
                $q->whereNull('unit_sekolah_id');
                if ($unitIds) {
                    $q->orWhereIn('unit_sekolah_id', $unitIds);
                }
            })
            ->get(['tanggal', 'unit_sekolah_id']);

        $idMap = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        $national = [];
        $units = [];
        $nationalDates = [];
        $unitDates = [];
        foreach ($rows as $h) {
            $date = Carbon::parse($h->tanggal)->toDateString();
            $wd = $idMap[(int) Carbon::parse($h->tanggal)->dayOfWeek];
            if ($h->unit_sekolah_id === null) {
                $national[$wd] = ($national[$wd] ?? 0) + 1;
                $nationalDates[$date] = true;
            } else {
                $units[$h->unit_sekolah_id][$wd] = ($units[$h->unit_sekolah_id][$wd] ?? 0) + 1;
                $unitDates[$h->unit_sekolah_id][$date] = true;
            }
        }

        return [
            'national' => $national,
            'units' => $units,
            'national_dates' => $nationalDates,
            'unit_dates' => $unitDates,
        ];
    }

    /**
     * Jumlah hari libur (nasional + unit terkait) yang jatuh pada weekday & unit tertentu.
     */
    protected function holidayCountFor(array $holidayMap, ?int $unitId, string $hari): int
    {
        return (int) ($holidayMap['national'][$hari] ?? 0)
            + (int) ($holidayMap['units'][$unitId][$hari] ?? 0);
    }

    protected function isHolidayDate(array $holidayMap, ?int $unitId, string $date): bool
    {
        return isset($holidayMap['national_dates'][$date])
            || ($unitId !== null && isset($holidayMap['unit_dates'][$unitId][$date]));
    }

    /**
     * Jumlah JP terbayar untuk aturan hadir harian. Mode pagi mewajibkan
     * presensi sebelum JP pertama (plus toleransi mengajar unit); mode biasa
     * cukup ada presensi hadir/telat pada tanggal tersebut.
     */
    protected function countHarianPaid(Jadwal $jadwal, array $harianPagi, array $firstStartByHari, Carbon $start, Carbon $end, array $holidayMap, bool $sebelumJpPertama): int
    {
        $count = 0;
        $firstStart = $firstStartByHari[$jadwal->hari] ?? null;
        $toleransi = $jadwal->unitSekolah?->toleransiMengajarMenit() ?? 0;

        for ($date = $start->copy(); $date->lte($end); $date->addDay()) {
            if ($date->locale('id')->translatedFormat('l') !== $jadwal->hari) {
                continue;
            }

            $tanggal = $date->toDateString();
            if ($this->isHolidayDate($holidayMap, $jadwal->unit_sekolah_id, $tanggal)) {
                continue;
            }

            $jamMasuk = $harianPagi[$tanggal] ?? null;
            if ($jamMasuk === null) {
                continue;
            }

            if ($sebelumJpPertama) {
                if (! $firstStart || Carbon::parse($jamMasuk)->gt(Carbon::parse($firstStart)->addMinutes($toleransi))) {
                    continue;
                }
            }

            $count++;
        }

        return $count;
    }

    /**
     * Authorize user untuk aksi payroll modification (finalize, destroy, markPaid).
     * Harus payroll admin (operator jabatan / admin unit lama) dan BUKAN superadmin
     * (view_all_units) — superadmin hanya memantau, tidak boleh mengunci/mengubah.
     *
     * @throws AuthorizationException
     */
    private function authorizePayrollModification(): void
    {
        $user = auth()->user();
        if (! $user || ! $this->isPayrollAdmin($user)) {
            abort(403, 'Akses ditolak.');
        }

        if ($this->canViewAllUnits($user)) {
            abort(403, 'Hanya Admin Unit yang berhak.');
        }
    }

    /**
     * User adalah payroll admin: punya permission `view_payroll` (superadmin)
     * atau jabatan operator payroll (`is_payroll_operator`).
     */
    private function isPayrollAdmin(?User $user): bool
    {
        return $user && ($user->can('view_payroll') || $user->hasRole('superadmin') || $user->isPayrollOperator());
    }

    private function canViewAllUnits(?User $user): bool
    {
        return $user && ($user->can('view_all_units') || $user->hasRole('superadmin'));
    }

    /** @return list<int> */
    private function approvedPayrollEmployeeIds(string $period, ?int $unitId): array
    {
        $reviewPeriod = Carbon::createFromFormat('m-Y', $period)->format('Y-m');
        $query = PresensiPayrollReview::query()->where('periode_bulan', $reviewPeriod)->where('status', 'disetujui');
        if ($unitId !== null) {
            $query->where('unit_sekolah_id', $unitId);
        } else {
            $query->whereExists(function ($subquery) {
                $subquery->selectRaw('1')->from('pegawai_unit')
                    ->whereColumn('pegawai_unit.pegawai_id', 'presensi_payroll_reviews.pegawai_id')
                    ->whereColumn('pegawai_unit.unit_sekolah_id', 'presensi_payroll_reviews.unit_sekolah_id')
                    ->where('pegawai_unit.is_primary', true);
            });
        }

        return $query->pluck('pegawai_id')->map(fn ($id) => (int) $id)->all();
    }

    /**
     * Unit yang bisa dikelola user utk payroll.
     * - superadmin: [] (tanpa scope)
     * - operator payroll: unit dari pivot pegawai_unit (bisa multi-unit)
     * - admin unit legacy: unit_sekolah_id
     */
    private function payrollUnitScope(User $user): array
    {
        if ($this->canViewAllUnits($user)) {
            return [];
        }

        if ($user->isPayrollOperator()) {
            return $user->payrollUnitIds();
        }

        return $user->unit_sekolah_id ? [$user->unit_sekolah_id] : [];
    }

    /**
     * Scope query Penggajian ke unit yang dikelola user (bukan superadmin).
     */
    private function scopePayrollQuery($query, User $user): void
    {
        $unitIds = $this->payrollUnitScope($user);

        if (empty($unitIds)) {
            $query->where('id', -1);

            return;
        }

        $query->whereHas('pegawai', function ($q) use ($unitIds) {
            $q->whereHas('units', fn ($q2) => $q2->whereIn('unit_sekolah.id', $unitIds));
        });
    }

    /**
     * Check apakah user punya akses ke pegawai tertentu.
     *
     * @param  mixed  $pegawaiId  ID Pegawai atau object Pegawai
     */
    private function userCanAccessPegawai($pegawaiId): bool
    {
        $user = auth()->user();

        if (! $user) {
            return false;
        }

        if ($this->canViewAllUnits($user)) {
            return true;
        }

        $unitIds = $this->payrollUnitScope($user);
        if (empty($unitIds)) {
            return false;
        }

        $pegawai = $pegawaiId instanceof Pegawai
            ? $pegawaiId
            : Pegawai::find($pegawaiId);

        return $pegawai && $pegawai->units()->whereIn('unit_sekolah.id', $unitIds)->exists();
    }
}
