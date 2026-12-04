<?php

namespace App\Exports;

use Maatwebsite\Excel\Events\AfterSheet;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Fill;

trait HasLaporanLetterhead
{
    private array $letterhead = [];

    private string $letterheadTitle = 'LAPORAN';

    private string $letterheadMeta = '';

    private function setLaporanLetterhead(array $kop, string $title, string $meta = ''): void
    {
        $this->letterhead = $kop;
        $this->letterheadTitle = $title;
        $this->letterheadMeta = $meta;
    }

    public function startCell(): string
    {
        return 'A6';
    }

    public function registerEvents(): array
    {
        return [
            AfterSheet::class => function (AfterSheet $event): void {
                $sheet = $event->sheet->getDelegate();
                $lastColumn = Coordinate::stringFromColumnIndex(count($this->headings()));
                $organization = $this->letterhead['organization'] ?? $this->letterhead['name'] ?? '';

                foreach ([1, 2, 3, 4] as $row) {
                    $sheet->mergeCells("A{$row}:{$lastColumn}{$row}");
                }

                $sheet->setCellValue('A1', $organization);
                $sheet->setCellValue('A2', $this->letterheadTitle);
                $sheet->setCellValue('A3', $this->letterheadMeta ?: ($this->letterhead['unit_name'] ?? ''));
                $sheet->setCellValue('A4', $this->letterhead['contact_line'] ?? '');
                $sheet->getStyle('A1')->getFont()->setBold(true)->setSize(15)->getColor()->setRGB('0F3D3E');
                $sheet->getStyle('A2')->getFont()->setBold(true)->setSize(12);
                $sheet->getStyle('A1:A4')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);
                $sheet->getStyle('A3:A4')->getFont()->setSize(9)->getColor()->setRGB('6B7280');
                $sheet->getStyle("A6:{$lastColumn}6")->applyFromArray([
                    'font' => ['bold' => true, 'color' => ['argb' => 'FFFFFFFF']],
                    'fill' => ['fillType' => Fill::FILL_SOLID, 'startColor' => ['argb' => 'FF0F3D3E']],
                    'alignment' => ['vertical' => Alignment::VERTICAL_CENTER, 'wrapText' => true],
                ]);
            },
        ];
    }
}
