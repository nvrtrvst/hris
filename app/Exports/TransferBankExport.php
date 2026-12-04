<?php

namespace App\Exports;

use App\Models\Penggajian;
use App\Services\LaporanPdfService;
use Illuminate\Contracts\View\View;
use Maatwebsite\Excel\Concerns\FromView;

class TransferBankExport implements FromView
{
    protected string $periodeBulan;

    public function __construct(string $periodeBulan, private readonly ?array $unitIds = null)
    {
        $this->periodeBulan = $periodeBulan;
    }

    public function view(): View
    {
        $query = Penggajian::with('pegawai.units')
            ->where('periode_bulan', $this->periodeBulan)
            ->whereIn('status', ['finalized', 'paid'])
            ->orderBy('pegawai_id');
        if ($this->unitIds !== null) {
            $query->whereHas('pegawai.units', fn ($units) => $units->whereIn('unit_sekolah.id', $this->unitIds));
        }
        $data = $query->get()
            ->map(function ($p) {
                $pegawai = $p->pegawai;
                $primaryUnit = $pegawai?->units?->first(fn ($unit) => (bool) $unit->pivot?->is_primary)
                    ?? $pegawai?->units?->first();

                return [
                    'nama' => $pegawai?->nama_lengkap ?? '-',
                    'unit' => $primaryUnit?->nama ?? '-',
                    'bank' => $pegawai?->nama_bank ?? '-',
                    'no_rekening' => $pegawai?->no_rekening ?? '-',
                    'nominal' => $p->gaji_bersih,
                ];
            });

        return view('exports.transfer-bank', [
            'periode' => $this->periodeBulan,
            'data' => $data,
            'kop' => app(LaporanPdfService::class)->kopData(
                $this->unitIds !== null && count($this->unitIds) === 1 ? (int) $this->unitIds[0] : null,
            )['kop'],
        ]);
    }
}
