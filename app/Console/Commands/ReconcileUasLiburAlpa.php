<?php

namespace App\Console\Commands;

use App\Models\Presensi;
use App\Services\UasDutyCalendar;
use Carbon\Carbon;
use Illuminate\Console\Command;

class ReconcileUasLiburAlpa extends Command
{
    protected $signature = 'presensi:reconcile-uas-libur
        {--from= : Tanggal awal YYYY-MM-DD}
        {--to= : Tanggal akhir YYYY-MM-DD (default hari ini)}
        {--apply : Hapus alpa otomatis yang terbukti terjadi saat libur UAS}';

    protected $description = 'Bersihkan alpa otomatis guru pada tanggal libur UAS';

    public function handle(): int
    {
        $from = $this->option('from') ? Carbon::parse($this->option('from'))->startOfDay() : null;
        $to = $this->option('to') ? Carbon::parse($this->option('to'))->endOfDay() : Carbon::today()->endOfDay();

        if ($from && $from->gt($to)) {
            $this->error('Tanggal awal harus sebelum atau sama dengan tanggal akhir.');

            return self::FAILURE;
        }

        $query = Presensi::query()
            ->with(['pegawai.units', 'pegawai.jabatans', 'pegawai.mapels'])
            ->where('status', 'alpa')
            ->where('keterangan', 'Tidak hadir (otomatis)')
            ->whereNotNull('unit_sekolah_id')
            ->whereHas('pegawai')
            ->whereExists(function ($subquery) {
                $subquery->selectRaw('1')
                    ->from('pekan_ujian')
                    ->whereColumn('pekan_ujian.unit_sekolah_id', 'presensi.unit_sekolah_id')
                    ->whereColumn('pekan_ujian.tanggal_mulai', '<=', 'presensi.tanggal')
                    ->whereColumn('pekan_ujian.tanggal_selesai', '>=', 'presensi.tanggal');
            })
            ->when($from, fn ($q) => $q->whereDate('tanggal', '>=', $from->toDateString()))
            ->whereDate('tanggal', '<=', $to->toDateString());

        $rows = $query->get();
        if ($rows->isEmpty()) {
            $this->info('Tidak ada alpa otomatis pada pekan UAS.');

            return self::SUCCESS;
        }

        $start = $rows->min(fn (Presensi $row) => Carbon::parse($row->tanggal)->startOfDay());
        $end = $rows->max(fn (Presensi $row) => Carbon::parse($row->tanggal)->startOfDay());
        $pegawai = $rows->pluck('pegawai')->filter()->unique('id')->values();
        $unitIds = $rows->pluck('unit_sekolah_id')->filter()->unique()->all();
        $calendar = app(UasDutyCalendar::class)->forEmployees($pegawai, $unitIds, $start, $end);

        $idsToDelete = $rows->filter(fn (Presensi $row) => UasDutyCalendar::state(
            $calendar,
            $row->pegawai_id,
            $row->unit_sekolah_id,
            $row->tanggal,
        ) === UasDutyCalendar::LIBUR)->pluck('id')->values();

        if (! $this->option('apply')) {
            $this->info($idsToDelete->count().' alpa otomatis teridentifikasi. Tidak ada perubahan. Jalankan ulang dengan --apply untuk menghapus.');

            return self::SUCCESS;
        }

        $deleted = 0;
        foreach ($idsToDelete->chunk(500) as $ids) {
            $deleted += Presensi::whereIn('id', $ids)->delete();
        }

        $this->info("{$deleted} alpa otomatis libur UAS dihapus. Alpa manual dan jadwal pengawas tetap.");

        return self::SUCCESS;
    }
}
