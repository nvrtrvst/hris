<?php

namespace App\Services;

use App\Exports\LaporanRekapKehadiranHarianExport;
use App\Models\Pegawai;
use App\Models\UnitSekolah;
use Carbon\Carbon;

class PresensiPayrollReviewDataService
{
    public function forEmployee(Pegawai $pegawai, UnitSekolah $unit, string $period): array
    {
        $pegawai->loadMissing(['jabatans', 'units']);

        if ($pegawai->jabatans->contains('is_guru', true)) {
            return $this->forTeacher($pegawai, $unit, $period);
        }

        return $this->forStaff($pegawai, $unit, $period);
    }

    private function forTeacher(Pegawai $pegawai, UnitSekolah $unit, string $period): array
    {
        $start = Carbon::createFromFormat('Y-m', $period)->startOfMonth();
        $schoolYearStart = $start->month >= 7 ? $start->year : $start->year - 1;
        $schoolYear = $schoolYearStart.'/'.($schoolYearStart + 1);
        $semester = $start->month >= 7 ? 1 : 2;
        $report = app(PresensiGuruReportService::class)->build($pegawai, $unit, $period, $schoolYear, $semester);
        $daily = collect($report['rows'])->filter(fn (array $row) => $row['ph'] !== null)
            ->mapWithKeys(fn (array $row) => [$row['tanggal_iso'] => (float) $row['ph']])->all();
        $weekly = collect($report['weeks'])->filter(fn (array $week) => $week['m'] !== null)
            ->mapWithKeys(fn (array $week, int $index) => [(string) ($index + 1) => (float) $week['m']])->all();
        $details = collect($report['rows'])->map(fn (array $row) => [
            'date' => $row['tanggal_iso'],
            'label' => $row['hari'].', '.$row['tanggal'],
            'status' => $row['keterangan'] ?: ($row['ph'] === null ? 'Tidak ada catatan' : 'Hadir'),
            'ph' => $row['ph'],
            'lateWork' => $row['terlambat_mulai_kerja'],
            'lateLesson' => $row['terlambat_pelajaran_pertama'],
            'jpAttended' => $row['jumlah_jp'],
            'jpScheduled' => $row['scheduled_jp'],
        ])->values()->all();

        return [
            'group' => 'Guru',
            'source' => 'Laporan presensi guru: jadwal, presensi, dan aturan bobot unit',
            'daily' => $daily,
            'weekly' => $weekly,
            'monthly' => $report['summary']['b'],
            'weeks' => collect($report['weeks'])->map(fn (array $week, int $index) => [
                'number' => $index + 1,
                'm' => $week['m'],
                'attendedJp' => $week['actual_jp'],
                'scheduledJp' => $week['scheduled_jp'],
            ])->values()->all(),
            'details' => $details,
        ];
    }

    private function forStaff(Pegawai $pegawai, UnitSekolah $unit, string $period): array
    {
        $start = Carbon::createFromFormat('Y-m', $period)->startOfMonth();
        $record = (new LaporanRekapKehadiranHarianExport(
            $start->toDateString(),
            $start->copy()->endOfMonth()->toDateString(),
            $unit->id,
            null,
            null,
            null,
            [$pegawai->id],
        ))->collection()->first();

        $details = $record
            ? collect($record['cells'])->map(fn (string $status, string $date) => [
                'date' => $date,
                'label' => Carbon::parse($date)->locale('id')->translatedFormat('D, j M'),
                'status' => $this->statusLabel($status),
                'ph' => null,
            ])->values()->all()
            : [];

        return [
            'group' => 'TU',
            'source' => 'Rekap kehadiran kantor: presensi, hari kerja, hari libur, dan aturan unit',
            'daily' => [],
            'weekly' => [],
            'monthly' => $record ? (float) $record['persen'] : null,
            'weeks' => [],
            'details' => $details,
        ];
    }

    private function statusLabel(string $status): string
    {
        return match ($status) {
            'H' => 'Hadir',
            'T' => 'Hadir terlambat',
            'S', 'S*' => 'Sakit',
            'I' => 'Izin',
            'C' => 'Cuti',
            'A' => 'Tidak hadir',
            'B' => 'Tidak wajib hadir',
            'L' => 'Hari libur',
            default => 'Tidak ada catatan',
        };
    }
}
