<?php

namespace App\Services;

use App\Models\PekanUjian;
use App\Models\UnitSekolah;
use Carbon\Carbon;

class OfficeWorkHours
{
    public static function forDate(UnitSekolah $unit, Carbon|string $date): array
    {
        $date = Carbon::parse($date);
        $period = PekanUjian::aktifPada($unit->id, $date);
        $start = $date->isSaturday() ? $unit->jam_kerja_sabtu_mulai : ($date->isSunday() ? $unit->jam_kerja_minggu_mulai : $unit->jam_masuk_kantor);
        $end = $date->isSaturday() ? $unit->jam_kerja_sabtu_selesai : ($date->isSunday() ? $unit->jam_kerja_minggu_selesai : $unit->jam_pulang_kantor);

        return ['mulai' => $period?->jam_masuk ?: $start, 'selesai' => $period?->jam_pulang ?: $end, 'nama' => $period?->nama];
    }
}
