<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Model;

class EducationLevel extends Model
{
    use Auditable;

    protected $fillable = ['kode', 'nama', 'poin', 'urutan'];

    protected $casts = ['poin' => 'integer', 'urutan' => 'integer'];

    public static function canonicalCode(?string $education): ?string
    {
        if (! $education) {
            return null;
        }

        $key = mb_strtolower(trim(preg_replace('/\s+/', ' ', $education)));
        $key = preg_replace('/\s*\/\s*/', '/', $key);

        return match ($key) {
            'sd', 'sd/sederajat' => 'SD',
            'smp', 'smp/sederajat' => 'SMP',
            'sma', 'smk', 'sma/smk', 'sma/sederajat', 'smk/sederajat' => 'SMA_SMK',
            'diploma i' => 'D1',
            'diploma ii' => 'D2',
            'diploma iii' => 'D3',
            'diploma iv' => 'D4',
            default => strtoupper($key),
        };
    }
}
