<?php

namespace App\Exports;

use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\WithCustomValueBinder;
use PhpOffice\PhpSpreadsheet\Cell\StringValueBinder;

class PayrollPreparationExport extends StringValueBinder implements FromArray, WithCustomValueBinder
{
    public function __construct(private readonly array $snapshot) {}

    public function array(): array
    {
        $input = $this->snapshot['input'];
        $result = $this->snapshot['result'];
        $rows = [
            ['SIMULASI — BUKAN SLIP GAJI'],
            ['Pegawai', $this->snapshot['employee_name']],
            ['Unit', $this->snapshot['unit_name']],
            ['Bulan', $input['period']],
            ['Skema', $input['scheme']],
            ['Persentase bulanan (manual)', $input['attendance_percent']],
            ['Poin pendidikan', $input['education_points']],
            ['Poin masa bakti (manual)', $input['tenure_points']],
            ['Dasar penetapan', $input['notes']],
            ['Komponen', 'Dasar hitung', 'Nominal (Rp)'],
        ];
        foreach ($result['components'] as $component) {
            $rows[] = [$component['name'], $component['formula'] ?? 'Penetapan manual', $component['amount']];
        }
        $rows[] = ['Potongan lain', $input['deduction_reason'] ?? '', $result['deduction']];
        $rows[] = ['Total diterima', '', $result['net']];
        $rows[] = ['Tanggal transport'];
        foreach ($input['transport_dates'] as $date) {
            $rows[] = [$date];
        }

        return $rows;
    }
}
