<?php

namespace App\Services;

use App\Models\MataPelajaran;
use Illuminate\Validation\ValidationException;

class MataPelajaranScope
{
    public function availableForUnit(int|string|null $unitId)
    {
        return MataPelajaran::query()
            ->where(function ($query) use ($unitId) {
                $query->whereNull('unit_sekolah_id');
                if ($unitId) {
                    $query->orWhere('unit_sekolah_id', $unitId);
                }
            });
    }

    public function assertAvailable(int|string $mapelId, int|string|null $unitId): void
    {
        if (! $this->availableForUnit($unitId)->whereKey($mapelId)->exists()) {
            throw ValidationException::withMessages([
                'mata_pelajaran_id' => 'Mata pelajaran tidak tersedia untuk unit yang dipilih.',
            ]);
        }
    }
}
