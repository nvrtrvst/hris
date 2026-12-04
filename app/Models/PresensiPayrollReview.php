<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PresensiPayrollReview extends Model
{
    protected $fillable = [
        'unit_sekolah_id', 'pegawai_id', 'periode_bulan', 'persentase_harian',
        'persentase_mingguan', 'persentase_bulanan', 'status', 'catatan_sumber',
        'disetujui_oleh', 'disetujui_pada', 'riwayat_perubahan',
    ];

    protected function casts(): array
    {
        return [
            'persentase_harian' => 'array',
            'persentase_mingguan' => 'array',
            'persentase_bulanan' => 'decimal:2',
            'disetujui_pada' => 'datetime',
            'riwayat_perubahan' => 'array',
        ];
    }

    public function pegawai(): BelongsTo
    {
        return $this->belongsTo(Pegawai::class);
    }

    public function unitSekolah(): BelongsTo
    {
        return $this->belongsTo(UnitSekolah::class);
    }

    public function penyetuju(): BelongsTo
    {
        return $this->belongsTo(User::class, 'disetujui_oleh');
    }
}
