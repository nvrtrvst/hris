<?php

namespace App\Services;

use App\Exports\LaporanRekapKehadiranHarianExport;
use App\Models\Pegawai;
use App\Models\PresensiPayrollReview;
use App\Models\UnitSekolah;
use Carbon\Carbon;

class PresensiPayrollReviewDataService
{
    public function forUnit(UnitSekolah $unit, string $period): array
    {
        $employees = Pegawai::query()
            ->where('status_aktif', 'aktif')
            ->whereHas('units', fn ($query) => $query->where('unit_sekolah.id', $unit->id))
            ->with(['jabatans:id,nama,is_guru', 'units:id'])
            ->orderBy('nama_lengkap')
            ->get(['id', 'nama_lengkap']);
        $reviews = PresensiPayrollReview::query()
            ->where('unit_sekolah_id', $unit->id)
            ->where('periode_bulan', $period)
            ->whereIn('pegawai_id', $employees->pluck('id'))
            ->get()
            ->keyBy('pegawai_id');
        $staffIds = $employees->filter(fn (Pegawai $pegawai) => ! $pegawai->jabatans->contains('is_guru', true))->pluck('id');
        $start = Carbon::createFromFormat('Y-m', $period)->startOfMonth();
        $staffRecords = $staffIds->isEmpty() ? collect() : (new LaporanRekapKehadiranHarianExport(
            $start->toDateString(),
            $start->copy()->endOfMonth()->toDateString(),
            $unit->id,
            null,
            null,
            null,
            $staffIds->all(),
        ))->collection()->keyBy(fn (array $record) => $record['pegawai']?->id);

        return $employees->map(function (Pegawai $pegawai) use ($unit, $period, $reviews, $staffRecords) {
            $calculation = $pegawai->jabatans->contains('is_guru', true)
                ? $this->forTeacher($pegawai, $unit, $period)
                : $this->forStaffRecord($staffRecords->get($pegawai->id));
            $review = $reviews->get($pegawai->id);

            return [
                'id' => $pegawai->id,
                'name' => $pegawai->nama_lengkap,
                'group' => $calculation['group'],
                'source' => $calculation['source'],
                'daily' => $calculation['daily'],
                'weekly' => $calculation['weekly'],
                'monthly' => $calculation['monthly'],
                'weeks' => $calculation['weeks'],
                'details' => $calculation['details'],
                'status' => $review?->status ?? 'belum_diperiksa',
                'approvedMonthly' => $review?->persentase_bulanan === null ? null : (float) $review->persentase_bulanan,
                'changedSinceApproval' => $review?->status === 'disetujui' && (
                    $this->normalize($review->persentase_harian ?? []) !== $this->normalize($calculation['daily'])
                    || $this->normalize($review->persentase_mingguan ?? []) !== $this->normalize($calculation['weekly'])
                    || (float) $review->persentase_bulanan !== (float) $calculation['monthly']
                ),
            ];
        })->values()->all();
    }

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
        $weekByDate = collect($report['weeks'])->flatMap(fn (array $week, int $index) => collect($week['rows'])
            ->mapWithKeys(fn (array $row) => [$row['tanggal_iso'] => $index + 1]))->all();
        $details = collect($report['rows'])->map(fn (array $row) => [
            'date' => $row['tanggal_iso'],
            'label' => $row['hari'].', '.$row['tanggal'],
            'week' => $weekByDate[$row['tanggal_iso']] ?? null,
            'arrival' => $row['jam_datang'],
            'status' => $row['keterangan'] ?: ($row['ph'] === null ? 'Tidak ada catatan' : 'Hadir'),
            'ph' => $row['ph'],
            'lateWork' => $row['terlambat_mulai_kerja'],
            'lateLesson' => $row['terlambat_pelajaran_pertama'],
            'slots' => array_keys($row['slots']),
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

        return $this->forStaffRecord($record);
    }

    private function forStaffRecord(?array $record): array
    {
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

    private function normalize(array $values): array
    {
        ksort($values);

        return array_map(fn ($value) => $value === null ? null : round((float) $value, 2), $values);
    }
}
