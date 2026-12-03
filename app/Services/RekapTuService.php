<?php

namespace App\Services;

use App\Constants\BobotKehadiran;
use App\Exports\LaporanDetailHarianExport;
use App\Exports\LaporanMengajarHarianExport;
use App\Exports\LaporanRekapKehadiranExport;
use App\Models\Jadwal;
use App\Models\Pegawai;
use App\Models\Presensi;
use Carbon\Carbon;

class RekapTuService
{
    public function build(int $unitId, string $startDate, string $endDate, ?int $pegawaiId = null, ?int $page = null, ?array $allowedEmployeeIds = null): array
    {
        $rekap = (new LaporanRekapKehadiranExport($startDate, $endDate, $unitId))->collection();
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

        $duties = Jadwal::query()->with('pekanUjian')
            ->where('unit_sekolah_id', $unitId)
            ->whereIn('pegawai_id', $employeeIds)
            ->where('jenis_jadwal', 'pengawas_ujian')
            ->whereHas('pekanUjian', fn ($q) => $q->whereDate('tanggal_mulai', '<=', $endDate)
                ->whereDate('tanggal_selesai', '>=', $startDate))
            ->get(['id', 'pegawai_id', 'pekan_ujian_id', 'hari', 'jam_mulai', 'jam_selesai', 'kelas_label']);
        $presence = Presensi::query()->whereIn('jadwal_id', $duties->pluck('id'))
            ->whereBetween('tanggal', [$startDate, $endDate])->where('is_lembur', false)
            ->get(['jadwal_id', 'tanggal', 'status'])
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
                $attended = $presence->get($duty->id.'|'.$date, collect())
                    ->contains(fn ($row) => in_array($row->status, ['hadir', 'telat'], true));
                $supervision[$duty->pegawai_id][$date][] = [
                    'label' => $duty->kelas_label ?: $duty->pekanUjian->nama,
                    'status' => $attended ? 'Hadir' : (Carbon::parse($date.' '.$duty->jam_selesai)->lte($now) ? 'Belum presensi' : 'Terjadwal'),
                ];
            }
        }

        $employees = $rekap->map(function ($row) use ($daily, $activities, $supervision, $dates, $unitId) {
            $id = (int) $row['pegawai']->id;
            $days = $daily->get($id, collect())->keyBy('tanggal');
            $work = $activities->get($id, collect())->keyBy('tanggal');
            $detail = [];
            $summary = ['jp_terjadwal' => 0.0, 'jp_tercatat' => 0.0, 'pengawasan_terjadwal' => 0, 'pengawasan_hadir' => 0, 'piket_terjadwal' => 0, 'piket_hadir' => 0, 'belum_pulang' => 0];
            foreach ($dates as $date => $day) {
                $attendance = $days->get($date);
                $task = $work->get($date);
                $sessions = $task['sesi'] ?? [];
                $teaching = collect($sessions)->where('jenis', 'mengajar');
                $picket = collect($sessions)->where('jenis', 'piket');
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
                    'status_label' => match ($attendance['masuk_status'] ?? null) {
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
