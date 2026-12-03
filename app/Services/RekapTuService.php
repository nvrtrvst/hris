<?php

namespace App\Services;

use App\Constants\BobotKehadiran;
use App\Exports\LaporanDetailHarianExport;
use App\Exports\LaporanMengajarHarianExport;
use App\Exports\LaporanRekapKehadiranHarianExport;
use App\Models\Jadwal;
use App\Models\LaporanPiket;
use App\Models\Pegawai;
use App\Models\PiketPetugas;
use App\Models\Presensi;
use Carbon\Carbon;

class RekapTuService
{
    public function build(int $unitId, string $startDate, string $endDate, ?int $pegawaiId = null, ?int $page = null, ?array $allowedEmployeeIds = null): array
    {
        $scopeIds = $pegawaiId ? [$pegawaiId] : $allowedEmployeeIds;
        if ($scopeIds !== null && $allowedEmployeeIds !== null) {
            $scopeIds = array_values(array_intersect($scopeIds, $allowedEmployeeIds));
        }
        $rekap = (new LaporanRekapKehadiranHarianExport($startDate, $endDate, $unitId, null, null, null, $scopeIds))->collection();
        $activeIds = Pegawai::query()->forUnit($unitId)->where('status_aktif', 'aktif')->pluck('id')->all();
        $rekap = $rekap->filter(fn ($row) => in_array((int) $row['pegawai']?->id, $activeIds, true));
        if ($pegawaiId) {
            $rekap = $rekap->filter(fn ($row) => (int) $row['pegawai']?->id === $pegawaiId);
        }
        if ($allowedEmployeeIds !== null) {
            $rekap = $rekap->filter(fn ($row) => in_array((int) $row['pegawai']?->id, $allowedEmployeeIds, true));
        }

        $total = $rekap->count();
        if ($page !== null) {
            $rekap = $rekap->values()->slice(($page - 1) * 25, 25);
        }

        $employeeIds = $rekap->pluck('pegawai.id')->filter()->map(fn ($id) => (int) $id)->all();
        if ($employeeIds === []) {
            return ['total' => $total, 'employees' => []];
        }
        $daily = (new LaporanDetailHarianExport($startDate, $endDate, $unitId, null, null, $employeeIds))->collection()
            ->whereIn('pegawai_id', $employeeIds)->groupBy('pegawai_id');
        $activities = (new LaporanMengajarHarianExport($startDate, $endDate, $unitId, null, null, $employeeIds))->collection()
            ->whereIn('pegawai_id', $employeeIds)->groupBy('pegawai_id');
        $reports = LaporanPiket::query()->where('unit_sekolah_id', $unitId)->whereIn('pegawai_id', $employeeIds)
            ->whereBetween('tanggal', [$startDate, $endDate])->with(['sesi:id,jam_mulai,jam_selesai', 'area:id,nama'])
            ->get(['id', 'pegawai_id', 'jadwal_id', 'sesi_id', 'area_id', 'tanggal', 'status', 'submitted_at'])
            ->groupBy('pegawai_id');
        $assignments = PiketPetugas::query()->whereIn('pegawai_id', $employeeIds)
            ->whereHas('sesi', fn ($q) => $q->where('unit_sekolah_id', $unitId)->whereBetween('tanggal', [$startDate, $endDate]))
            ->with(['sesi:id,tanggal,jam_mulai,jam_selesai', 'area:id,nama'])->get()
            ->groupBy(fn ($assignment) => $assignment->pegawai_id.'|'.$assignment->sesi->tanggal->toDateString());
        $picketPresence = Presensi::query()->where('unit_sekolah_id', $unitId)->whereIn('pegawai_id', $employeeIds)
            ->whereBetween('tanggal', [$startDate, $endDate])->where('is_lembur', false)
            ->whereIn('status', ['hadir', 'telat'])->whereNotNull('jam_masuk')
            ->get(['pegawai_id', 'tanggal', 'jam_masuk'])->groupBy(fn ($presence) => $presence->pegawai_id.'|'.$presence->tanggal->toDateString());

        $duties = Jadwal::query()->with('pekanUjian')
            ->where('unit_sekolah_id', $unitId)
            ->whereIn('pegawai_id', $employeeIds)
            ->where('jenis_jadwal', 'pengawas_ujian')
            ->whereHas('pekanUjian', fn ($q) => $q->whereDate('tanggal_mulai', '<=', $endDate)
                ->whereDate('tanggal_selesai', '>=', $startDate))
            ->get(['id', 'pegawai_id', 'pekan_ujian_id', 'hari', 'jam_mulai', 'jam_selesai', 'kelas_label']);
        $presence = Presensi::query()->whereIn('jadwal_id', $duties->pluck('id'))
            ->where('unit_sekolah_id', $unitId)->whereIn('pegawai_id', $employeeIds)
            ->whereBetween('tanggal', [$startDate, $endDate])->where('is_lembur', false)
            ->get(['jadwal_id', 'pegawai_id', 'tanggal', 'status', 'jam_masuk', 'jam_keluar'])
            ->groupBy(fn ($row) => $row->jadwal_id.'|'.$row->tanggal->toDateString());

        $dates = [];
        for ($date = Carbon::parse($startDate); $date->lte(Carbon::parse($endDate)); $date->addDay()) {
            $dates[$date->toDateString()] = $date->locale('id')->translatedFormat('l');
        }
        $now = Carbon::now();
        $supervision = [];
        foreach ($duties as $duty) {
            foreach ($dates as $date => $day) {
                if ($day !== $duty->hari || $date < $duty->pekanUjian->tanggal_mulai->toDateString()
                    || $date > $duty->pekanUjian->tanggal_selesai->toDateString()) {
                    continue;
                }
                $record = $presence->get($duty->id.'|'.$date, collect())
                    ->first(fn ($row) => (int) $row->pegawai_id === (int) $duty->pegawai_id
                        && in_array($row->status, ['hadir', 'telat'], true) && $row->jam_masuk);
                $attended = $record !== null;
                $supervision[$duty->pegawai_id][$date][] = [
                    'kegiatan' => $duty->pekanUjian->nama,
                    'mulai' => $duty->jam_mulai, 'selesai' => $duty->jam_selesai,
                    'masuk' => $record?->jam_masuk, 'pulang' => $record?->jam_keluar,
                    'label' => $duty->kelas_label ?: $duty->pekanUjian->nama,
                    'status' => $attended ? 'Hadir' : (Carbon::parse($date.' '.$duty->jam_selesai)->lte($now) ? 'Belum presensi' : 'Terjadwal'),
                ];
            }
        }

        $employees = $rekap->map(function ($row) use ($daily, $activities, $supervision, $dates, $unitId, $reports, $assignments, $picketPresence) {
            $id = (int) $row['pegawai']->id;
            $days = $daily->get($id, collect())->keyBy('tanggal');
            $work = $activities->get($id, collect())->keyBy('tanggal');
            $detail = [];
            $groups = [];
            $attendanceDates = ['hadir' => [], 'telat' => [], 'sakit' => [], 'izin' => [], 'cuti' => [], 'alpa' => [], 'belum_pulang' => []];
            $summary = ['jp_terjadwal' => 0.0, 'jp_tercatat' => 0.0, 'pengawasan_terjadwal' => 0, 'pengawasan_hadir' => 0, 'piket_terjadwal' => 0, 'piket_hadir' => 0, 'belum_pulang' => 0];
            foreach ($dates as $date => $day) {
                $attendance = $days->get($date);
                $task = $work->get($date);
                $sessions = $task['sesi'] ?? [];
                $teaching = collect($sessions)->where('jenis', 'mengajar');
                foreach ($teaching as $session) {
                    $key = json_encode([$session['mata_pelajaran_id'], $session['kelas']]);
                    $groups[$key] ??= ['key' => $key, 'mata_pelajaran' => $session['mata_pelajaran'], 'kelas' => $session['kelas'], 'jadwal_jp' => 0.0, 'hadir_jp' => 0.0, 'waktu_jp' => 0.0, 'sessions' => []];
                    $groups[$key]['jadwal_jp'] += $session['planned_jp'];
                    $groups[$key]['hadir_jp'] += $session['hadir_jp'];
                    $groups[$key]['waktu_jp'] += $session['masuk_jp'];
                    $groups[$key]['sessions'][] = ['tanggal' => $date, 'hari' => $day, ...$session];
                }
                $category = match ($row['cells'][$date] ?? null) {
                    'H' => 'hadir', 'T' => 'telat', 'S', 'S*' => 'sakit', 'I' => 'izin', 'C' => 'cuti', 'A' => 'alpa', default => null,
                };
                if ($category) {
                    $attendanceDates[$category][] = $date;
                }
                if (($attendance['pulang_state'] ?? null) === 'belum') {
                    $attendanceDates['belum_pulang'][] = $date;
                }
                $picket = collect($sessions)->where('jenis', 'piket');
                $assigned = $assignments->get($id.'|'.$date, collect());
                if ($assigned->isNotEmpty()) {
                    $picket = $assigned->map(fn ($assignment) => [
                        'jadwal_id' => null, 'sesi_id' => $assignment->sesi_id,
                        'label' => $assignment->area?->nama ?: 'Piket',
                        'jadwal_mulai' => $assignment->sesi->jam_mulai, 'jadwal_selesai' => $assignment->sesi->jam_selesai,
                        'jam' => $picketPresence->get($id.'|'.$date, collect())->first()?->jam_masuk,
                        'state' => $assignment->status !== 'tidak_hadir' && $picketPresence->has($id.'|'.$date) ? 'ok' : 'miss',
                        'catatan' => $assignment->status_alasan,
                    ]);
                }
                $exam = $supervision[$id][$date] ?? [];
                $summary['jp_terjadwal'] += $teaching->sum('planned_jp');
                $summary['jp_tercatat'] += $teaching->sum('masuk_jp');
                $summary['jp_hadir'] = ($summary['jp_hadir'] ?? 0) + $teaching->sum('hadir_jp');
                $summary['piket_terjadwal'] += $picket->count();
                $summary['piket_hadir'] += $picket->whereIn('state', ['ok', 'telat'])->count();
                $summary['pengawasan_terjadwal'] += count($exam);
                $summary['pengawasan_hadir'] += count(array_filter($exam, fn ($duty) => $duty['status'] === 'Hadir'));
                $summary['belum_pulang'] += ($attendance['pulang_state'] ?? null) === 'belum' ? 1 : 0;
                $detail[] = [
                    'tanggal' => $date, 'hari' => $day,
                    'status' => $attendance['masuk_status'] ?? null,
                    'status_label' => match ($row['cells'][$date] ?? null) {
                        'H' => 'Hadir', 'T' => 'Hadir terlambat', 'S', 'S*' => 'Sakit',
                        'I' => 'Izin', 'C' => 'Cuti', 'A' => 'Belum ada absen masuk',
                        'L' => 'Hari libur atau tidak wajib hadir', 'B' => 'Tidak wajib hadir setelah aturan kuota unit',
                        default => 'Belum ada catatan',
                    },
                    'status_kantor' => match ($attendance['masuk_status'] ?? null) {
                        'hadir' => 'Hadir tepat waktu', 'telat' => 'Hadir terlambat',
                        'alpa' => 'Tidak ada kehadiran kantor tercatat', 'sakit' => 'Sakit',
                        'izin' => 'Izin', 'cuti' => 'Cuti', 'libur' => 'Hari libur',
                        default => 'Tidak ada catatan kantor; periksa jadwal dan hari kerja unit',
                    },
                    'masuk' => $attendance['masuk_jam'] ?? null,
                    'pulang' => $attendance['pulang_jam'] ?? null,
                    'belum_pulang' => ($attendance['pulang_state'] ?? null) === 'belum',
                    'mengajar' => $teaching->values()->all(),
                    'piket' => $picket->values()->all(),
                    'pengawasan' => $exam,
                ];
            }

            return [
                'id' => $id, 'nama' => $row['pegawai']->nama_lengkap,
                'hadir' => $row['hadir'], 'telat' => $row['telat'],
                'sakit' => $row['sakit'], 'izin' => $row['izin'], 'cuti' => $row['cuti'],
                'alpa' => $row['alpa'], 'hari_kerja' => $row['hariKerja'],
                'persen' => $row['persen'],
                'tanggal_kehadiran' => $attendanceDates,
                'pelajaran' => array_values($groups),
                'laporan_piket' => $reports->get($id, collect())->map(fn ($report) => [
                    'id' => $report->id, 'tanggal' => $report->tanggal->toDateString(),
                    'jadwal_id' => $report->jadwal_id, 'sesi_id' => $report->sesi_id,
                    'mulai' => $report->sesi?->jam_mulai, 'selesai' => $report->sesi?->jam_selesai, 'area' => $report->area?->nama,
                    'terkirim' => $report->status === LaporanPiket::STATUS_SUBMITTED,
                    'waktu_kirim' => $report->submitted_at?->format('H:i:s'),
                ])->values()->all(),
                'rumus' => [
                    'hari_berbobot' => BobotKehadiran::hadirEq($row['hadir'], $row['telat'], $row['sakit_surat'], $row['sakit_tanpa_surat'], $row['izin'], 0, $row['cuti'], $row['pegawai']->units->firstWhere('id', $unitId)->bobotHadiran()),
                    'hari_kerja' => $row['hariKerja'],
                    'bobot' => $row['pegawai']->units->firstWhere('id', $unitId)->bobotHadiran(),
                ],
                'summary' => array_map(fn ($value) => is_float($value) ? round($value, 2) : $value, $summary),
                'detail' => $detail,
            ];
        })->values()->all();

        return ['total' => $total, 'employees' => $employees];
    }
}
