<?php

namespace App\Exports;

use Carbon\Carbon;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithCustomStartCell;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithHeadings;

class PayrollAttendanceReviewExport implements FromArray, ShouldAutoSize, WithCustomStartCell, WithEvents, WithHeadings
{
    use FormulaEscapable;
    use HasLaporanLetterhead;

    private int $maxSlot = 11;

    public function __construct(private array $employees, array $letterhead, string $meta)
    {
        foreach ($employees as $employee) {
            foreach ($employee['details'] as $detail) {
                $slots = $detail['slots'] ?? [];
                if ($slots !== []) {
                    $this->maxSlot = max($this->maxSlot, ...$slots);
                }
            }
        }
        $this->setLaporanLetterhead($letterhead, 'REKAP PERSETUJUAN PRESENSI PAYROLL', $meta);
    }

    public function headings(): array
    {
        return array_merge(
            ['Nama pegawai', 'Jenis pegawai', 'Status persetujuan', 'Persentase sebelumnya (B)', 'Data berubah?', 'Tanggal', 'Jam datang', 'Catatan kehadiran', 'Persentase harian (PH)',
                'Terlambat mulai kerja (menit)', 'Terlambat pelajaran pertama (menit)'],
            array_map(fn ($slot) => 'JP ke-'.$slot, range(1, $this->maxSlot)),
            ['JP hadir', 'JP terjadwal', 'Minggu', 'Persentase mingguan (M)', 'Persentase bulanan (B)'],
        );
    }

    public function array(): array
    {
        $rows = [];

        foreach ($this->employees as $employee) {
            $weekByDate = [];
            foreach ($employee['details'] as $detail) {
                if (isset($detail['week'])) {
                    $weekByDate[$detail['date']] = $detail['week'];
                } else {
                    $weekStart = Carbon::parse($detail['date'])->startOfWeek(Carbon::MONDAY)->toDateString();
                    $weekByDate[$weekStart] ??= count($weekByDate) + 1;
                }
            }

            foreach ($employee['details'] as $detail) {
                $weekNumber = $detail['week'] ?? $weekByDate[Carbon::parse($detail['date'])->startOfWeek(Carbon::MONDAY)->toDateString()] ?? null;
                $weekKey = $weekNumber === null ? null : (string) $weekNumber;
                $lateWork = $detail['lateWork']['late_minutes'] ?? null;
                $lateLesson = $detail['lateLesson']['late_minutes'] ?? null;
                $reviewStatus = $employee['changedSinceApproval']
                    ? 'Angka berubah sejak disetujui'
                    : ($employee['status'] === 'disetujui' ? 'Sudah disetujui' : 'Belum disetujui');
                $rows[] = array_map([self::class, 'escapeFormula'], array_merge([
                    $employee['name'],
                    $employee['group'],
                    $reviewStatus,
                    $employee['approvedMonthly'],
                    $employee['changedSinceApproval'] ? 'Ya' : 'Tidak',
                    Carbon::parse($detail['date'])->locale('id')->translatedFormat('l, d/m/Y'),
                    $detail['arrival'] ?? null,
                    $detail['status'],
                    $detail['ph'],
                    $lateWork,
                    $lateLesson,
                ], array_map(fn ($slot) => in_array($slot, $detail['slots'] ?? [], true) ? '✓' : '', range(1, $this->maxSlot)), [
                    $detail['jpAttended'] ?? null,
                    $detail['jpScheduled'] ?? null,
                    $weekNumber,
                    $weekKey === null ? null : ($employee['weekly'][$weekKey] ?? null),
                    $employee['monthly'],
                ]));
            }
        }

        return $rows;
    }
}
