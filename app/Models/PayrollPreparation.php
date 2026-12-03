<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Model;

class PayrollPreparation extends Model
{
    use Auditable;

    protected $fillable = ['unit_sekolah_id', 'pegawai_id', 'period', 'scheme', 'snapshot', 'created_by'];

    protected $casts = ['snapshot' => 'array', 'period' => 'date'];
}
