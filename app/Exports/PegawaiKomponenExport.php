<?php

namespace App\Exports;

use App\Models\Pegawai;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;

class PegawaiKomponenExport implements FromCollection, WithHeadings, WithMapping
{
    use FormulaEscapable;

    public function __construct(private readonly int $komponenId, private readonly ?array $unitIds = null) {}

    public function collection()
    {
        $query = Pegawai::where('status_aktif', 'aktif')
            ->with(['komponenGaji' => fn ($q) => $q->where('komponen_gaji_id', $this->komponenId)])
            ->orderBy('nama_lengkap');
        if ($this->unitIds !== null) {
            $query->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $this->unitIds));
        }

        return $query->get();
    }

    public function headings(): array
    {
        return ['Pegawai ID', 'Nama Lengkap', 'Nominal'];
    }

    public function map($pegawai): array
    {
        $pivot = $pegawai->komponenGaji->first();
        $row = [$pegawai->id, $pegawai->nama_lengkap, $pivot?->pivot?->nominal ?? ''];

        return array_map([self::class, 'escapeFormula'], $row);
    }
}
