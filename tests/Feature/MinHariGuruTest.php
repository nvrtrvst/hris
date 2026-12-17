<?php

namespace Tests\Feature;

use App\Exports\LaporanRekapKehadiranExport;
use App\Exports\LaporanRekapKehadiranHarianExport;
use App\Http\Controllers\MobileController;
use App\Models\HariLibur;
use App\Models\Jabatan;
use App\Models\Pegawai;
use App\Models\Presensi;
use App\Models\UnitPresensiModeHistory;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Support\HariKerja;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Validation\ValidationException;
use ReflectionMethod;
use Tests\TestCase;

class MinHariGuruTest extends TestCase
{
    use RefreshDatabase;

    private UnitSekolah $unit;

    private Jabatan $guruJabatan;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow('2026-11-05 07:00:00');

        $this->unit = UnitSekolah::create([
            'nama' => 'SMP Kuota Test',
            'singkatan' => 'SKT',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'radius_meter' => 100,
            'durasi_jp' => 45,
            'jam_masuk_kantor' => '07:00',
            'jam_pulang_kantor' => '15:00',
            'min_hari_minggu' => 4,
            'min_hari_berlaku_mulai' => '2026-11-02',
        ]);
        $this->guruJabatan = Jabatan::create(['nama' => 'Guru', 'is_guru' => true]);

        UnitPresensiModeHistory::create([
            'unit_sekolah_id' => $this->unit->id,
            'mode' => UnitPresensiModeHistory::MODE_HANYA_JADWAL,
            'berlaku_mulai' => '2026-11-01',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_full_week_target_quota(): void
    {
        $pegawai = $this->pegawai('Guru Penuh');

        $pegawai->jadwals()->create([
            'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Senin',
            'jam_mulai' => '07:00:00',
            'jam_selesai' => '07:45:00',
            'jenis_jadwal' => 'mengajar',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);
        $pegawai->jadwals()->create([
            'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Rabu',
            'jam_mulai' => '07:00:00',
            'jam_selesai' => '07:45:00',
            'jenis_jadwal' => 'mengajar',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);

        $start = Carbon::parse('2026-11-02');
        $end = Carbon::parse('2026-11-08');
        $holidayMap = [
            'national_dates' => [],
            'unit_dates' => [],
        ];

        $weeks = HariKerja::mingguKerjaGuru($pegawai, $this->unit, $start, $end, $holidayMap);
        $week = $weeks[0];

        $this->assertSame(4, $week['target']);
        $this->assertSame(4, $week['hari_kerja']);
        $this->assertCount(2, $week['segments'][0]['scheduled_dates']);
        $this->assertCount(5, $week['segments'][0]['quota_dates']);
    }

    public function test_holiday_deduction_lowers_target(): void
    {
        $pegawai = $this->pegawai('Guru Libur');

        HariLibur::create([
            'unit_sekolah_id' => null,
            'tanggal' => '2026-11-05',
            'nama' => 'Libur Nasional',
        ]);
        HariLibur::create([
            'unit_sekolah_id' => null,
            'tanggal' => '2026-11-06',
            'nama' => 'Libur Nasional',
        ]);

        $start = Carbon::parse('2026-11-02');
        $end = Carbon::parse('2026-11-08');
        $holidayMap = [
            'national_dates' => ['2026-11-05', '2026-11-06'],
            'unit_dates' => [],
        ];

        $weeks = HariKerja::mingguKerjaGuru($pegawai, $this->unit, $start, $end, $holidayMap);
        $week = $weeks[0];

        $this->assertSame(3, $week['target']);
        $this->assertSame(3, $week['hari_kerja']);
    }

    public function test_approved_leave_counts_toward_quota(): void
    {
        $pegawai = $this->pegawai('Guru Izin');

        Presensi::forceCreate([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $this->unit->id,
            'jadwal_id' => null,
            'tanggal' => '2026-11-04',
            'jam_masuk' => null,
            'jam_keluar' => null,
            'status' => 'izin',
            'is_lembur' => false,
            'tipe_presensi' => 'kantor',
        ]);

        $kuota = $this->invokeKuotaMingguGuru($pegawai, Carbon::parse('2026-11-05'));

        $this->assertTrue($kuota['aktif']);
        $this->assertSame(4, $kuota['target']);
        $this->assertSame(1, $kuota['terpenuhi']);
        $this->assertSame(3, $kuota['kurang']);
    }

    public function test_mid_week_effective_date_prorates_target(): void
    {
        $this->unit->update(['min_hari_berlaku_mulai' => '2026-11-04']);

        $pegawai = $this->pegawai('Guru Tengah Minggu');

        $start = Carbon::parse('2026-11-02');
        $end = Carbon::parse('2026-11-08');
        $holidayMap = [
            'national_dates' => [],
            'unit_dates' => [],
        ];

        $weeks = HariKerja::mingguKerjaGuru($pegawai, $this->unit, $start, $end, $holidayMap);
        $week = $weeks[0];

        $this->assertSame(3, $week['target']);
        $this->assertSame(3, $week['hari_kerja']);
    }

    public function test_mobile_gate_blocks_office_checkin_when_quota_full(): void
    {
        $pegawai = $this->pegawai('Guru Kuota Penuh');

        foreach (['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'] as $tanggal) {
            Presensi::forceCreate([
                'pegawai_id' => $pegawai->id,
                'unit_sekolah_id' => $this->unit->id,
                'jadwal_id' => null,
                'tanggal' => $tanggal,
                'jam_masuk' => '07:00:00',
                'jam_keluar' => null,
                'status' => 'hadir',
                'is_lembur' => false,
                'tipe_presensi' => 'kantor',
            ]);
        }

        $kuota = $this->invokeKuotaMingguGuru($pegawai, Carbon::parse('2026-11-05'));

        $this->assertTrue($kuota['aktif']);
        $this->assertSame(4, $kuota['target']);
        $this->assertSame(4, $kuota['terpenuhi']);
        $this->assertSame(0, $kuota['kurang']);

        $method = new ReflectionMethod($this->makeMobileController(), 'assertKuotaKantor');
        $method->setAccessible(true);

        $this->expectException(ValidationException::class);
        $method->invoke($this->makeMobileController(), $pegawai);
    }

    public function test_mobile_gate_allows_checkin_when_quota_not_full(): void
    {
        $pegawai = $this->pegawai('Guru Kuota Belum Penuh');

        Presensi::forceCreate([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $this->unit->id,
            'jadwal_id' => null,
            'tanggal' => '2026-11-02',
            'jam_masuk' => '07:00:00',
            'jam_keluar' => null,
            'status' => 'hadir',
            'is_lembur' => false,
            'tipe_presensi' => 'kantor',
        ]);

        $kuota = $this->invokeKuotaMingguGuru($pegawai, Carbon::parse('2026-11-05'));

        $this->assertTrue($kuota['aktif']);
        $this->assertSame(4, $kuota['target']);
        $this->assertSame(1, $kuota['terpenuhi']);
        $this->assertSame(3, $kuota['kurang']);

        $method = new ReflectionMethod($this->makeMobileController(), 'assertKuotaKantor');
        $method->setAccessible(true);

        $method->invoke($this->makeMobileController(), $pegawai);

        $this->assertTrue(true, 'Check-in diizinkan saat kuota belum penuh');
    }

    public function test_matriks_harian_menandai_hari_bebas_dan_wajib(): void
    {
        $pegawai = $this->pegawai('Guru Matriks');

        $export = new LaporanRekapKehadiranHarianExport('2026-11-02', '2026-11-08', $this->unit->id, null, null, null);
        $row = $export->collection()->first();

        // Hari kantor tambahan bebas dipilih: tidak ada tanggal ALPA buatan.
        foreach (['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'] as $date) {
            $this->assertSame('P', $row['cells'][$date]);
        }
        $this->assertSame(0, $row['alpa_kuota'], 'Minggu berjalan belum boleh dinyatakan ALPA kuota.');
        $this->assertSame('L', $row['cells']['2026-11-07'], 'Akhir pekan = libur');
        $this->assertSame('L', $row['cells']['2026-11-08'], 'Akhir pekan = libur');
    }

    public function test_matriks_harian_semua_hari_kerja_bebas_saat_hadir_mencukupi_kuota(): void
    {
        $pegawai = $this->pegawai('Guru Hadir Cukup');

        foreach (['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'] as $tanggal) {
            Presensi::forceCreate([
                'pegawai_id' => $pegawai->id,
                'unit_sekolah_id' => $this->unit->id,
                'jadwal_id' => null,
                'tanggal' => $tanggal,
                'jam_masuk' => '07:00:00',
                'jam_keluar' => '08:00:00',
                'status' => 'hadir',
                'is_lembur' => false,
                'tipe_presensi' => 'kantor',
            ]);
        }

        $export = new LaporanRekapKehadiranHarianExport('2026-11-02', '2026-11-08', $this->unit->id, null, null, null);
        $row = $export->collection()->first();

        $this->assertSame('H', $row['cells']['2026-11-02']);
        $this->assertSame('B', $row['cells']['2026-11-06'], 'Kuota terpenuhi → hari sisanya bebas');
    }

    public function test_tiga_hari_mengajar_tanpa_hari_kantor_tambahan_menghasilkan_satu_alpa_kuota(): void
    {
        Carbon::setTestNow('2026-11-09 07:00:00');
        $pegawai = $this->pegawai('Guru Kurang Satu Hari');
        foreach (['Senin', 'Selasa', 'Rabu'] as $hari) {
            $pegawai->jadwals()->create([
                'unit_sekolah_id' => $this->unit->id,
                'hari' => $hari,
                'jam_mulai' => '07:00:00',
                'jam_selesai' => '07:45:00',
                'jenis_jadwal' => 'mengajar',
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
            ]);
        }
        foreach (['2026-11-02', '2026-11-03', '2026-11-04'] as $date) {
            $this->hadir($pegawai, $date);
        }

        $daily = new LaporanRekapKehadiranHarianExport('2026-11-02', '2026-11-08', $this->unit->id);
        $row = $daily->collection()->first();
        $this->assertSame('P', $row['cells']['2026-11-05']);
        $this->assertSame('P', $row['cells']['2026-11-06']);
        $this->assertSame(1, $row['alpa_kuota']);
        $this->assertSame(1, $row['alpa']);
        $this->assertSame(4, $row['hariKerja']);

        $aggregate = new LaporanRekapKehadiranExport('2026-11-02', '2026-11-08', $this->unit->id);
        $this->assertSame(1, $aggregate->collection()->first()['alpa_kuota']);
        $this->assertSame(1, $aggregate->collection()->first()['alpa']);
    }

    public function test_hari_kantor_tambahan_bebas_dipilih_dan_memenuhi_kuota(): void
    {
        Carbon::setTestNow('2026-11-09 07:00:00');
        $pegawai = $this->pegawai('Guru Memilih Jumat');
        foreach (['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06'] as $date) {
            $this->hadir($pegawai, $date);
        }

        $daily = new LaporanRekapKehadiranHarianExport('2026-11-02', '2026-11-08', $this->unit->id);
        $row = $daily->collection()->first();
        $this->assertSame('H', $row['cells']['2026-11-06']);
        $this->assertSame('B', $row['cells']['2026-11-05']);
        $this->assertSame(0, $row['alpa_kuota']);
        $this->assertSame(0, $row['alpa']);
    }

    public function test_alpa_jadwal_tidak_dihitung_lagi_sebagai_alpa_kuota(): void
    {
        Carbon::setTestNow('2026-11-09 07:00:00');
        $pegawai = $this->pegawai('Guru Tidak Hadir Selasa');
        foreach (['Senin', 'Selasa', 'Rabu'] as $hari) {
            $pegawai->jadwals()->create([
                'unit_sekolah_id' => $this->unit->id,
                'hari' => $hari,
                'jam_mulai' => '07:00:00',
                'jam_selesai' => '07:45:00',
                'jenis_jadwal' => 'mengajar',
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
            ]);
        }
        foreach (['2026-11-02', '2026-11-04', '2026-11-05'] as $date) {
            $this->hadir($pegawai, $date);
        }

        $daily = new LaporanRekapKehadiranHarianExport('2026-11-02', '2026-11-08', $this->unit->id);
        $row = $daily->collection()->first();
        $this->assertSame('A', $row['cells']['2026-11-03']);
        $this->assertSame(0, $row['alpa_kuota']);
        $this->assertSame(1, $row['alpa']);
    }

    public function test_kuota_minggu_lintas_bulan_masuk_bulan_hari_minggu(): void
    {
        Carbon::setTestNow('2026-12-07 07:00:00');
        $pegawai = $this->pegawai('Guru Lintas Bulan');
        foreach (['Senin', 'Selasa', 'Rabu'] as $hari) {
            $pegawai->jadwals()->create([
                'unit_sekolah_id' => $this->unit->id,
                'hari' => $hari,
                'jam_mulai' => '07:00:00',
                'jam_selesai' => '07:45:00',
                'jenis_jadwal' => 'mengajar',
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
            ]);
        }
        foreach (['2026-11-30', '2026-12-01', '2026-12-02'] as $date) {
            $this->hadir($pegawai, $date);
        }

        $november = new LaporanRekapKehadiranHarianExport('2026-11-30', '2026-11-30', $this->unit->id);
        $desember = new LaporanRekapKehadiranHarianExport('2026-12-01', '2026-12-06', $this->unit->id);
        $this->assertSame(0, $november->collection()->first()['alpa_kuota']);
        $this->assertSame(1, $desember->collection()->first()['alpa_kuota']);
        $this->assertSame(1, $desember->collection()->first()['alpa']);

        $aggregate = new LaporanRekapKehadiranExport('2026-12-01', '2026-12-06', $this->unit->id);
        $this->assertSame(1, $aggregate->collection()->first()['alpa_kuota']);
    }

    public function test_hari_kantor_pilihan_di_bulan_sebelumnya_tetap_memenuhi_kuota(): void
    {
        Carbon::setTestNow('2026-12-07 07:00:00');
        $pegawai = $this->pegawai('Guru Memilih Akhir Bulan');
        foreach (['Selasa', 'Rabu', 'Kamis'] as $hari) {
            $pegawai->jadwals()->create([
                'unit_sekolah_id' => $this->unit->id,
                'hari' => $hari,
                'jam_mulai' => '07:00:00',
                'jam_selesai' => '07:45:00',
                'jenis_jadwal' => 'mengajar',
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
            ]);
        }
        foreach (['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'] as $date) {
            $this->hadir($pegawai, $date);
        }

        $daily = new LaporanRekapKehadiranHarianExport('2026-12-01', '2026-12-06', $this->unit->id);
        $aggregate = new LaporanRekapKehadiranExport('2026-12-01', '2026-12-06', $this->unit->id);
        $this->assertSame(0, $daily->collection()->first()['alpa_kuota']);
        $this->assertSame(0, $daily->collection()->first()['alpa']);
        $this->assertSame(0, $aggregate->collection()->first()['alpa']);
    }

    private function hadir(Pegawai $pegawai, string $date): void
    {
        Presensi::forceCreate([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $this->unit->id,
            'jadwal_id' => null,
            'tanggal' => $date,
            'jam_masuk' => '07:00:00',
            'jam_keluar' => '15:00:00',
            'status' => 'hadir',
            'is_lembur' => false,
            'tipe_presensi' => 'kantor',
        ]);
    }

    private function pegawai(string $nama): Pegawai
    {
        $user = User::factory()->create();
        $pegawai = Pegawai::create([
            'user_id' => $user->id,
            'nik' => (string) random_int(1000000000000000, 9999999999999999),
            'nama_lengkap' => $nama,
            'tempat_lahir' => 'Bandung',
            'tanggal_lahir' => '1990-01-01',
            'jenis_kelamin' => 'L',
            'agama' => 'Islam',
            'status_pernikahan' => 'kawin',
            'alamat' => 'Jl. Uji',
            'no_hp' => '08123456789',
            'status_kepegawaian' => 'pegawai_tetap_yayasan',
            'tmt_mengajar' => '2020-01-01',
            'status_aktif' => 'aktif',
            'pendidikan_terakhir' => 'S1',
        ]);
        $pegawai->units()->attach($this->unit->id, [
            'jabatan_id' => $this->guruJabatan->id,
            'is_primary' => true,
        ]);
        $pegawai->load('units', 'jabatans');

        return $pegawai->setRelation('user', $user);
    }

    private function invokeKuotaMingguGuru(Pegawai $pegawai, Carbon $tanggal): array
    {
        $method = new ReflectionMethod($this->makeMobileController(), 'kuotaMingguGuru');
        $method->setAccessible(true);

        return $method->invoke($this->makeMobileController(), $pegawai, $tanggal);
    }

    private function makeMobileController(): MobileController
    {
        return app(MobileController::class);
    }
}
