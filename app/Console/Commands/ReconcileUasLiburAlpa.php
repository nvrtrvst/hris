<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

class ReconcileUasLiburAlpa extends Command
{
    protected $signature = 'presensi:reconcile-uas-libur
        {--from= : Tanggal awal YYYY-MM-DD}
        {--to= : Tanggal akhir YYYY-MM-DD}
        {--apply : Tidak mengubah data}';

    protected $description = 'Perintah lama; alpa otomatis selama UAS kini berlaku';

    public function handle(): int
    {
        $this->info('Guru tanpa jadwal mengawas tetap wajib hadir selama UAS. Alpa otomatis tidak dihapus.');

        return self::SUCCESS;
    }
}
