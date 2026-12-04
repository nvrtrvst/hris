<?php

namespace App\Imports;

use App\Models\Pegawai;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Maatwebsite\Excel\Concerns\ToCollection;
use Maatwebsite\Excel\Concerns\WithHeadingRow;
use RuntimeException;

class PegawaiKomponenImport implements ToCollection, WithHeadingRow
{
    public function __construct(private readonly int $komponenId, private readonly ?array $unitIds = null) {}

    public function collection(Collection $rows): void
    {
        if ($rows->count() > 2000) {
            throw new RuntimeException('Maksimal 2.000 baris per file.');
        }

        $seenIds = [];
        $nominals = [];
        $defaultIds = [];
        foreach ($rows as $row) {
            if ($row->filter(fn ($value) => $value !== null && trim((string) $value) !== '')->isEmpty()) {
                continue;
            }
            $pegawaiIdRaw = isset($row['pegawai_id']) ? trim((string) $row['pegawai_id']) : '';
            $pegawaiId = ctype_digit($pegawaiIdRaw) ? (int) $pegawaiIdRaw : null;
            $nominal = isset($row['nominal']) ? trim((string) $row['nominal']) : null;
            if (! $pegawaiId) {
                throw new RuntimeException('Kolom Pegawai ID wajib berisi ID pegawai yang valid.');
            }
            if (isset($seenIds[$pegawaiId])) {
                throw new RuntimeException("Pegawai ID {$pegawaiId} muncul lebih dari sekali.");
            }
            $seenIds[$pegawaiId] = true;

            if ($nominal !== null && $nominal !== '') {
                if (str_contains($nominal, '-') || ! preg_match('/^(?:\d{1,13}|\d{1,3}(?:[.,]\d{3})+)$/', $nominal)) {
                    throw new RuntimeException("Nominal untuk pegawai ID {$pegawaiId} tidak valid.");
                }
                $digits = preg_replace('/[^0-9]/', '', $nominal);
                if ($digits === '' || strlen($digits) > 13) {
                    throw new RuntimeException("Nominal untuk pegawai ID {$pegawaiId} tidak valid.");
                }
                $nominals[$pegawaiId] = $digits;
            } else {
                $defaultIds[] = $pegawaiId;
            }
        }

        $query = Pegawai::whereIn('id', array_keys($seenIds) ?: $defaultIds);
        if ($this->unitIds !== null) {
            $query->whereHas('units', fn ($units) => $units->whereIn('unit_sekolah.id', $this->unitIds));
        }
        $validIds = $query->pluck('id')->map(fn ($id) => (int) $id)->all();
        if (count($validIds) !== count($seenIds)) {
            throw new RuntimeException('Ada ID pegawai yang tidak ada atau di luar unit yang dapat dikelola. Tidak ada data yang diubah.');
        }

        $timestamp = now();
        $upserts = collect($nominals)->map(fn ($nominal, $pegawaiId) => [
            'pegawai_id' => $pegawaiId,
            'komponen_gaji_id' => $this->komponenId,
            'nominal' => $nominal,
            'created_at' => $timestamp,
            'updated_at' => $timestamp,
        ])->values()->all();
        if ($upserts) {
            foreach (array_chunk($upserts, 150) as $chunk) {
                DB::table('pegawai_komponen_gaji')->upsert(
                    $chunk,
                    ['pegawai_id', 'komponen_gaji_id'],
                    ['nominal', 'updated_at'],
                );
            }
        }
        if ($defaultIds) {
            DB::table('pegawai_komponen_gaji')
                ->where('komponen_gaji_id', $this->komponenId)
                ->whereIn('pegawai_id', $defaultIds)
                ->where('is_applicable', true)
                ->delete();
        }
    }
}
