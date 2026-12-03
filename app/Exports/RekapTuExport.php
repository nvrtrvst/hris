<?php

namespace App\Exports;

use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMultipleSheets;
use Maatwebsite\Excel\Concerns\WithTitle;

class RekapTuExport implements WithMultipleSheets
{
    public function __construct(private readonly array $employees) {}

    public function sheets(): array
    {
        $summary = array_map(fn ($employee) => [
            $employee['nama'], $employee['hari_kerja'], $employee['hadir'], $employee['telat'],
            $employee['sakit'], $employee['izin'], $employee['cuti'], $employee['alpa'],
            $employee['persen'], $employee['summary']['belum_pulang'],
            $employee['summary']['jp_terjadwal'], $employee['summary']['jp_tercatat'],
            $employee['summary']['pengawasan_terjadwal'], $employee['summary']['pengawasan_hadir'],
            $employee['summary']['piket_terjadwal'], $employee['summary']['piket_hadir'],
        ], $this->employees);
        $detail = [];
        foreach ($this->employees as $employee) {
            foreach ($employee['detail'] as $day) {
                $detail[] = [
                    $employee['nama'], $day['tanggal'], $day['hari'], $day['status'] ?: '-',
                    $day['masuk'] ?: '-', $day['belum_pulang'] ? 'Belum presensi pulang' : ($day['pulang'] ?: '-'),
                    collect($day['mengajar'])->sum('planned_jp'), collect($day['mengajar'])->sum('masuk_jp'),
                    count($day['pengawasan']), count(array_filter($day['pengawasan'], fn ($item) => $item['status'] === 'Hadir')),
                    count($day['piket']), count(array_filter($day['piket'], fn ($item) => in_array($item['state'], ['ok', 'telat'], true))),
                ];
            }
        }

        return [
            new RekapTuSheet('Rekap Pegawai', ['Pegawai', 'Hari Kerja', 'Hadir', 'Telat', 'Sakit', 'Izin', 'Cuti', 'Alpa', 'Kehadiran (%)', 'Belum Pulang', 'JP Terjadwal', 'JP Tercatat', 'Pengawasan Terjadwal', 'Pengawasan Hadir', 'Piket Terjadwal', 'Piket Hadir'], $summary),
            new RekapTuSheet('Rincian Harian', ['Pegawai', 'Tanggal', 'Hari', 'Status', 'Masuk', 'Pulang', 'JP Terjadwal', 'JP Tercatat', 'Pengawasan Terjadwal', 'Pengawasan Hadir', 'Piket Terjadwal', 'Piket Hadir'], $detail),
        ];
    }
}

class RekapTuSheet implements FromArray, WithHeadings, WithTitle
{
    use FormulaEscapable;

    public function __construct(private readonly string $title, private readonly array $headings, private readonly array $rows) {}

    public function title(): string
    {
        return $this->title;
    }

    public function headings(): array
    {
        return $this->headings;
    }

    public function array(): array
    {
        return array_map(fn ($row) => array_map([self::class, 'escapeFormula'], $row), $this->rows);
    }
}
