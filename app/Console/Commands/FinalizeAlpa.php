<?php

namespace App\Console\Commands;

use App\Models\HariLibur;
use App\Models\Pegawai;
use App\Models\PengajuanIzin;
use App\Models\Presensi;
use App\Services\UasDutyCalendar;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class FinalizeAlpa extends Command
{
    /**
     * Tandai pegawai aktif yang tidak hadir sebagai alpa (H+1, Senin-Jumat).
     * Pegawai dengan jadwal → alpa per-jadwal (tipe mengajar).
     * Pegawai tanpa jadwal → alpa kantor (tipe kantor).
     */
    protected $signature = 'presensi:finalize-alpa
        {--date= : Target date YYYY-MM-DD (default: kemarin/H+1)}
        {--days= : Backfill N hari terakhir (berakhir kemarin)}';

    protected $description = 'Tandai pegawai aktif tanpa kehadiran sebagai alpa';

    public function handle(): int
    {
        $targets = $this->resolveTargets();
        $pegawais = Pegawai::with(['jadwals.pekanUjian', 'units.presensiModeHistories', 'jabatans', 'mapels'])
            ->where('status_aktif', 'aktif')
            ->get();
        $targetDates = collect($targets)->map(fn (Carbon $target) => $target->copy()->startOfDay())->sort();
        $uasCalendar = app(UasDutyCalendar::class)->forEmployees(
            $pegawais,
            $pegawais->flatMap(fn (Pegawai $pegawai) => $pegawai->units->pluck('id'))->unique()->all(),
            $targetDates->first() ?? Carbon::today(),
            $targetDates->last() ?? Carbon::today(),
        );
        $hariIndo = ['Sunday' => 'Minggu', 'Monday' => 'Senin', 'Tuesday' => 'Selasa',
            'Wednesday' => 'Rabu', 'Thursday' => 'Kamis', 'Friday' => 'Jumat', 'Saturday' => 'Sabtu'];

        $marked = 0;
        $skipped = 0;

        foreach ($pegawais as $pegawai) {
            $unitIds = $pegawai->units->pluck('id')->filter()->unique()->toArray();

            foreach ($targets as $target) {
                $hariTarget = $hariIndo[$target->format('l')];
                $tanggal = $target->format('Y-m-d');
                $offUasUnitIds = collect($unitIds)
                    ->filter(fn (int $unitId) => UasDutyCalendar::state($uasCalendar, $pegawai->id, $unitId, $target) === UasDutyCalendar::LIBUR)
                    ->values();

                if ($offUasUnitIds->isNotEmpty()) {
                    Presensi::query()
                        ->where('pegawai_id', $pegawai->id)
                        ->whereDate('tanggal', $tanggal)
                        ->whereIn('unit_sekolah_id', $offUasUnitIds)
                        ->where('status', 'alpa')
                        ->where('keterangan', 'Tidak hadir (otomatis)')
                        ->delete();
                }

                if ($unitIds !== [] && $offUasUnitIds->count() === count($unitIds)) {
                    $skipped++;

                    continue;
                }
                // Hanya hari kerja unit (Senin–Jumat, + Sabtu/Minggu bila unit
                // beroperasi) yang bisa alpa; kecuali pegawai punya jadwal di
                // hari itu (mis. jadwal tetap berjalan walau unit libur).
                $jadwalsEfektif = $pegawai->jadwalsEfektifPada($target);
                $jadwalsEfektif = $jadwalsEfektif->reject(function ($jadwal) use ($uasCalendar, $pegawai, $target) {
                    $state = UasDutyCalendar::state($uasCalendar, $pegawai->id, $jadwal->unit_sekolah_id, $target);

                    return $state !== null && $jadwal->jenis_jadwal !== 'pengawas_ujian';
                });
                $punyaJadwalHari = $jadwalsEfektif->contains(fn ($j) => $j->hari === $hariTarget);
                $unitHari = $pegawai->units
                    ->sortByDesc(fn ($unit) => (bool) ($unit->pivot->is_primary ?? false))
                    ->first(fn ($unit) => ! $offUasUnitIds->contains((int) $unit->id))
                    ?? $pegawai->unitUtama();
                if (! $punyaJadwalHari && ! in_array($hariTarget, Pegawai::hariKerjaUnit($unitHari), true)) {
                    continue;
                }
                // Hari libur (nasional unit-null atau unit terkait) -> lewati.
                if (HariLibur::where('tanggal', $tanggal)
                    ->where(function ($q) use ($unitIds) {
                        $q->whereNull('unit_sekolah_id');
                        if ($unitIds) {
                            $q->orWhereIn('unit_sekolah_id', $unitIds);
                        }
                    })
                    ->exists()
                ) {
                    $skipped++;

                    continue;
                }

                // Izin/cuti/sakit disetujui yang cover tanggal ini -> lewati.
                if (PengajuanIzin::where('pegawai_id', $pegawai->id)
                    ->where('status', 'disetujui')
                    ->where('tanggal_mulai', '<=', $tanggal)
                    ->where('tanggal_selesai', '>=', $tanggal)
                    ->exists()
                ) {
                    $skipped++;

                    continue;
                }

                // Tugas luar/kantor (hadir utuh) -> jangan tandai alpa sama sekali.
                $hasTugas = Presensi::where('pegawai_id', $pegawai->id)
                    ->where('tanggal', $tanggal)
                    ->whereIn('tipe_presensi', ['tugas_luar', 'tugas_kantor'])
                    ->where('status', '!=', 'alpa')
                    ->exists();
                if ($hasTugas) {
                    $skipped++;

                    continue;
                }

                // Slot piket bukan sesi presensi: lewati (akuntabilitas via
                // laporan piket). Piket-only ikut logika kantor di bawah.
                $modeHanyaJadwal = $pegawai->presensiHanyaJadwalPada($target);
                if ($modeHanyaJadwal) {
                    $adaJadwalWajib = $jadwalsEfektif->contains(
                        fn ($j) => $j->hari === $hariTarget
                            && in_array($j->jenis_jadwal, ['mengajar', 'piket', 'pengawas_ujian'], true)
                    );
                    if (! $adaJadwalWajib) {
                        $skipped++;

                        continue;
                    }
                }

                $jadwalsHari = $jadwalsEfektif
                    ->filter(fn ($j) => $j->hari === $hariTarget && $j->jenis_jadwal !== 'piket')
                    ->when($modeHanyaJadwal, fn ($items) => $items->whereIn('jenis_jadwal', ['mengajar', 'pengawas_ujian']));

                // Per-jadwal alpa-mengajar: jalan untuk SEMUA pegawai yang punya jadwal hari itu,
                // baik sudah hadir sebagian maupun tidak hadir sama sekali.
                foreach ($jadwalsHari as $jadwal) {
                    $jadwalPresent = Presensi::where('pegawai_id', $pegawai->id)
                        ->where('jadwal_id', $jadwal->id)
                        ->where('tanggal', $tanggal)
                        ->where('status', '!=', 'alpa')
                        ->exists();
                    if ($jadwalPresent) {
                        continue;
                    }
                    if (! $jadwal->unit_sekolah_id) {
                        continue;
                    }
                    $row = Presensi::firstOrCreate(
                        ['pegawai_id' => $pegawai->id, 'jadwal_id' => $jadwal->id, 'tanggal' => $tanggal],
                        ['unit_sekolah_id' => $jadwal->unit_sekolah_id, 'tipe_presensi' => 'mengajar', 'keterangan' => 'Tidak hadir (otomatis)'],
                    );
                    if ($row->wasRecentlyCreated) {
                        $row->status = 'alpa';
                        $row->save();
                        $marked++;
                    }
                }

                if ($jadwalsHari->isNotEmpty()) {
                    continue;
                }

                // Piket-only pada mode hanya-jadwal tidak membuat alpa kantor.
                if ($modeHanyaJadwal) {
                    $skipped++;

                    continue;
                }

                // Guru tidak tetap tanpa jadwal → bukan alpa, skip total.
                if (! $pegawai->wajib_kantor) {
                    $skipped++;

                    continue;
                }

                // Tak ada jadwal sama sekali -> alpa kehadiran (kantor).
                $unitId = $this->resolveUnitId($pegawai, $offUasUnitIds->all());
                if (! $unitId) {
                    $skipped++;

                    continue;
                }
                $row = Presensi::firstOrCreate(
                    ['pegawai_id' => $pegawai->id, 'jadwal_id' => null, 'tipe_presensi' => 'kantor', 'tanggal' => $tanggal],
                    ['unit_sekolah_id' => $unitId, 'keterangan' => 'Tidak hadir (otomatis)'],
                );
                if ($row->wasRecentlyCreated) {
                    $row->status = 'alpa';
                    $row->save();
                    $marked++;
                } else {
                    $skipped++;
                }
            }
        }

        $this->info("Selesai. {$marked} alpa di-mark, {$skipped} dilewati.");

        return self::SUCCESS;
    }

    /**
     * Cari unit_sekolah_id pegawai secara robust: baca FK langsung dari pivot
     * pegawai_unit (hindari scope soft-delete di relasi units()), lalu fallback
     * ke unit_sekolah_id milik User. Null hanya jika benar-benar tak ada unit.
     */
    private function resolveUnitId(Pegawai $pegawai, array $excludeUnitIds = []): ?int
    {
        $query = DB::table('pegawai_unit')
            ->where('pegawai_id', $pegawai->id)
            ->orderByDesc('is_primary');
        if ($excludeUnitIds !== []) {
            $query->whereNotIn('unit_sekolah_id', $excludeUnitIds);
        }

        $fromPivot = $query->value('unit_sekolah_id');

        if ($fromPivot) {
            return (int) $fromPivot;
        }

        return $pegawai->user?->unit_sekolah_id;
    }

    private function resolveTargets(): array
    {
        if ($this->option('date')) {
            return [Carbon::parse($this->option('date'))];
        }
        if ($this->option('days')) {
            $n = max(1, (int) $this->option('days'));
            $targets = [];
            for ($i = $n - 1; $i >= 0; $i--) {
                $targets[] = Carbon::yesterday()->subDays($i);
            }

            return $targets;
        }

        return [Carbon::yesterday()];
    }
}
