<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\DB;

abstract class TestCase extends BaseTestCase
{
    private bool $skipAutomaticPayrollReview = false;

    protected function withoutAutomaticPayrollAttendanceApproval(): static
    {
        $this->skipAutomaticPayrollReview = true;

        return $this;
    }

    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $path = parse_url((string) $uri, PHP_URL_PATH) ?: '';
        if (strtoupper($method) === 'POST'
            && str_ends_with($path, '/penggajian/run/init')
            && ! $this->skipAutomaticPayrollReview) {
            $this->approvePayrollAttendanceForExistingTest($parameters);
        }

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    private function approvePayrollAttendanceForExistingTest(array $input): void
    {
        $month = (string) ($input['month'] ?? '');
        $year = (string) ($input['year'] ?? '');
        if (! preg_match('/^(0[1-9]|1[0-2])$/', $month) || ! preg_match('/^\d{4}$/', $year)) {
            return;
        }

        $employees = DB::table('pegawai')->where('status_aktif', 'aktif')->pluck('id');
        if ($employees->isEmpty()) {
            return;
        }
        $assignments = DB::table('pegawai_unit')->whereIn('pegawai_id', $employees)->orderByDesc('is_primary')->get(['pegawai_id', 'unit_sekolah_id', 'is_primary'])->groupBy('pegawai_id');
        $selectedUnit = isset($input['unit_sekolah_id']) && $input['unit_sekolah_id'] !== '' ? (int) $input['unit_sekolah_id'] : null;
        $now = now();
        foreach ($assignments as $pegawaiId => $rows) {
            $assignment = $selectedUnit
                ? $rows->firstWhere('unit_sekolah_id', $selectedUnit)
                : ($rows->firstWhere('is_primary', true) ?? $rows->first());
            if (! $assignment) {
                continue;
            }
            DB::table('presensi_payroll_reviews')->updateOrInsert(
                ['pegawai_id' => $pegawaiId, 'unit_sekolah_id' => $assignment->unit_sekolah_id, 'periode_bulan' => $year.'-'.$month],
                ['persentase_harian' => json_encode([]), 'persentase_mingguan' => json_encode([1 => 100]), 'persentase_bulanan' => 100, 'status' => 'disetujui', 'catatan_sumber' => 'Persetujuan otomatis untuk tes payroll lama.', 'disetujui_oleh' => null, 'disetujui_pada' => $now, 'riwayat_perubahan' => json_encode([]), 'created_at' => $now, 'updated_at' => $now]
            );
        }
    }
}
