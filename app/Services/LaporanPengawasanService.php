<?php

namespace App\Services;

use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Models\HariLibur;
use App\Models\Jadwal;
use App\Models\LaporanPiket;
use App\Models\Pegawai;
use App\Models\PekanUjian;
use App\Models\PengajuanIzin;
use App\Models\Presensi;
use App\Models\UnitSekolah;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class LaporanPengawasanService
{
    use ScopesPimpinan;

    private const STATUS_PRIORITY = [
        'hadir' => 0,
        'telat' => 1,
        'sakit' => 2,
        'izin' => 3,
        'cuti' => 4,
        'alpa' => 5,
    ];

    public function build(array $filters, ?User $user = null, bool $withComparison = true, bool $withEnrichment = true): array
    {
        $user ??= auth()->user();
        $from = Carbon::parse($filters['from'])->startOfDay();
        $to = Carbon::parse($filters['to'])->endOfDay();
        $selectedUnitId = isset($filters['unit_sekolah_id']) && $filters['unit_sekolah_id'] !== null
            ? (int) $filters['unit_sekolah_id']
            : null;
        $jenisPegawai = $filters['jenis_pegawai'] ?? 'all';
        $tahunAjaran = $filters['tahun_ajaran'] ?? $this->defaultTahunAjaran($from);
        $semester = (int) ($filters['semester'] ?? ($from->month >= 7 ? 1 : 2));

        $units = $this->visibleUnits($user, $selectedUnitId);
        abort_if($units->isEmpty(), 403, 'Tidak ada unit yang dapat diakses.');

        $unitIds = $units->pluck('id')->all();
        $employees = $this->employees($user, $unitIds, $jenisPegawai);

        $employeeRows = $employees->flatMap(fn (Pegawai $pegawai) => $units
            ->filter(fn ($unit) => $pegawai->units->contains('id', $unit->id))
            ->map(fn ($unit) => ['pegawai' => $pegawai, 'unit' => $unit]))->values();

        $employeeIds = $employeeRows->pluck('pegawai.id')->all();
        $holidayMap = $this->holidayMap($unitIds, $from, $to);
        $workdaysByUnit = $this->workdaysByUnit($units, $from, $to, $holidayMap);
        $leaveMap = $this->leaveMap($employeeIds, $from, $to);
        $presensiMap = $this->presensiMap($employeeIds, $from, $to);
        $schedules = $this->schedules($employeeIds, $unitIds, $tahunAjaran, $semester);
        $schedulesByEmployeeDay = $schedules->groupBy(fn (Jadwal $jadwal) => $jadwal->pegawai_id.'|'.$jadwal->unit_sekolah_id.'|'.$jadwal->hari);
        foreach ($employees as $employee) {
            $employee->setRelation('jadwals', $schedules->where('pegawai_id', $employee->id));
        }
        $examPeriods = PekanUjian::whereIn('unit_sekolah_id', $unitIds)->whereDate('tanggal_mulai', '<=', $to)->whereDate('tanggal_selesai', '>=', $from)->get();
        $slotPresence = Presensi::whereIn('jadwal_id', $schedules->pluck('id'))
            ->where('tanggal', '>=', $from->toDateString())->where('tanggal', '<', $to->copy()->addDay()->toDateString())
            ->where('is_lembur', false)->with('pegawai:id,nama_lengkap')->get()
            ->groupBy(fn ($row) => $row->pegawai_id.'|'.Carbon::parse($row->tanggal)->toDateString());
        $actualBySlot = $this->actualBySlot($slotPresence);
        $coverageBySlot = $this->coverageBySlot($slotPresence);
        $examRows = [];
        $examDay = $from->copy()->startOfDay();
        $today = Carbon::now('Asia/Jakarta');
        while ($examDay->lte($to)) {
            $date = $examDay->toDateString();
            $dayName = $examDay->locale('id')->translatedFormat('l');
            foreach ($schedules->where('jenis_jadwal', 'pengawas_ujian')->where('hari', $dayName) as $slot) {
                $exam = $slot->pekanUjian;
                if (! $exam || (int) $exam->unit_sekolah_id !== (int) $slot->unit_sekolah_id
                    || $date < Carbon::parse($exam->tanggal_mulai)->toDateString()
                    || $date > Carbon::parse($exam->tanggal_selesai)->toDateString()) {
                    continue;
                }
                $presence = $actualBySlot[$date.'|'.$slot->id] ?? null;
                $endAt = Carbon::parse($date.' '.$slot->jam_selesai, 'Asia/Jakarta');
                $status = $presence?->status ?? ($endAt->lte($today) ? 'belum_presensi' : 'akan_datang');
                $examRows[] = [
                    'tanggal' => $date,
                    'kegiatan' => $exam->nama,
                    'ruang' => $slot->kelas_label,
                    'unit' => $slot->unitSekolah?->nama,
                    'pegawai' => $slot->pegawai?->nama_lengkap,
                    'jam_mulai' => substr((string) $slot->jam_mulai, 0, 5),
                    'jam_selesai' => substr((string) $slot->jam_selesai, 0, 5),
                    'status' => $status,
                    'jam_masuk' => $presence?->jam_masuk ? substr((string) $presence->jam_masuk, 0, 5) : null,
                    'jam_keluar' => $presence?->jam_keluar ? substr((string) $presence->jam_keluar, 0, 5) : null,
                    'presensi_id' => $presence?->id,
                ];
            }
            $examDay->addDay();
        }
        usort($examRows, fn (array $a, array $b) => [$a['tanggal'], $a['jam_mulai'], $a['ruang']] <=> [$b['tanggal'], $b['jam_mulai'], $b['ruang']]);
        $examSummary = [
            'sesi' => count($examRows),
            'hadir' => count(array_filter($examRows, fn ($row) => in_array($row['status'], ['hadir', 'telat'], true))),
            'terlambat' => count(array_filter($examRows, fn ($row) => $row['status'] === 'telat')),
            'belum_presensi' => count(array_filter($examRows, fn ($row) => $row['status'] === 'belum_presensi')),
            'akan_datang' => count(array_filter($examRows, fn ($row) => $row['status'] === 'akan_datang')),
        ];
        $piket = $this->piketEntries($unitIds, $from, $to);

        $alpaRows = [];
        $hadirTanpaJpRows = [];
        $jpKurangRows = [];
        $izinMengajarRows = [];
        $classIssues = [];
        $kelasBelumRows = [];
        $matrix = [];
        $unitSummary = $units->mapWithKeys(fn (UnitSekolah $unit) => [
            $unit->id => [
                'unit_sekolah_id' => $unit->id,
                'nama' => $unit->nama,
                'singkatan' => $unit->singkatan,
                'employees' => 0,
                'employee_days' => 0,
                'hadir' => 0,
                'telat' => 0,
                'izin' => 0,
                'sakit' => 0,
                'cuti' => 0,
                'alpa' => 0,
                'tugas' => 0,
                'actual_jp' => 0,
                'scheduled_jp' => 0,
            ],
        ])->all();

        foreach ($employeeRows as $row) {
            /** @var Pegawai $pegawai */
            $pegawai = $row['pegawai'];
            /** @var UnitSekolah $unit */
            $unit = $row['unit'];
            $isGuru = $pegawai->jabatans->contains(fn ($jabatan) => (bool) $jabatan->is_guru);
            $workdays = $workdaysByUnit[$unit->id] ?? [];
            $stats = [
                'employee_days' => 0,
                'hadir' => 0,
                'telat' => 0,
                'izin' => 0,
                'sakit' => 0,
                'cuti' => 0,
                'alpa' => 0,
                'tugas' => 0,
                'actual_jp' => 0,
                'scheduled_jp' => 0,
                'hadir_tanpa_jp' => 0,
                'jp_kurang' => 0,
                'izin_mengajar' => 0,
            ];
            $countedDates = [];
            $findingDetails = [
                'alpa' => [],
                'hadir_tanpa_jp' => [],
                'jp_kurang' => [],
                'izin_mengajar' => [],
            ];

            foreach ($workdays as $date) {
                $dayName = Carbon::parse($date)->locale('id')->translatedFormat('l');
                $scheduledSlots = $schedulesByEmployeeDay->get($pegawai->id.'|'.$unit->id.'|'.$dayName, collect());
                $isExam = $examPeriods->contains(fn ($exam) => $exam->unit_sekolah_id === $unit->id && $date >= Carbon::parse($exam->tanggal_mulai)->toDateString() && $date <= Carbon::parse($exam->tanggal_selesai)->toDateString());
                $scheduledSlots = $scheduledSlots->filter(fn ($slot) => $slot->jenis_jadwal === 'pengawas_ujian'
                    ? ($slot->pekanUjian && $date >= Carbon::parse($slot->pekanUjian->tanggal_mulai)->toDateString() && $date <= Carbon::parse($slot->pekanUjian->tanggal_selesai)->toDateString())
                    : ! $isExam);
                $scheduledSlots = $scheduledSlots->filter(fn ($slot) => Carbon::parse($date.' '.$slot->jam_selesai)->lte(now()));
                if ($date === today()->toDateString() && $scheduledSlots->isEmpty() && now()->lt(Carbon::parse($date.' '.($unit->jam_pulang_kantor ?: '23:59:59')))) {
                    continue;
                }
                if (($isGuru && $unit->modePresensiPada($date) === 'hanya_jadwal') && $scheduledSlots->isEmpty()) {
                    continue;
                }

                $rows = ($presensiMap[$pegawai->id.'|'.$date] ?? collect())->where('unit_sekolah_id', $unit->id);
                $leave = $leaveMap[$pegawai->id][$date] ?? null;
                $status = $this->dayStatus($rows, $leave);
                $scheduledJp = round($scheduledSlots->sum(fn (Jadwal $slot) => JpCalculator::weightFromJadwal($slot)), 2);
                $actualJadwalIds = $rows
                    ->filter(fn (Presensi $presensi) => $presensi->jadwal_id && in_array($presensi->status, ['hadir', 'telat'], true))
                    ->pluck('jadwal_id')
                    ->unique();
                $actualJp = round($scheduledSlots
                    ->filter(fn (Jadwal $slot) => $actualJadwalIds->contains($slot->id))
                    ->sum(fn (Jadwal $slot) => JpCalculator::weightFromJadwal($slot)), 2);
                $actualPresence = in_array($status, ['hadir', 'telat'], true);

                $countedDates[] = $date;
                $stats['employee_days']++;
                $stats[$status] = ($stats[$status] ?? 0) + 1;
                $stats['actual_jp'] += $actualJp;
                $stats['scheduled_jp'] += $scheduledJp;

                if ($status === 'alpa') {
                    $findingDetails['alpa'][] = ['tanggal' => $date];
                    $alpaRows[] = [
                        'pegawai_id' => $pegawai->id,
                        'pegawai' => $pegawai->nama_lengkap,
                        'unit' => $unit->nama,
                        'tanggal' => $date,
                        'sumber' => 'Tidak ada presensi dan tidak ada izin',
                    ];
                }

                if ($leave && $actualPresence) {
                    $stats['izin_mengajar']++;
                    $findingDetails['izin_mengajar'][] = [
                        'tanggal' => $date,
                        'izin' => $leave,
                        'realisasi' => $this->formatJp($actualJp).' JP',
                    ];
                    $izinMengajarRows[] = [
                        'pegawai_id' => $pegawai->id,
                        'pegawai' => $pegawai->nama_lengkap,
                        'unit' => $unit->nama,
                        'tanggal' => $date,
                        'izin' => $leave,
                        'realisasi' => $this->formatJp($actualJp).' JP',
                    ];
                }

                if ($isGuru && $actualPresence && $scheduledJp > 0 && $actualJp <= 0) {
                    $stats['hadir_tanpa_jp']++;
                    $findingDetails['hadir_tanpa_jp'][] = [
                        'tanggal' => $date,
                        'scheduled_jp' => $scheduledJp,
                        'actual_jp' => $actualJp,
                    ];
                    $hadirTanpaJpRows[] = [
                        'pegawai_id' => $pegawai->id,
                        'pegawai' => $pegawai->nama_lengkap,
                        'unit' => $unit->nama,
                        'tanggal' => $date,
                        'scheduled_jp' => $scheduledJp,
                        'actual_jp' => 0,
                    ];
                }

                if ($isGuru && $actualJp > 0 && $actualJp < $scheduledJp) {
                    $stats['jp_kurang']++;
                    $findingDetails['jp_kurang'][] = [
                        'tanggal' => $date,
                        'scheduled_jp' => $scheduledJp,
                        'actual_jp' => $actualJp,
                        'kurang' => round($scheduledJp - $actualJp, 2),
                    ];
                    $jpKurangRows[] = [
                        'pegawai_id' => $pegawai->id,
                        'pegawai' => $pegawai->nama_lengkap,
                        'unit' => $unit->nama,
                        'tanggal' => $date,
                        'scheduled_jp' => $scheduledJp,
                        'actual_jp' => $actualJp,
                        'kurang' => round($scheduledJp - $actualJp, 2),
                    ];
                }

                foreach ($scheduledSlots as $slot) {
                    $actual = $actualBySlot[$date.'|'.$slot->id] ?? null;
                    $coverage = $coverageBySlot[$date.'|'.$slot->id] ?? null;
                    $piketEntry = $this->piketForSlot($piket, $date, $unit->id, $slot);
                    $classStatus = 'belum_terpantau';
                    $source = 'Jadwal + Presensi';

                    if ($actual && $piketEntry) {
                        $classStatus = 'perlu_cek';
                        $source = 'Presensi + Piket';
                    } elseif ($actual) {
                        $classStatus = (int) $actual->pegawai_id !== (int) $slot->pegawai_id ? 'digantikan' : 'terisi';
                        $source = 'Presensi';
                    } elseif ($coverage) {
                        $classStatus = 'penugasan';
                        $source = 'Penugasan';
                    } elseif ($piketEntry) {
                        $classStatus = ($piketEntry['validasi'] ?? null) === 'perlu_cek' ? 'perlu_cek' : 'kelas_kosong';
                        $source = 'Piket';
                    }

                    if ($classStatus === 'terisi') {
                        continue;
                    }

                    $issue = [
                        'pegawai_id' => $pegawai->id, 'unit_id' => $unit->id, 'jadwal_id' => $slot->id,
                        'tanggal' => $date,
                        'jam' => substr((string) $slot->jam_mulai, 0, 5).'-'.substr((string) $slot->jam_selesai, 0, 5),
                        'kelas' => $slot->kelas_label,
                        'mapel' => $slot->pegawaiMapel?->mataPelajaran?->nama,
                        'guru' => $slot->pegawai?->nama_lengkap,
                        'actual_guru' => $actual?->pegawai?->nama_lengkap,
                        'unit' => $unit->nama,
                        'status' => $classStatus,
                        'sumber' => $source,
                        'catatan' => $coverage?->tujuan ? 'Penugasan: '.$coverage->tujuan : ($piketEntry['detail_amanat'] ?? $piketEntry['validasi_catatan'] ?? null),
                    ];
                    $classIssues[] = $issue;

                    if ($classStatus === 'belum_terpantau') {
                        $kelasBelumRows[] = $issue;
                    }
                }
            }

            $findings = $this->buildFindings($findingDetails);

            $matrix[] = [
                'pegawai_id' => $pegawai->id,
                'pegawai' => $pegawai->nama_lengkap,
                'jabatan' => $pegawai->jabatans
                    ->firstWhere('pivot.unit_sekolah_id', $unit->id)?->nama
                    ?? $pegawai->jabatans->firstWhere('pivot.is_primary', true)?->nama
                    ?? $pegawai->jabatans->first()?->nama,
                'unit' => $unit->nama,
                'unit_id' => $unit->id,
                'is_guru' => $isGuru,
                ...$stats,
                'counted_dates' => $countedDates,
                'temuan' => $findings ? $this->formatFindings($findings) : 'Tidak ada temuan',
                'temuan_detail' => $findings,
            ];

            if (isset($unitSummary[$unit->id])) {
                foreach (['employee_days', 'hadir', 'telat', 'izin', 'sakit', 'cuti', 'alpa', 'tugas', 'actual_jp', 'scheduled_jp'] as $key) {
                    $unitSummary[$unit->id][$key] += $stats[$key];
                }
                $unitSummary[$unit->id]['employees']++;
            }
        }

        usort($matrix, function (array $a, array $b) {
            $aScore = $a['alpa'] + $a['hadir_tanpa_jp'] + $a['jp_kurang'] + $a['izin_mengajar'];
            $bScore = $b['alpa'] + $b['hadir_tanpa_jp'] + $b['jp_kurang'] + $b['izin_mengajar'];

            return $bScore <=> $aScore ?: strcmp($a['pegawai'], $b['pegawai']);
        });

        $summary = [
            'employees' => count($matrix),
            'employee_days' => array_sum(array_column($matrix, 'employee_days')),
            'hadir' => array_sum(array_column($matrix, 'hadir')),
            'telat' => array_sum(array_column($matrix, 'telat')),
            'izin' => array_sum(array_column($matrix, 'izin')),
            'sakit' => array_sum(array_column($matrix, 'sakit')),
            'cuti' => array_sum(array_column($matrix, 'cuti')),
            'alpa' => array_sum(array_column($matrix, 'alpa')),
            'tugas' => array_sum(array_column($matrix, 'tugas')),
            'actual_jp' => array_sum(array_column($matrix, 'actual_jp')),
            'scheduled_jp' => array_sum(array_column($matrix, 'scheduled_jp')),
            'hadir_tanpa_jp' => count($hadirTanpaJpRows),
            'jp_kurang' => count($jpKurangRows),
            'izin_mengajar' => count($izinMengajarRows),
            'kelas_belum' => count($kelasBelumRows),
        ];
        $summary['izin_sakit_cuti'] = $summary['izin'] + $summary['sakit'] + $summary['cuti'];
        $summary['jp_percent'] = $summary['scheduled_jp'] > 0
            ? (int) round($summary['actual_jp'] * 100 / $summary['scheduled_jp'])
            : null;
        $summary['hadir_percent'] = $summary['employee_days'] > 0
            ? (int) round($summary['hadir'] * 100 / $summary['employee_days'])
            : null;

        $unitSummary = array_values(array_filter($unitSummary, fn (array $unit) => $unit['employees'] > 0));

        $data = [
            'period' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'label' => $from->isSameDay($to)
                    ? $from->locale('id')->translatedFormat('l, d F Y')
                    : $from->locale('id')->translatedFormat('d F Y').' - '.$to->locale('id')->translatedFormat('d F Y'),
                'days' => (int) $from->startOfDay()->diffInDays($to->copy()->startOfDay()) + 1,
                'tahun_ajaran' => $tahunAjaran,
                'semester' => $semester,
            ],
            'unit' => $units->count() === 1 ? [
                'id' => $units->first()->id,
                'nama' => $units->first()->nama,
                'singkatan' => $units->first()->singkatan,
            ] : null,
            'summary' => $summary,
            'exam_summary' => $examSummary,
            'exam_rows' => $examRows,
            'matrix' => $matrix,
            'units' => $unitSummary,
            'class_issues' => $classIssues,
            'details' => [
                'alpa' => $alpaRows,
                'hadir_tanpa_jp' => $hadirTanpaJpRows,
                'jp_kurang' => $jpKurangRows,
                'izin_mengajar' => $izinMengajarRows,
                'kelas_belum' => $kelasBelumRows,
            ],
            'generated_at' => now()->toDateTimeString(),
        ];
        if (! $withEnrichment) {
            return $data;
        }

        $data = app(LaporanPemenuhanService::class)->enrich($data, $employees, $units, $user);
        if ($withComparison) {
            $duration = (int) $from->diffInDays($to->copy()->startOfDay()) + 1;
            $previousFilters = $filters;
            $previousFilters['from'] = $from->copy()->subDays($duration)->toDateString();
            $previousFilters['to'] = $from->copy()->subDay()->toDateString();
            unset($previousFilters['tahun_ajaran'], $previousFilters['semester']);
            $previous = $this->build($previousFilters, $user, false, false);
            $data['comparison'] = ['period' => $previous['period'], 'metrics' => []];
            foreach (['hadir', 'telat', 'actual_jp'] as $metric) {
                $denominator = $metric === 'actual_jp' ? 'scheduled_jp' : 'employee_days';
                $currentRate = $data['summary'][$denominator] > 0 ? 100 * $data['summary'][$metric] / $data['summary'][$denominator] : null;
                $previousRate = $previous['summary'][$denominator] > 0 ? 100 * $previous['summary'][$metric] / $previous['summary'][$denominator] : null;
                $data['comparison']['metrics'][$metric] = [
                    'current' => $data['summary'][$metric], 'denominator' => $data['summary'][$denominator],
                    'previous' => $previous['summary'][$metric], 'previous_denominator' => $previous['summary'][$denominator],
                    'delta_pp' => $currentRate !== null && $previousRate !== null ? round($currentRate - $previousRate, 1) : null,
                ];
            }
        }

        return $data;
    }

    private function visibleUnits(?User $user, ?int $selectedUnitId): Collection
    {
        $query = UnitSekolah::query()->with('presensiModeHistories')->orderBy('nama');

        if ($selectedUnitId) {
            $query->whereKey($selectedUnitId);
        } elseif ($user && ! $user->can('view_all_units')) {
            if ($user->unit_sekolah_id) {
                $query->whereKey($user->unit_sekolah_id);
            } else {
                $query->whereIn('id', $user->pegawai?->units->pluck('id') ?? []);
            }
        }

        $units = $query->get();

        if ($selectedUnitId && $user && ! $user->can('view_all_units')) {
            $allowed = $user->unit_sekolah_id
                ? (int) $user->unit_sekolah_id === $selectedUnitId
                : $user->pegawai?->units->contains('id', $selectedUnitId) ?? false;
            abort_unless($allowed, 403, 'Unit tidak sesuai dengan akses Anda.');
        }

        return $units;
    }

    private function employees(?User $user, array $unitIds, string $jenisPegawai): Collection
    {
        $query = Pegawai::query()
            ->where('status_aktif', 'aktif')
            ->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $unitIds))
            ->with(['units', 'units.presensiModeHistories', 'jabatans:id,nama,is_guru', 'mapels', 'jadwals'])
            ->orderBy('nama_lengkap')
            ->select(['id', 'nama_lengkap', 'atasan_langsung_id']);

        if ($jenisPegawai === 'guru') {
            $query->whereHas('jabatans', fn ($q) => $q->where('is_guru', true));
        } elseif ($jenisPegawai === 'non_guru') {
            $query->whereDoesntHave('jabatans', fn ($q) => $q->where('is_guru', true));
        }

        if ($user && $this->isPimpinanReadOnly($user) && ! $this->isKepsek($user)) {
            $atasanId = $user->pegawai?->id;
            if ($atasanId) {
                $query->where('atasan_langsung_id', $atasanId);
            } else {
                $query->whereRaw('1 = 0');
            }
        }

        return $query->get();
    }

    private function holidayMap(array $unitIds, Carbon $from, Carbon $to): array
    {
        $rows = HariLibur::query()
            ->where('tanggal', '>=', $from->toDateString())->where('tanggal', '<', $to->copy()->addDay()->toDateString())
            ->where(function ($query) use ($unitIds) {
                $query->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $unitIds);
            })
            ->get(['tanggal', 'unit_sekolah_id']);

        $map = ['national' => [], 'units' => []];

        foreach ($rows as $row) {
            $date = Carbon::parse($row->tanggal)->toDateString();
            if ($row->unit_sekolah_id === null) {
                $map['national'][$date] = true;
            } else {
                $map['units'][$row->unit_sekolah_id][$date] = true;
            }
        }

        return $map;
    }

    private function workdaysByUnit(Collection $units, Carbon $from, Carbon $to, array $holidayMap): array
    {
        $result = [];
        $cutoff = $to->greaterThan(Carbon::today()) ? Carbon::today() : $to->copy();

        foreach ($units as $unit) {
            $workdays = Pegawai::hariKerjaUnit($unit);
            $dates = [];
            $cursor = $from->copy();

            while ($cursor->lte($cutoff)) {
                $date = $cursor->toDateString();
                $dayName = $cursor->locale('id')->translatedFormat('l');
                $holiday = isset($holidayMap['national'][$date])
                    || isset($holidayMap['units'][$unit->id][$date]);

                if (in_array($dayName, $workdays, true) && ! $holiday) {
                    $dates[] = $date;
                }

                $cursor->addDay();
            }

            $result[$unit->id] = $dates;
        }

        return $result;
    }

    private function leaveMap(array $employeeIds, Carbon $from, Carbon $to): array
    {
        $result = [];

        PengajuanIzin::query()
            ->whereIn('pegawai_id', $employeeIds)
            ->where('status', 'disetujui')
            ->whereDate('tanggal_mulai', '<=', $to->toDateString())
            ->whereDate('tanggal_selesai', '>=', $from->toDateString())
            ->get(['pegawai_id', 'jenis_izin', 'tanggal_mulai', 'tanggal_selesai'])
            ->each(function (PengajuanIzin $izin) use (&$result) {
                $cursor = Carbon::parse($izin->tanggal_mulai);
                $end = Carbon::parse($izin->tanggal_selesai);

                while ($cursor->lte($end)) {
                    $result[$izin->pegawai_id][$cursor->toDateString()] = $izin->jenis_izin;
                    $cursor->addDay();
                }
            });

        return $result;
    }

    private function presensiMap(array $employeeIds, Carbon $from, Carbon $to): Collection
    {
        return Presensi::query()
            ->whereIn('pegawai_id', $employeeIds)
            ->where('tanggal', '>=', $from->toDateString())->where('tanggal', '<', $to->copy()->addDay()->toDateString())
            ->where('is_lembur', false)
            ->with('pegawai:id,nama_lengkap')
            ->get(['id', 'unit_sekolah_id', 'pegawai_id', 'jadwal_id', 'tanggal', 'status', 'is_tugas_luar', 'tugas_luar_status', 'tugas_luar_id', 'tujuan'])
            ->groupBy(fn (Presensi $presensi) => $presensi->pegawai_id.'|'.Carbon::parse($presensi->tanggal)->toDateString());
    }

    private function schedules(array $employeeIds, array $unitIds, string $tahunAjaran, int $semester): Collection
    {
        return Jadwal::query()
            ->whereIn('pegawai_id', $employeeIds)
            ->whereIn('unit_sekolah_id', $unitIds)
            ->whereIn('jenis_jadwal', ['mengajar', 'pengawas_ujian'])
            ->where('tahun_ajaran', $tahunAjaran)
            ->where('semester', $semester)
            ->with(['pegawai:id,nama_lengkap', 'pegawaiMapel.mataPelajaran:id,nama', 'unitSekolah:id,nama,durasi_jp', 'pekanUjian'])
            ->get(['id', 'jenis_jadwal', 'pekan_ujian_id', 'pegawai_id', 'unit_sekolah_id', 'kelas_label', 'pegawai_mapel_id', 'hari', 'jam_mulai', 'jam_selesai']);
    }

    private function actualBySlot(Collection $presensiMap): array
    {
        $result = [];

        foreach ($presensiMap as $rows) {
            foreach ($rows as $presensi) {
                if (! $presensi->jadwal_id || $presensi->tugas_luar_id || ! in_array($presensi->status, ['hadir', 'telat'], true)) {
                    continue;
                }

                $key = Carbon::parse($presensi->tanggal)->toDateString().'|'.$presensi->jadwal_id;
                $result[$key] ??= $presensi;
            }
        }

        return $result;
    }

    private function coverageBySlot(Collection $presensiMap): array
    {
        $result = [];

        foreach ($presensiMap as $rows) {
            foreach ($rows as $presensi) {
                if (! $presensi->jadwal_id || ! $presensi->tugas_luar_id || ! in_array($presensi->status, ['hadir', 'telat'], true)) {
                    continue;
                }

                $key = Carbon::parse($presensi->tanggal)->toDateString().'|'.$presensi->jadwal_id;
                $result[$key] ??= $presensi;
            }
        }

        return $result;
    }

    private function piketEntries(array $unitIds, Carbon $from, Carbon $to): array
    {
        $result = [];

        $reports = LaporanPiket::query()
            ->whereIn('unit_sekolah_id', $unitIds)
            ->where('tanggal', '>=', $from->toDateString())->where('tanggal', '<', $to->copy()->addDay()->toDateString())
            ->where('status', LaporanPiket::STATUS_SUBMITTED)
            ->get(['id', 'unit_sekolah_id', 'tanggal', 'items']);

        foreach ($reports as $report) {
            $date = Carbon::parse($report->tanggal)->toDateString();
            $entries = $report->items['kelas_kosong']['entries'] ?? [];

            foreach ($entries as $entry) {
                if (! empty($entry['slot_jadwal_id'])) {
                    $result['slot'][$date.'|'.$report->unit_sekolah_id.'|'.$entry['slot_jadwal_id']] = $entry;
                } else {
                    $key = $date.'|'.$report->unit_sekolah_id.'|'.($entry['kelas'] ?? '').'|'.($entry['guru_pegawai_id'] ?? '');
                    $result['manual'][$key] = $entry;
                }
            }
        }

        return $result;
    }

    private function piketForSlot(array $piket, string $date, int $unitId, Jadwal $slot): ?array
    {
        return $piket['slot'][$date.'|'.$unitId.'|'.$slot->id]
            ?? $piket['manual'][$date.'|'.$unitId.'|'.($slot->kelas_label ?? '').'|'.$slot->pegawai_id]
            ?? null;
    }

    private function dayStatus(Collection $rows, ?string $leave): string
    {
        if ($rows->contains(fn (Presensi $presensi) => $presensi->is_tugas_luar && $presensi->tugas_luar_status === 'disetujui')) {
            return 'tugas';
        }

        $attendance = $rows
            ->filter(fn (Presensi $presensi) => in_array($presensi->status, ['hadir', 'telat', 'sakit', 'izin', 'cuti'], true))
            ->sortBy(fn (Presensi $presensi) => self::STATUS_PRIORITY[$presensi->status] ?? 9)
            ->first();

        if ($attendance) {
            return $attendance->status;
        }

        if ($leave) {
            return $leave;
        }

        return $rows->contains('status', 'alpa') ? 'alpa' : 'alpa';
    }

    private function defaultTahunAjaran(Carbon $date): string
    {
        return $date->month >= 7
            ? $date->year.'/'.($date->year + 1)
            : ($date->year - 1).'/'.$date->year;
    }

    private function buildFindings(array $details): array
    {
        $labels = [
            'alpa' => 'Belum tercatat',
            'hadir_tanpa_jp' => 'Hadir tanpa JP',
            'jp_kurang' => 'JP kurang',
            'izin_mengajar' => 'Izin tetapi mengajar',
        ];

        $findings = [];
        foreach ($labels as $key => $label) {
            if ($details[$key] === []) {
                continue;
            }

            $findings[] = [
                'key' => $key,
                'label' => $label,
                'count' => count($details[$key]),
                'items' => $details[$key],
            ];
        }

        return $findings;
    }

    private function formatFindings(array $findings): string
    {
        return collect($findings)->map(function (array $finding) {
            $items = collect($finding['items'])->map(function (array $item) use ($finding) {
                $date = Carbon::parse($item['tanggal'])->format('d/m/Y');

                return match ($finding['key']) {
                    'hadir_tanpa_jp' => $date.' (0/'.$this->formatJp($item['scheduled_jp']).' JP)',
                    'jp_kurang' => $date.' ('.$this->formatJp($item['actual_jp']).'/'.$this->formatJp($item['scheduled_jp']).' JP)',
                    'izin_mengajar' => $date.' ('.$item['izin'].', '.$item['realisasi'].')',
                    default => $date,
                };
            })->implode(', ');

            return $finding['label'].' '.$finding['count'].' hari: '.$items;
        })->implode('; ');
    }

    private function formatJp(float $value): string
    {
        $value = round($value, 2);

        return $value == floor($value)
            ? (string) (int) $value
            : number_format($value, 2, ',', '.');
    }
}
