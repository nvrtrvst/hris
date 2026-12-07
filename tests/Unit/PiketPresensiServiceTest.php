<?php

namespace Tests\Unit;

use App\Services\PiketPresensiService;
use PHPUnit\Framework\TestCase;

class PiketPresensiServiceTest extends TestCase
{
    public function test_presence_must_match_unit_and_selected_schedule(): void
    {
        $records = collect([(object) [
            'pegawai_id' => 7, 'tanggal' => '2026-12-07', 'unit_sekolah_id' => 2,
            'jadwal_id' => 10, 'status' => 'hadir', 'jam_masuk' => '07:00:00',
        ]]);

        $this->assertFalse(PiketPresensiService::conflict(7, '2026-12-07', 'tidak_terlihat', '08:00', 3, 10, $records)['perlu_cek']);
        $this->assertFalse(PiketPresensiService::conflict(7, '2026-12-07', 'tidak_terlihat', '08:00', 2, 11, $records)['perlu_cek']);
        $match = PiketPresensiService::conflict(7, '2026-12-07', 'tidak_terlihat', '08:00', 2, 10, $records);
        $this->assertTrue($match['perlu_cek']);
        $this->assertStringContainsString('guru tidak terlihat pukul 08:00', $match['catatan']);
        $this->assertStringContainsString('sesuai jadwal', $match['catatan']);
    }

    public function test_general_observation_explains_daily_comparison_limit(): void
    {
        $records = collect([(object) [
            'pegawai_id' => 7, 'tanggal' => '2026-12-07', 'unit_sekolah_id' => 2,
            'jadwal_id' => null, 'status' => 'hadir', 'jam_masuk' => '09:00:00',
        ]]);
        $result = PiketPresensiService::conflict(7, '2026-12-07', 'alpa', '08:00', 2, null, $records);
        $this->assertTrue($result['perlu_cek']);
        $this->assertStringContainsString('belum memastikan keberadaan di kelas', $result['catatan']);
        $this->assertSame('09:00', $result['presensi_jam']);
    }
}
