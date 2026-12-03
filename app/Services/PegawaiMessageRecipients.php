<?php

namespace App\Services;

use App\Models\Pegawai;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

class PegawaiMessageRecipients
{
    public function resolve(User $sender, array $input): Collection
    {
        $unitIds = array_map('intval', $input['unit_ids'] ?? []);
        $pegawaiIds = array_map('intval', $input['pegawai_ids'] ?? []);
        $unitId = $sender->unit_sekolah_id;
        $global = $sender->can('view_all_units');

        if (! $unitIds) {
            throw ValidationException::withMessages(['unit_ids' => 'Pilih unit penerima terlebih dahulu.']);
        }

        if (! $global && (! $unitId || array_diff($unitIds, [$unitId]))) {
            throw ValidationException::withMessages(['unit_ids' => 'Unit di luar akses Anda.']);
        }

        $allowed = Pegawai::query()->where('status_aktif', 'aktif')
            ->when(! $global, fn ($q) => $q->forUnit($unitId));

        if ($unitIds) {
            $allowed->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $unitIds));
        }

        if ($pegawaiIds) {
            $count = (clone $allowed)->whereIn('id', $pegawaiIds)->count();
            if ($count !== count($pegawaiIds)) {
                throw ValidationException::withMessages(['pegawai_ids' => 'Ada pegawai di luar akses atau tidak aktif.']);
            }
        }

        if (! $input['target_all']) {
            return $allowed->whereIn('id', $pegawaiIds)->with('user:id,email')->get(['id', 'user_id', 'nama_lengkap', 'email', 'no_hp', 'whatsapp_consent_at']);
        }

        return $allowed->with('user:id,email')->get(['id', 'user_id', 'nama_lengkap', 'email', 'no_hp', 'whatsapp_consent_at']);
    }

    public function phone(?string $raw): ?string
    {
        $digits = preg_replace('/\D+/', '', $raw ?? '');
        if (str_starts_with($digits, '0')) {
            $digits = '62'.substr($digits, 1);
        }

        return preg_match('/^62[0-9]{8,13}$/', $digits) ? $digits : null;
    }
}
