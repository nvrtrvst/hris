<?php

namespace App\Services;

use App\Constants\BobotKehadiran;
use App\Models\Pegawai;
use App\Models\Presensi;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * Agregasi data presensi untuk kebutuhan payroll.
 *
 * Sebelumnya createDraft menjalankan 5 query scan presensi dengan filter tumpang
 * tindih (kehadiran per status, sakit prorata, hari present, lembur disetujui,
 * jumlah hadir per jadwal). Kelas ini menggabungkan semuanya menjadi 1 query
 * + agregasi di PHP — hasilnya identik dengan query lama.
 */
class PresensiAggregator
{
    /** Status kehadiran fisik — menang atas record pasif di tanggal yang sama. */
    private const ACTIVE_STATUSES = ['hadir', 'telat'];

    /** Status pasif — diabaikan saat tanggal yang sama punya kehadiran fisik. */
    private const PASSIVE_STATUSES = ['izin', 'sakit', 'cuti', 'alpa'];

    /**
     * Fetch & agregasi presensi dalam satu periode.
     *
     * @param  Collection<int>  $pegawaiIds  ID pegawai yang diproses (sudah scoped unit)
     * @param  Carbon  $periodeStart  Awal periode (untuk fetch semua record)
     * @param  Carbon  $periodeEnd  Akhir periode (untuk fetch semua record)
     * @param  Carbon  $attendanceCutoff  Batas presensi yang dihitung (lembur & jam mengajar)
     * @param  int|null  $unitScope  Unit admin unit, atau null untuk superadmin
     * @return array{
     *     attendance: Collection,
     *     sakit_prorata: Collection,
     *     sakit_split: Collection,
     *     present_days: Collection,
     *     lembur: Collection,
     *     attended_jadwal: Collection,
     *     harian_pagi: Collection,
     *     alpa_dates: Collection,
     * }
     */
    public function aggregate(Collection $pegawaiIds, Carbon $periodeStart, Carbon $periodeEnd, Carbon $attendanceCutoff, ?int $unitScope = null): array
    {
        $presensiRows = Presensi::whereBetween('tanggal', [
            $periodeStart->format('Y-m-d'),
            $periodeEnd->format('Y-m-d'),
        ])
            ->whereIn('pegawai_id', $pegawaiIds)
            ->get(['pegawai_id', 'jadwal_id', 'tanggal', 'status', 'is_lembur', 'lembur_status', 'jam_masuk', 'jam_keluar', 'persentase_bayar_jam', 'unit_sekolah_id', 'tipe_presensi']);

        return [
            'attendance' => $this->attendanceByPegawai($presensiRows, $unitScope),
            'sakit_prorata' => $this->sakitProrata($presensiRows),
            'sakit_split' => $this->sakitSplitByPegawai($presensiRows, $pegawaiIds, $periodeStart, $attendanceCutoff, $this->wajibTugasByPegawai($pegawaiIds)),
            'present_days' => $this->presentDaysByPegawai($presensiRows, $unitScope),
            'kantor_days' => $this->kantorDaysByPegawai($presensiRows, $unitScope),
            'active_dates' => $this->activeDatesByPegawai($presensiRows),
            'lembur' => $this->lemburByPegawai($presensiRows, $attendanceCutoff),
            'attended_jadwal' => $this->attendedJadwalByPegawai($presensiRows, $attendanceCutoff),
            'harian_pagi' => $this->harianPagiByPegawai($presensiRows, $attendanceCutoff),
            'alpa_dates' => $this->alpaDatesByPegawai($presensiRows, $unitScope),
        ];
    }

    /**
     * Kehadiran per status — skip lembur + scope unit (semantik query lama).
     * Bentuk: pegawai_id => [ {status, total}, ... ] — dikonsumsi computeAttendance.
     *
     * Dedup: record pasif (izin/sakit/cuti/alpa) yang tanggalnya sudah punya
     * kehadiran fisik (hadir/telat) di-abaikan — 1 hari = 1 status. Latar:
     * fix anti-deadlock memakai unique (pegawai_id, presensi_key); record izin
     * dari generatePresensi (jadwal_id NULL → presensi_key NULL) + absen real
     * di tanggal sama jadi 2 record — tanpa dedup ini hari itu terhitung
     * hadir DAN izin (double-count).
     */
    private function attendanceByPegawai(Collection $rows, ?int $unitScope): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && ($unitScope === null || $p->unit_sekolah_id == $unitScope || $p->unit_sekolah_id === null))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $this->dedupPassiveByActiveDate($pegawaiRows)
                ->groupBy('status')
                // 1 hari = 1 hitungan: 2 record aktif tanggal sama (multi-unit/
                // cover+real) jangan dobel.
                ->map(fn ($statusRows) => (object) [
                    'status' => $statusRows->first()->status,
                    'total' => $statusRows->unique(fn ($p) => $p->tanggal->toDateString())->count(),
                ])
                ->values());
    }

    /**
     * Sakit prorata — SUM(persentase_bayar_jam) per pegawai (tanpa scope unit, semantik lama).
     * Dedup yang sama diterapkan: record sakit yang tanggalnya sudah punya hadir/telat
     * tidak ikut diprorata (konsisten dengan attendanceByPegawai).
     */
    /**
     * Baris alpa per tanggal, setelah dedup pasif-vs-aktif dan scope unit.
     * Dipakai payroll untuk membedakan alpa kantor lama dari alpa hari mengajar.
     */
    private function alpaDatesByPegawai(Collection $rows, ?int $unitScope): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && $p->status === 'alpa'
                && ($unitScope === null || $p->unit_sekolah_id == $unitScope || $p->unit_sekolah_id === null))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $this->dedupPassiveByActiveDate($pegawaiRows)
                ->where('status', 'alpa')
                ->map(fn ($p) => [
                    'tanggal' => $p->tanggal->format('Y-m-d'),
                    'jadwal_id' => $p->jadwal_id,
                    'tipe_presensi' => $p->tipe_presensi,
                    'unit_sekolah_id' => $p->unit_sekolah_id,
                    'keterangan' => $p->keterangan,
                ])
                ->values());
    }

    private function sakitProrata(Collection $rows): Collection
    {
        return $rows
            ->groupBy('pegawai_id')
            ->mapWithKeys(fn ($pegawaiRows, $id) => [$id => (float) $this->dedupPassiveByActiveDate($pegawaiRows)
                ->where('status', 'sakit')
                ->sum('persentase_bayar_jam')]);
    }

    /**
     * Split hari sakit per pegawai: yang tanggalnya dalam range pengajuan izin
     * sakit disetujui berflag surat dokter vs sisanya. Dedup pasif-aktif sama
     * dengan attendanceByPegawai. Dipakai bobot kehadiran payroll/rekap.
     */
    private function sakitSplitByPegawai(Collection $rows, Collection $pegawaiIds, Carbon $periodeStart, Carbon $attendanceCutoff, Collection $wajibTugasByPegawai): Collection
    {
        $sakitRanges = BobotKehadiran::sakitRanges($pegawaiIds->all(), $periodeStart, $attendanceCutoff);

        return $rows
            ->filter(fn ($p) => ! $p->is_lembur && $p->status === 'sakit')
            ->groupBy('pegawai_id')
            ->mapWithKeys(function ($pegawaiRows, $id) use ($sakitRanges, $wajibTugasByPegawai) {
                $dates = $this->dedupPassiveByActiveDate($pegawaiRows)
                    ->where('status', 'sakit')
                    ->pluck('tanggal')
                    ->map(fn ($t) => $t->format('Y-m-d'))
                    ->unique()
                    ->values();

                return [$id => BobotKehadiran::splitSakit(
                    $dates,
                    $sakitRanges->get($id, []),
                    (bool) ($wajibTugasByPegawai->get($id) ?? false),
                )];
            });
    }

    /** Aturan sakit per pegawai mengikuti unit utamanya. */
    private function wajibTugasByPegawai(Collection $pegawaiIds): Collection
    {
        return Pegawai::whereIn('id', $pegawaiIds)
            ->with(['units' => fn ($q) => $q->select('unit_sekolah.id', 'unit_sekolah.sakit_wajib_tugas')])
            ->get()
            ->mapWithKeys(fn ($pegawai) => [
                $pegawai->id => (bool) ($pegawai->unitUtama()?->sakit_wajib_tugas ?? false),
            ]);
    }

    /**
     * Buang record pasif (izin/sakit/cuti/alpa) milik SATU pegawai yang tanggalnya
     * sudah punya record hadir/telat. Kehadiran fisik menang atas catatan pasif.
     *
     * Trade-off: record pasif parsial (mis. sakit setengah hari + hadir sore di
     * tanggal sama) ikut hilang beserta persentase_bayar_jam-nya. Dampak praktis
     * kecil: generatePresensi tidak pernah mengisi persentase_bayar_jam (0), dan
     * prorata yang di-set admin menandakan ketidakhadiran penuh (tanpa hadir di
     * tanggal sama) sehingga tidak tersentuh dedup ini.
     *
     * @param  Collection<int, Presensi>  $pegawaiRows  Record presensi satu pegawai
     */
    private function dedupPassiveByActiveDate(Collection $pegawaiRows): Collection
    {
        $activeDates = $pegawaiRows
            ->filter(fn ($p) => in_array($p->status, self::ACTIVE_STATUSES, true))
            ->pluck('tanggal')
            ->map(fn ($t) => $t->format('Y-m-d'))
            ->flip();

        return $pegawaiRows->filter(fn ($p) => in_array($p->status, self::ACTIVE_STATUSES, true)
            || ! $activeDates->has($p->tanggal->format('Y-m-d')));
    }

    /**
     * Hari hadir/telat dedup per tanggal — tunjangan kehadiran dibayar 1x/hari.
     */
    private function presentDaysByPegawai(Collection $rows, ?int $unitScope): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && in_array($p->status, self::ACTIVE_STATUSES, true)
                && ($unitScope === null || $p->unit_sekolah_id == $unitScope || $p->unit_sekolah_id === null))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $pegawaiRows->pluck('tanggal')
                ->map(fn ($tanggal) => $tanggal->format('Y-m-d'))
                ->unique()
                ->count());
    }

    /**
     * Hari kantor-masuk (transport harian): tipe kantor + jam_masuk tercatat +
     * hadir/telat, dedup per tanggal. Auto-cover tanpa jam_masuk dikecualikan.
     */
    private function kantorDaysByPegawai(Collection $rows, ?int $unitScope): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && in_array($p->status, self::ACTIVE_STATUSES, true)
                && $p->tipe_presensi === 'kantor'
                && $p->jam_masuk !== null
                && ($unitScope === null || $p->unit_sekolah_id == $unitScope || $p->unit_sekolah_id === null))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $pegawaiRows->pluck('tanggal')
                ->map(fn ($tanggal) => $tanggal->format('Y-m-d'))
                ->unique()
                ->values()
                ->all());
    }

    /**
     * Tanggal berkehadiran fisik per pegawai (hadir/telat apa pun tipenya) —
     * untuk mengecualikan hari ½ (flag) yang sudah tercatat hadir.
     */
    private function activeDatesByPegawai(Collection $rows): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && in_array($p->status, self::ACTIVE_STATUSES, true))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $pegawaiRows->pluck('tanggal')
                ->map(fn ($tanggal) => $tanggal->format('Y-m-d'))
                ->unique()
                ->flip()
                ->all());
    }

    /**
     * Lembur disetujui — jam_masuk/jam_keluar untuk hitung durasi.
     */
    private function lemburByPegawai(Collection $rows, Carbon $attendanceCutoff): Collection
    {
        return $rows
            ->filter(fn ($p) => $p->is_lembur
                && $p->lembur_status === 'disetujui'
                && $p->jam_masuk !== null
                && $p->jam_keluar !== null
                && $p->tanggal->lte($attendanceCutoff))
            ->groupBy('pegawai_id');
    }

    /**
     * Jam masuk paling awal per pegawai per tanggal untuk aturan hadir harian.
     * Hanya presensi hadir/telat dengan jam_masuk; lembur dikecualikan.
     */
    private function harianPagiByPegawai(Collection $rows, Carbon $attendanceCutoff): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && in_array($p->status, self::ACTIVE_STATUSES, true)
                && $p->jam_masuk !== null
                && $p->tanggal->lte($attendanceCutoff))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $pegawaiRows
                ->groupBy(fn ($p) => $p->tanggal->format('Y-m-d'))
                ->map(fn ($tanggalRows) => $tanggalRows->min('jam_masuk'))
                ->all());
    }

    /**
     * Jumlah hadir per jadwal — dinamis_jam_mengajar 'hanya_hadir'.
     */
    private function attendedJadwalByPegawai(Collection $rows, Carbon $attendanceCutoff): Collection
    {
        return $rows
            ->filter(fn ($p) => ! $p->is_lembur
                && in_array($p->status, self::ACTIVE_STATUSES, true)
                && $p->jadwal_id !== null
                && $p->tanggal->lte($attendanceCutoff))
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => $pegawaiRows->groupBy('jadwal_id')->map->count());
    }
}
