<?php

namespace App\Exports;

use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithCustomValueBinder;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Events\AfterSheet;
use PhpOffice\PhpSpreadsheet\Cell\StringValueBinder;

class PayrollPreparationWorksheetExport extends StringValueBinder implements FromArray, ShouldAutoSize, WithCustomValueBinder, WithEvents
{
    public function __construct(private readonly Collection $rows, private readonly string $period) {}

    public function array(): array
    {
        $data = [
            ['SIMULASI PAYROLL TU / GURU', $this->period, 'Bukan slip atau persetujuan pembayaran'],
            ['Pegawai', 'Skema', 'Honor kerja', '', '', '', 'Tunjangan', '', '', '', 'Pendidikan dan masa bakti', '', '', '', 'Transport', '', '', 'Potongan', 'Total diterima'],
            ['Nama', 'TU/Guru', 'Beban (JP/minggu Guru; jam manual TU)', 'Tarif', 'Hadir (%) manual', 'Jumlah honor', 'Jabatan', 'Operasional', 'Pendidikan tambahan', 'Wali kelas', 'Poin pendidikan', 'Poin masa bakti manual', 'Pengali', 'Jumlah', 'Hari', 'Tarif/hari', 'Jumlah', 'Potongan lain', 'Total'],
        ];
        $income = $deduction = $net = '0.00';
        foreach ($this->rows as $row) {
            $input = $row->snapshot['input'];
            $result = $row->snapshot['result'];
            $data[] = [
                $row->snapshot['employee_name'], strtoupper($row->scheme), $input['workload'], $input['honor_rate'],
                $input['attendance_percent'], $result['components'][0]['amount'], $input['position_allowance'],
                $input['operational_allowance'], $input['education_allowance'], $input['homeroom_allowance'],
                $input['education_points'], $input['tenure_points'], $input['point_rate'], $result['components'][1]['amount'],
                count($input['transport_dates']), $input['transport_rate'], $result['components'][6]['amount'], $result['deduction'], $result['net'],
            ];
            $income = bcadd($income, $result['income'], 2);
            $deduction = bcadd($deduction, $result['deduction'], 2);
            $net = bcadd($net, $result['net'], 2);
        }
        $data[] = ['Jumlah pendapatan', $income, 'Jumlah potongan', $deduction, 'Total diterima', $net];
        $data[] = ['Persentase dan poin masa bakti diisi manual. Setiap pegawai memakai versi terbaru pada unit dan bulan ini.'];
        $data[] = [];
        $data[] = ['Ketua Yayasan', '', '', '', '', '', 'Kepala Sekolah', '', '', '', '', '', 'Bendahara'];
        $data[] = [];
        $data[] = ['Nama / tanda tangan: __________________', '', '', '', '', '', 'Nama / tanda tangan: __________________', '', '', '', '', '', 'Nama / tanda tangan: __________________'];

        return $data;
    }

    public function registerEvents(): array
    {
        return [AfterSheet::class => function (AfterSheet $event) {
            $sheet = $event->sheet->getDelegate();
            $sheet->freezePane('C4');
            $sheet->getStyle('A1:S3')->getFont()->setBold(true);
            foreach (['C2:F2', 'G2:J2', 'K2:N2', 'O2:Q2'] as $range) {
                $sheet->mergeCells($range);
            }
            $sheet->getPageSetup()->setOrientation('landscape')->setFitToWidth(1)->setFitToHeight(0)->setRowsToRepeatAtTopByStartAndEnd(1, 3);
        }];
    }
}
