<?php

namespace App\Services;

use App\Exports\LaporanRekapKehadiranExport;
use App\Models\HariLibur;
use App\Models\Jadwal;
use App\Models\LaporanPiket;
use App\Models\Pegawai;
use App\Models\PengajuanIzin;
use App\Models\PiketTugasOverride;
use App\Models\Presensi;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Support\HariKerja;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class PresensiGuruReportService
{
    private const STATUS_PRIORITY = ['hadir' => 0, 'telat' => 1, 'sakit' => 2, 'izin' => 3, 'cuti' => 4, 'alpa' => 5];

    public function build(Pegawai $pegawai, UnitSekolah $unit, string $periode, string $tahunAjaran, int $semester): array
    {
        $start = Carbon::createFromFormat('Y-m', $periode)->startOfMonth();
        $end = $start->copy()->endOfMonth();
        $pegawai->loadMissing(['jadwals', 'jabatans', 'mapels', 'units.presensiModeHistories']);
        $uasCalendar = app(UasDutyCalendar::class)->forEmployees(collect([$pegawai]), [(int) $unit->id], $start, $end);

        $jadwals = Jadwal::query()
            ->where('pegawai_id', $pegawai->id)
            ->where('unit_sekolah_id', $unit->id)
            ->where('jenis_jadwal', 'mengajar')
            ->where('tahun_ajaran', $tahunAjaran)
            ->where('semester', $semester)
            ->get();

        $minutesPerJp = (int) $unit->durasi_jp;
        if ($minutesPerJp <= 0) {
            $minutesPerJp = 45;
        }
        $periodsByDay = $jadwals->groupBy('hari')->map(function (Collection $daySchedules) use ($minutesPerJp) {
            $period = 1;
            $schedulePeriods = [];

            foreach ($daySchedules->sortBy('jam_mulai') as $schedule) {
                $minutes = max(0, Carbon::parse($schedule->jam_mulai)->diffInMinutes(Carbon::parse($schedule->jam_selesai)));
                $periodCount = max(1, (int) round($minutes / $minutesPerJp));
                $schedulePeriods[$schedule->id] = range($period, $period + $periodCount - 1);
                $period += $periodCount;
            }

            return [
                'schedule_periods' => $schedulePeriods,
                'period_count' => $period - 1,
            ];
        });
        $slotCount = max(11, (int) $periodsByDay->max('period_count'));

        $presensis = Presensi::with('jadwal')
            ->where('pegawai_id', $pegawai->id)
            ->whereBetween('tanggal', [$start->toDateString(), $end->toDateString()])
            ->where('is_lembur', false)
            ->get()
            ->groupBy(fn (Presensi $row) => Carbon::parse($row->tanggal)->toDateString());

        $izinMap = $this->izinMap($pegawai, $start, $end);
        $piketTugasMap = $this->piketTugasMap($pegawai, $unit, $start, $end);
        $tugasOverrides = PiketTugasOverride::query()
            ->where('pegawai_id', $pegawai->id)
            ->whereDate('tanggal', '>=', $start->toDateString())
            ->whereDate('tanggal', '<=', $end->toDateString())
            ->get()
            ->keyBy(fn (PiketTugasOverride $override) => $override->tanggal->toDateString());
        $bobot = $unit->bobotHadiran();
        $sakitWajibTugas = $unit->sakitWajibTugas();
        $holidays = HariLibur::forUnit($unit->id)
            ->whereBetween('tanggal', [$start->toDateString(), $end->toDateString()])
            ->pluck('tanggal')
            ->map(fn ($tanggal) => Carbon::parse($tanggal)->toDateString())
            ->all();

        $workingDays = Pegawai::hariKerjaUnit($unit);
        $today = Carbon::today();
        $quotaEnd = $end->gt($today) ? $today->copy() : $end;
        $quotaStart = $start->copy()->startOfWeek(Carbon::MONDAY);
        $quotaCalendarEnd = $quotaEnd->copy()->endOfWeek(Carbon::SUNDAY);
        $holidayMap = LaporanRekapKehadiranExport::buildHolidayWeekdayMap([(int) $unit->id], $quotaStart, $quotaCalendarEnd);
        $quotaCalendar = app(UasDutyCalendar::class)->forEmployees(collect([$pegawai]), [(int) $unit->id], $quotaStart, $quotaCalendarEnd);
        $quotaWeeks = HariKerja::mingguKerjaGuru($pegawai, $unit, $quotaStart, $quotaCalendarEnd, $holidayMap, $quotaCalendar);
        $statusByDate = Presensi::where('pegawai_id', $pegawai->id)
            ->whereBetween('tanggal', [$quotaStart->toDateString(), $quotaCalendarEnd->toDateString()])
            ->where('is_lembur', false)
            ->get()
            ->groupBy(fn (Presensi $row) => Carbon::parse($row->tanggal)->toDateString())
            ->map(fn (Collection $dayRows) => $dayRows
                ->sortBy(fn (Presensi $row) => self::STATUS_PRIORITY[$row->status] ?? 9)
                ->first()?->status)->all();
        $quotaSummary = WeeklyQuotaAttendance::summarize($quotaWeeks, $statusByDate, null, $start, $quotaEnd);
        $rows = [];

        for ($cursor = $start->copy(); $cursor->lte($end); $cursor->addDay()) {
            if ($cursor->gt($today)) {
                continue;
            }

            $date = $cursor->toDateString();
            $kegiatanKantor = UasDutyCalendar::state($uasCalendar, $pegawai->id, $unit->id, $date) === UasDutyCalendar::KANTOR_PILIHAN;
            $uasKantor = $kegiatanKantor || UasDutyCalendar::state($uasCalendar, $pegawai->id, $unit->id, $date) === UasDutyCalendar::KANTOR;
            $dayName = $cursor->locale('id')->translatedFormat('l');
            $modeHanyaJadwal = $pegawai->presensiHanyaJadwalPada($cursor);
            $scheduled = $kegiatanKantor ? collect() : $jadwals->where('hari', $dayName);
            $dayRowsForGate = $presensis->get($date, collect());

            if ($modeHanyaJadwal && ! $uasKantor && $scheduled->isEmpty()
                && $dayRowsForGate->isEmpty() && ! isset($izinMap[$date])) {
                continue;
            }

            if (! in_array($dayName, $workingDays, true) && ($uasKantor || ! $modeHanyaJadwal)) {
                continue;
            }

            if (in_array($date, $holidays, true)) {
                continue;
            }

            $dayRows = $presensis->get($date, collect());
            $scheduledIds = $uasKantor ? [] : $scheduled->pluck('id')->unique()->map(fn ($id) => (int) $id)->all();
            $dayPeriods = $uasKantor ? ['schedule_periods' => [], 'period_count' => 0] : $periodsByDay->get($dayName, ['schedule_periods' => [], 'period_count' => 0]);
            $actual = $dayRows->filter(fn (Presensi $row) => $row->jadwal_id
                && in_array((int) $row->jadwal_id, $scheduledIds, true)
                && in_array($row->status, ['hadir', 'telat'], true));
            $actualIds = $actual->pluck('jadwal_id')->unique()->values();

            $code = $this->keterangan($dayRows, $date, $today->toDateString(), $izinMap);
            $actualJp = $actualIds->sum(fn ($id) => count($dayPeriods['schedule_periods'][(int) $id] ?? []));
            $scheduledJp = $dayPeriods['period_count'];

            $piketTugas = $piketTugasMap[$date] ?? null;
            $override = $tugasOverrides->get($date);
            $tugas = $override
                ? (bool) $override->ada_amanat
                : (bool) ($piketTugas['ada_amanat'] ?? false);
            $tugasTersampaikan = $override
                ? (bool) $override->tersampaikan
                : (bool) ($piketTugas['tersampaikan'] ?? false);
            $tugasSumber = $override ? 'operator' : ($piketTugas ? 'piket' : null);
            $tugasLuar = $dayRows->contains(
                fn (Presensi $row) => $row->is_tugas_luar && $row->tugas_luar_status === 'disetujui'
            );

            $attendanceWeight = $this->attendanceWeight(
                $code,
                $dayRows,
                $izinMap[$date] ?? null,
                $bobot,
                $sakitWajibTugas,
                $tugas,
            );
            $ph = $attendanceWeight === null ? null : (int) round($attendanceWeight * 100);
            $arrival = $this->earliest($dayRows, 'jam_masuk');
            $firstLessonStart = $uasKantor ? null : $scheduled->pluck('jam_mulai')->filter()->sort()->first();

            $slots = [];
            foreach ($actualIds as $jadwalId) {
                foreach ($dayPeriods['schedule_periods'][(int) $jadwalId] ?? [] as $period) {
                    $slots[$period] = true;
                }
            }

            $rows[] = [
                'tanggal' => $cursor->format('d/m/Y'),
                'tanggal_iso' => $date,
                'hari' => $cursor->locale('id')->translatedFormat('l'),
                'jam_datang' => $arrival,
                'terlambat_mulai_kerja' => $this->delayAfterTolerance($arrival, OfficeWorkHours::forDate($unit, $cursor)['mulai'], (int) ($unit->toleransi_menit ?? 0)),
                'terlambat_pelajaran_pertama' => $this->delayAfterTolerance($arrival, $firstLessonStart, $unit->toleransiMengajarMenit()),
                'jam_pulang' => $this->latest($dayRows, 'jam_keluar'),
                'slots' => $slots,
                'jumlah_jp' => $actualJp,
                'scheduled_jp' => $scheduledJp,
                'attendance_weight' => $attendanceWeight,
                'ph' => $ph,
                's' => $code === 'S',
                'i' => $code === 'I',
                'tk' => $code === 'TK',
                'tugas' => $tugas,
                'tugas_luar' => $tugasLuar,
                'tugas_tersampaikan' => $tugasTersampaikan,
                'tugas_sumber' => $tugasSumber,
                'keterangan' => $code,
            ];
        }

        $weeks = $this->weeks($rows, $quotaWeeks, $quotaSummary['weeks']);
        $actualTotal = array_sum(array_column($rows, 'jumlah_jp'));
        $scheduledTotal = array_sum(array_column($rows, 'scheduled_jp'));
        $monthlyWeekWeights = collect($weeks)->pluck('m')->filter(fn ($value) => $value !== null);
        $kuotaTarget = array_sum(array_column($weeks, 'target'));
        $kuotaTerpenuhi = array_sum(array_column($weeks, 'terpenuhi'));

        return [
            'unit' => [
                'nama' => $unit->nama,
                'singkatan' => $unit->singkatan,
                'logo' => $unit->logo,
                'logo_url' => $unit->logo_url,
                'alamat' => $unit->alamat,
                'telepon' => $unit->telepon,
                'web' => $unit->web,
            ],
            'pegawai' => [
                'id' => $pegawai->id,
                'nama' => $pegawai->nama_lengkap,
                'nip' => $pegawai->nip,
                'nuptk' => $pegawai->nuptk,
            ],
            'periode' => $periode,
            'periode_label' => $start->locale('id')->translatedFormat('F Y'),
            'tahun_ajaran' => $tahunAjaran,
            'semester' => $semester,
            'slot_count' => $slotCount,
            'rows' => $rows,
            'weeks' => $weeks,
            'aturan' => [
                'sakit_wajib_tugas' => $sakitWajibTugas,
                'bobot_sakit_surat' => (float) $bobot['sakit_surat'],
                'bobot_sakit_tanpa_surat' => (float) $bobot['sakit_tanpa_surat'],
            ],
            'summary' => [
                'actual_jp' => $actualTotal,
                'scheduled_jp' => $scheduledTotal,
                'b' => $monthlyWeekWeights->isNotEmpty()
                    ? (int) round($monthlyWeekWeights->avg())
                    : null,
                'kuota_target' => $kuotaTarget,
                'kuota_terpenuhi' => $kuotaTerpenuhi,
                'kuota_kurang' => max(0, $kuotaTarget - $kuotaTerpenuhi),
                'alpa_kuota' => $quotaSummary['alpa_kuota'],
            ],
            'officials' => $this->officials($unit, $pegawai),
        ];
    }

    private function weeks(array $rows, array $quotaWeeks, array $quotaSegments): array
    {
        $groups = collect($rows)
            ->groupBy(fn (array $row) => Carbon::parse($row['tanggal_iso'])->startOfWeek(Carbon::MONDAY)->toDateString())
            ->sortKeys();
        $quotaByWeek = collect($quotaWeeks)->keyBy('from');
        $alpaKuotaByWeek = collect($quotaSegments)
            ->groupBy(fn (array $segment) => Carbon::parse($segment['from'])->startOfWeek(Carbon::MONDAY)->toDateString())
            ->map(fn (Collection $segments) => $segments->sum('alpa_kuota'));
        foreach ($quotaByWeek as $from => $week) {
            if ((int) ($week['target'] ?? 0) > 0 && ! $groups->has($from)) {
                $groups->put($from, collect());
            }
        }
        $groups = $groups->sortKeys();

        $weeks = [];
        $number = 1;

        foreach ($groups as $from => $weekRows) {
            $actual = array_sum(array_column($weekRows->all(), 'jumlah_jp'));
            $scheduled = array_sum(array_column($weekRows->all(), 'scheduled_jp'));
            // Hari kerja yang belum punya catatan tetap masuk sebagai 0%;
            // ini menjaga pembagi mingguan tetap sesuai hari kerja yang tampil.
            $weights = $weekRows->pluck('attendance_weight')->map(fn ($value) => (float) ($value ?? 0));
            $target = (int) ($quotaByWeek->get($from)['target'] ?? 0);
            $terpenuhi = $weekRows->filter(fn (array $row) => (float) ($row['attendance_weight'] ?? 0) > 0)->count();

            $weeks[] = [
                'label' => 'Minggu '.$number++,
                'rows' => $weekRows->values()->all(),
                'm' => $weekRows->isNotEmpty()
                    ? (int) round($weights->sum() * 100 / $weekRows->count())
                    : null,
                'actual_jp' => $actual,
                'scheduled_jp' => $scheduled,
                'target' => $target,
                'terpenuhi' => $terpenuhi,
                'kurang' => max(0, $target - $terpenuhi),
                'alpa_kuota' => (int) $alpaKuotaByWeek->get($from, 0),
                'final' => isset($quotaByWeek[$from])
                    && Carbon::parse($quotaByWeek[$from]['from'])->isMonday()
                    && Carbon::parse($quotaByWeek[$from]['to'])->isSunday()
                    && Carbon::parse($quotaByWeek[$from]['to'])->lt(Carbon::today()),
            ];
        }

        return $weeks;
    }

    private function keterangan(Collection $rows, string $date, string $today, array $izinMap): ?string
    {
        $row = $rows->sortBy(fn (Presensi $row) => self::STATUS_PRIORITY[$row->status] ?? 9)->first();
        if ($row) {
            return match ($row->status) {
                'sakit' => 'S',
                'izin', 'cuti' => 'I',
                'alpa' => 'TK',
                default => null,
            };
        }

        $izin = $izinMap[$date] ?? null;
        if ($izin) {
            return $izin['jenis_izin'] === 'sakit' ? 'S' : 'I';
        }

        return $date < $today ? 'TK' : null;
    }

    private function piketTugasMap(Pegawai $pegawai, UnitSekolah $unit, Carbon $start, Carbon $end): array
    {
        $map = [];

        LaporanPiket::query()
            ->where('unit_sekolah_id', $unit->id)
            ->where('status', LaporanPiket::STATUS_SUBMITTED)
            ->whereDate('tanggal', '>=', $start->toDateString())
            ->whereDate('tanggal', '<=', $end->toDateString())
            ->get(['tanggal', 'items'])
            ->each(function (LaporanPiket $laporan) use (&$map, $pegawai) {
                $date = $laporan->tanggal->toDateString();
                $entries = $laporan->items[LaporanPiket::ITEM_KELAS_KOSONG]['entries'] ?? [];

                foreach ($entries as $entry) {
                    if ((int) ($entry['guru_pegawai_id'] ?? 0) !== (int) $pegawai->id) {
                        continue;
                    }

                    $adaAmanat = (bool) ($entry['ada_amanat'] ?? false);
                    if (! isset($map[$date]) || ($adaAmanat && ! $map[$date]['ada_amanat'])) {
                        $map[$date] = [
                            'ada_amanat' => $adaAmanat,
                            'tersampaikan' => (bool) ($entry['tersampaikan'] ?? false),
                            'catatan' => $entry['detail_amanat'] ?? null,
                        ];
                    }
                }
            });

        return $map;
    }

    /**
     * Bobot kehadiran harian dari status + aturan unit.
     * Null berarti hari belum selesai (hari ini tanpa presensi).
     */
    private function attendanceWeight(
        ?string $code,
        Collection $rows,
        ?array $leave,
        array $bobot,
        bool $sakitWajibTugas,
        bool $tugas,
    ): ?float {
        if ($rows->contains(fn (Presensi $row) => $row->is_tugas_luar && $row->tugas_luar_status === 'disetujui')) {
            return 1.0;
        }

        if ($code === null) {
            return $rows->contains(fn (Presensi $row) => in_array($row->status, ['hadir', 'telat'], true)) ? 1.0 : null;
        }

        if ($code === 'TUGAS') {
            return 1.0;
        }

        if ($code === 'TK') {
            return 0.0;
        }

        if ($code === 'S') {
            $punyaTugas = $tugas || ! empty($leave['tugas_terverifikasi'] ?? null);
            $lengkap = ($sakitWajibTugas && $punyaTugas)
                || ($leave && ! empty($leave['dengan_surat_dokter']));

            return $lengkap ? (float) $bobot['sakit_surat'] : (float) $bobot['sakit_tanpa_surat'];
        }

        if ($code === 'I') {
            if ($rows->contains('status', 'cuti') || ($leave['jenis_izin'] ?? null) === 'cuti') {
                return (float) $bobot['cuti'];
            }

            if (! empty($leave['dihitung_setengah'])) {
                return (float) $bobot['izin_setengah'];
            }

            return (float) $bobot['izin'];
        }

        return null;
    }

    private function izinMap(Pegawai $pegawai, Carbon $start, Carbon $end): array
    {
        $map = [];

        PengajuanIzin::query()
            ->where('pegawai_id', $pegawai->id)
            ->where('status', 'disetujui')
            ->whereDate('tanggal_mulai', '<=', $end->toDateString())
            ->whereDate('tanggal_selesai', '>=', $start->toDateString())
            ->get([
                'jenis_izin',
                'tanggal_mulai',
                'tanggal_selesai',
                'dengan_surat_dokter',
                'dihitung_setengah',
                'tugas_terverifikasi',
            ])
            ->each(function (PengajuanIzin $izin) use (&$map) {
                $cursor = Carbon::parse($izin->tanggal_mulai);
                $end = Carbon::parse($izin->tanggal_selesai);

                while ($cursor->lte($end)) {
                    $map[$cursor->toDateString()] = [
                        'jenis_izin' => $izin->jenis_izin,
                        'dengan_surat_dokter' => (bool) $izin->dengan_surat_dokter,
                        'dihitung_setengah' => (bool) $izin->dihitung_setengah,
                        'tugas_terverifikasi' => (bool) $izin->tugas_terverifikasi,
                    ];
                    $cursor->addDay();
                }
            });

        return $map;
    }

    private function earliest(Collection $rows, string $column): ?string
    {
        $value = $rows->pluck($column)->filter()->sort()->first();

        return $value ? substr((string) $value, 0, 5) : null;
    }

    private function latest(Collection $rows, string $column): ?string
    {
        $value = $rows->pluck($column)->filter()->sortDesc()->first();

        return $value ? substr((string) $value, 0, 5) : null;
    }

    private function delayAfterTolerance(?string $arrival, ?string $expectedStart, int $tolerance): ?array
    {
        if (! $arrival || ! $expectedStart) {
            return null;
        }

        $toMinutes = static function (string $time): int {
            [$hours, $minutes] = array_map('intval', explode(':', substr($time, 0, 5)));

            return ($hours * 60) + $minutes;
        };
        $minutesAfterStart = max(0, $toMinutes($arrival) - $toMinutes($expectedStart));

        return [
            'arrival' => $arrival,
            'expected_start' => substr($expectedStart, 0, 5),
            'tolerance_minutes' => max(0, $tolerance),
            'minutes_after_start' => $minutesAfterStart,
            'late_minutes' => max(0, $minutesAfterStart - max(0, $tolerance)),
        ];
    }

    private function officials(UnitSekolah $unit, Pegawai $pegawai): array
    {
        $kepala = Pegawai::whereHas('jabatans', fn ($q) => $q->where('nama', 'Kepala Sekolah'))
            ->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unit->id))
            ->first();

        $kepalaTu = Pegawai::whereHas('jabatans', fn ($q) => $q->whereIn('nama', ['Kepala Tata Usaha', 'Kepala TU']))
            ->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unit->id))
            ->first();

        $kepegawaian = User::whereHas('roles', fn ($q) => $q->where('name', 'tu_kepegawaian'))
            ->where('unit_sekolah_id', $unit->id)
            ->first();

        return [
            'kepala' => $kepala?->nama_lengkap,
            'kepala_tu' => $kepalaTu?->nama_lengkap,
            'kepegawaian' => $kepegawaian?->name,
            'guru' => $pegawai->nama_lengkap,
        ];
    }
}
