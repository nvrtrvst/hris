<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Model;

class KomponenGaji extends Model
{
    use Auditable;

    protected $table = 'komponen_gaji';

    protected $fillable = [
        'nama',
        'kode',
        'tipe',
        'jenis',
        'payroll_reference_type_id',
        'mata_pelajaran_id',
        'applies_to_status_kepegawaian',
        'application_mode',
        'syarat_bayar_jam_mengajar',
        'persentase_base',
        'nilai_default',
        'unit_sekolah_id',
        'is_taxable',
        'is_active',
        'urutan',
        'tampil_di_matrix',
    ];

    public function pegawais()
    {
        return $this->belongsToMany(Pegawai::class, 'pegawai_komponen_gaji')
            ->withPivot('nominal', 'is_applicable')
            ->withTimestamps();
    }

    public function unitSekolah()
    {
        return $this->belongsTo(UnitSekolah::class);
    }

    public function mataPelajaran()
    {
        return $this->belongsTo(MataPelajaran::class);
    }

    public function payrollReferenceType()
    {
        return $this->belongsTo(PayrollReferenceType::class);
    }

    public function referenceValues()
    {
        return $this->hasMany(PayrollReferenceValue::class);
    }
}
