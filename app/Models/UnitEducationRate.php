<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UnitEducationRate extends Model
{
    use Auditable;

    protected $fillable = ['unit_sekolah_id', 'tarif_per_poin', 'berlaku_mulai'];

    protected function casts(): array
    {
        return ['tarif_per_poin' => 'decimal:2', 'berlaku_mulai' => 'date'];
    }

    public function unitSekolah(): BelongsTo
    {
        return $this->belongsTo(UnitSekolah::class);
    }
}
