<?php

namespace App\Services;

use App\Models\Presensi;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class PiketPresensiService
{
    /**
     * Piket adalah observasi; presensi adalah bukti utama.
     * Konflik ditandai perlu_cek, bukan menimpa presensi.
     *
     * @return array{perlu_cek: bool, catatan: ?string, presensi_status: ?string, presensi_jam: ?string}
     */
    public static function conflict(
        int $pegawaiId,
        string $tanggal,
        ?string $statusAbsen,
        ?string $waktuPiket = null,
        ?int $unitId = null,
        ?int $jadwalId = null,
        ?Collection $records = null,
    ): array {
        $empty = [
            'diperiksa' => false,
            'perlu_cek' => false,
            'catatan' => null,
            'presensi_status' => null,
            'presensi_jam' => null,
        ];

        if ($pegawaiId <= 0 || ! in_array($statusAbsen, ['sakit', 'izin', 'cuti', 'alpa', 'tidak_terlihat'], true)) {
            return $empty;
        }
        $empty['diperiksa'] = true;

        $records ??= Presensi::query()
            ->where('pegawai_id', $pegawaiId)
            ->whereDate('tanggal', $tanggal)
            ->whereNotNull('jam_masuk')
            ->whereIn('status', ['hadir', 'telat'])
            ->orderBy('jam_masuk')
            ->get(['pegawai_id', 'tanggal', 'unit_sekolah_id', 'jadwal_id', 'status', 'jam_masuk']);

        $presensi = $records->first(fn ($row) => (int) $row->pegawai_id === $pegawaiId
            && Carbon::parse($row->tanggal)->toDateString() === $tanggal
            && ($unitId === null || (int) $row->unit_sekolah_id === $unitId)
            && ($jadwalId === null || (int) $row->jadwal_id === $jadwalId));

        if (! $presensi) {
            return $empty;
        }

        $jamPresensi = $presensi->jam_masuk ? substr((string) $presensi->jam_masuk, 0, 5) : null;
        $jamPiket = $waktuPiket
            ? (str_contains($waktuPiket, ' ') ? Carbon::parse($waktuPiket)->format('H:i') : substr($waktuPiket, 0, 5))
            : null;
        $labelPiket = $statusAbsen === 'tidak_terlihat' ? 'guru tidak terlihat' : ucfirst($statusAbsen);

        return [
            'diperiksa' => true,
            'perlu_cek' => true,
            'catatan' => trim(sprintf(
                'Presensi %s pukul %s; petugas mencatat %s%s. '.($jadwalId ? 'Presensi sesuai jadwal yang dipilih.' : 'Perbandingan satu hari di unit ini; belum memastikan keberadaan di kelas.'),
                $presensi->status,
                $jamPresensi ?: '-',
                $labelPiket,
                $jamPiket ? ' pukul '.$jamPiket : '',
            )),
            'presensi_status' => $presensi->status,
            'presensi_jam' => $jamPresensi,
        ];
    }

    /** Refresh report evidence in one query for both portals. */
    public static function enrichReports(Collection $reports): Collection
    {
        $ids = $reports->flatMap(fn ($report) => collect($report['items']['cek_absen']['entries'] ?? [])
            ->merge($report['items']['kelas_kosong']['entries'] ?? [])->pluck('guru_pegawai_id'))->filter()->unique();
        if ($ids->isEmpty()) {
            return $reports;
        }
        $records = Presensi::whereIn('pegawai_id', $ids)
            ->whereIn('tanggal', $reports->pluck('tanggal')->unique())
            ->whereNotNull('jam_masuk')->whereIn('status', ['hadir', 'telat'])
            ->orderBy('jam_masuk')->get(['pegawai_id', 'tanggal', 'unit_sekolah_id', 'jadwal_id', 'status', 'jam_masuk'])
            ->groupBy('pegawai_id');

        return $reports->map(function ($report) use ($records) {
            foreach (['cek_absen', 'kelas_kosong'] as $kode) {
                foreach ($report['items'][$kode]['entries'] ?? [] as $index => $entry) {
                    $id = (int) ($entry['guru_pegawai_id'] ?? 0);
                    $report['items'][$kode]['entries'][$index]['konflik_presensi'] = self::conflict(
                        $id, $report['tanggal'], $kode === 'kelas_kosong' ? 'tidak_terlihat' : ($entry['status_absen'] ?? null),
                        $entry['created_at'] ?? null, $report['unit_id'] ?? null,
                        isset($entry['slot_jadwal_id']) ? (int) $entry['slot_jadwal_id'] : null,
                        $records->get($id, collect()),
                    );
                    if (empty($entry['verified_at']) && ($entry['verified'] ?? null) !== 'klarifikasi' && $id) {
                        $report['items'][$kode]['entries'][$index]['validasi'] = $report['items'][$kode]['entries'][$index]['konflik_presensi']['perlu_cek'] ? 'perlu_cek' : null;
                    }
                }
            }
            $report['perlu_cek'] = collect($report['items'])->flatMap(fn ($item) => $item['entries'] ?? [])
                ->filter(fn ($entry) => empty($entry['verified_at']) && (($entry['validasi'] ?? null) === 'perlu_cek'))
                ->count();

            return $report;
        });
    }

    public static function hasPresence(int $pegawaiId, string $tanggal): bool
    {
        return Presensi::query()
            ->where('pegawai_id', $pegawaiId)
            ->whereDate('tanggal', Carbon::parse($tanggal)->toDateString())
            ->whereIn('status', ['hadir', 'telat'])
            ->exists();
    }
}
