<?php

namespace Tests\Feature;

use App\Exports\LaporanPresensiExport;
use App\Models\Jabatan;
use App\Models\Jadwal;
use App\Models\KomponenGaji;
use App\Models\Pegawai;
use App\Models\PekanUjian;
use App\Models\Penggajian;
use App\Models\Presensi;
use App\Models\UnitPresensiModeHistory;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\OfficeWorkHours;
use App\Support\HariKerja;
use Carbon\Carbon;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class PekanUjianTest extends TestCase
{
    use RefreshDatabase;

    private UnitSekolah $unit;

    private Pegawai $guru;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(RolePermissionSeeder::class);

        $this->unit = UnitSekolah::create([
            'nama' => 'SMP Pekan UAS',
            'singkatan' => 'SMPPU',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'radius_meter' => 100,
            'durasi_jp' => 45,
        ]);
        $this->guru = $this->makePegawai('Guru UAS');
    }

    public function test_periode_remedial_memakai_jam_khusus_dan_target_mingguan(): void
    {
        $this->unit->update(['jam_masuk_kantor' => '07:00', 'jam_pulang_kantor' => '14:00', 'min_hari_minggu' => 4, 'min_hari_berlaku_mulai' => '2026-12-01']);
        UnitPresensiModeHistory::create(['unit_sekolah_id' => $this->unit->id, 'mode' => 'hanya_jadwal', 'berlaku_mulai' => '2026-12-01']);
        $this->jadwal('Senin', '08:00:00', '09:30:00', 'mengajar');
        PekanUjian::create(['unit_sekolah_id' => $this->unit->id, 'nama' => 'Remedial', 'jenis_kegiatan' => 'kantor', 'tanggal_mulai' => '2026-12-14', 'tanggal_selesai' => '2026-12-19', 'jam_masuk' => '07:00', 'jam_pulang' => '12:00']);
        $this->assertSame('12:00', substr(OfficeWorkHours::forDate($this->unit, '2026-12-14')['selesai'], 0, 5));
        $this->assertSame('14:00', substr(OfficeWorkHours::forDate($this->unit, '2026-12-21')['selesai'], 0, 5));
        $this->assertSame(0, Jadwal::where('pegawai_id', $this->guru->id)->efektifPada('2026-12-14')->count());
        $weeks = HariKerja::mingguKerjaGuru($this->guru->fresh(), $this->unit, Carbon::parse('2026-12-14'), Carbon::parse('2026-12-20'), []);
        $this->assertSame([], $weeks[0]['segments'][0]['scheduled_dates']);
        $this->assertSame(4, $weeks[0]['target']);
    }

    public function test_periode_kantor_menolak_jam_pulang_sebelum_jam_masuk(): void
    {
        $admin = User::factory()->create(['unit_sekolah_id' => $this->unit->id]);
        $admin->assignRole('admin_unit');
        $this->actingAs($admin, 'web_admin')->post(route('pekan-ujian.store'), [
            'unit_sekolah_id' => $this->unit->id, 'nama' => 'Remedial', 'jenis_kegiatan' => 'kantor',
            'tanggal_mulai' => '2027-01-04', 'tanggal_selesai' => '2027-01-08', 'jam_masuk' => '12:00', 'jam_pulang' => '07:00',
        ])->assertSessionHasErrors('jam_pulang');
    }

    public function test_akses_pekan_ujian_mengikuti_manage_jadwal_bukan_master_data(): void
    {
        $adminUnit = User::factory()->create(['unit_sekolah_id' => $this->unit->id]);
        $adminUnit->assignRole('admin_unit');
        $this->assertFalse($adminUnit->can('manage_master_data'));

        $this->actingAs($adminUnit, 'web_admin')
            ->get(route('pekan-ujian.index'))
            ->assertOk();

        $this->actingAs($adminUnit, 'web_admin')
            ->post(route('pekan-ujian.store'), [
                'unit_sekolah_id' => $this->unit->id,
                'nama' => 'UAS Ganjil',
                'tanggal_mulai' => '2027-01-04',
                'tanggal_selesai' => '2027-01-08',
            ])
            ->assertSessionHasNoErrors();

        $this->assertDatabaseHas('pekan_ujian', [
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
        ]);

        $pimpinan = User::factory()->create(['unit_sekolah_id' => $this->unit->id]);
        $pimpinan->assignRole('pimpinan');
        $this->assertTrue($pimpinan->can('view_jadwal'));

        $this->actingAs($pimpinan, 'web_admin')
            ->get(route('pekan-ujian.index'))
            ->assertForbidden();
    }

    public function test_jadwal_pengawas_tampil_dalam_pekan_uas_unit_yang_berwenang(): void
    {
        $admin = User::factory()->create(['unit_sekolah_id' => $this->unit->id]);
        $admin->assignRole('admin_unit');
        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-12-07',
            'tanggal_selesai' => '2026-12-11',
        ]);
        $jadwal = $this->jadwal('Senin', '08:00:00', '09:30:00', 'pengawas_ujian', $pekan->id);
        $jadwal->update(['kelas_label' => 'Laswiningrat']);
        $unitLain = UnitSekolah::create(['nama' => 'SD Lain', 'singkatan' => 'SDL']);
        $pekanLain = PekanUjian::create([
            'unit_sekolah_id' => $unitLain->id,
            'nama' => 'UAS Unit Lain',
            'tanggal_mulai' => '2026-12-07',
            'tanggal_selesai' => '2026-12-11',
        ]);

        $this->actingAs($admin, 'web_admin')
            ->get(route('pekan-ujian.index', ['tab' => 'jadwal', 'periode_id' => $pekan->id]))
            ->assertInertia(fn ($page) => $page
                ->component('PekanUjian/Index')
                ->where('tab', 'jadwal')
                ->where('pengawas.0.pegawai', $this->guru->nama_lengkap)
                ->where('pengawas.0.ruang', 'Laswiningrat'));
        $this->get(route('pekan-ujian.index', ['tab' => 'jadwal', 'periode_id' => $pekanLain->id]))
            ->assertInertia(fn ($page) => $page
                ->where('selectedPeriodId', $pekan->id)
                ->has('periods', 1));
    }

    public function test_jadwal_efektif_menyembunyikan_mengajar_dan_menampilkan_pengawas(): void
    {
        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);

        $mengajar = $this->jadwal('Senin', '07:00:00', '07:45:00', 'mengajar');
        $pengawas = $this->jadwal('Senin', '07:00:00', '08:30:00', 'pengawas_ujian', $pekan->id);
        $piket = $this->jadwal('Senin', '09:00:00', '10:00:00', 'piket');

        $dalamPeriode = Jadwal::where('pegawai_id', $this->guru->id)->efektifPada('2026-11-02')->pluck('id')->all();
        $this->assertSame([$pengawas->id], $dalamPeriode);

        $luarPeriode = Jadwal::where('pegawai_id', $this->guru->id)->efektifPada('2026-11-09')->pluck('id')->all();
        $this->assertEqualsCanonicalizing([$mengajar->id, $piket->id], $luarPeriode);

        $efektifPegawai = $this->guru->jadwalsEfektifPada('2026-11-03');
        $this->assertTrue($efektifPegawai->contains('id', $pengawas->id));
        $this->assertFalse($efektifPegawai->contains('id', $piket->id));
        $this->assertFalse($efektifPegawai->contains('id', $mengajar->id));
    }

    public function test_mobile_dashboard_jadwal_dan_absen_memakai_jadwal_efektif(): void
    {
        Carbon::setTestNow('2026-11-02 07:00:00');
        Cache::flush();

        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);

        $this->jadwal('Senin', '07:00:00', '07:45:00', 'mengajar');
        $pengawas = $this->jadwal('Senin', '07:00:00', '08:30:00', 'pengawas_ujian', $pekan->id);

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.dashboard'))
            ->assertInertia(fn ($page) => $page
                ->component('Mobile/Dashboard')
                ->where('jadwalsHariIni', fn ($rows) => collect($rows)->pluck('id')->all() === [$pengawas->id]));

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.jadwal'))
            ->assertInertia(fn ($page) => $page
                ->component('Mobile/Jadwal')
                ->where('jadwalPerHari.Senin', fn ($rows) => collect($rows)->pluck('id')->all() === [$pengawas->id]));

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page
                ->component('Mobile/Absen')
                ->where('jadwals', fn ($rows) => collect($rows)->pluck('id')->all() === [$pengawas->id]));

        Carbon::setTestNow();
    }

    public function test_perubahan_ruang_dan_pengawas_langsung_terlihat_di_presensi_mobile(): void
    {
        Carbon::setTestNow('2026-12-07 08:15:00');
        Cache::flush();
        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-12-07',
            'tanggal_selesai' => '2026-12-11',
        ]);
        $pengawas = $this->jadwal('Senin', '08:00:00', '09:30:00', 'pengawas_ujian', $pekan->id);
        $pengawas->update(['kelas_label' => 'DEWI SARTIKA']);

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page->where('jadwals.0.kelas_label', 'DEWI SARTIKA'));
        $this->get(route('presensi.jadwal'))
            ->assertInertia(fn ($page) => $page->where('jadwalPerHari.Senin.0.kelas_label', 'DEWI SARTIKA'));

        $admin = User::factory()->create();
        $admin->assignRole('superadmin');
        $this->actingAs($admin, 'web_admin')
            ->put(route('jadwal.update', $pengawas), [
                'pegawai_id' => $this->guru->id,
                'unit_sekolah_id' => $this->unit->id,
                'kelas_label' => 'LASWININGRAT',
                'hari' => 'Senin',
                'jam_mulai' => '08:00',
                'jam_selesai' => '09:30',
                'jenis_jadwal' => 'pengawas_ujian',
                'pekan_ujian_id' => $pekan->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
            ])
            ->assertSessionHasNoErrors();

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page->where('jadwals.0.kelas_label', 'LASWININGRAT'));
        $this->get(route('presensi.jadwal'))
            ->assertInertia(fn ($page) => $page->where('jadwalPerHari.Senin.0.kelas_label', 'LASWININGRAT'));

        $guruPengganti = $this->makePegawai('Guru Pengganti');
        $this->actingAs($admin, 'web_admin')
            ->put(route('jadwal.update', $pengawas), [
                'pegawai_id' => $guruPengganti->id,
                'unit_sekolah_id' => $this->unit->id,
                'kelas_label' => 'LASWININGRAT',
                'hari' => 'Senin',
                'jam_mulai' => '08:00',
                'jam_selesai' => '09:30',
                'jenis_jadwal' => 'pengawas_ujian',
                'pekan_ujian_id' => $pekan->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
            ])
            ->assertSessionHasNoErrors();

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page->where('jadwals', fn ($rows) => collect($rows)->isEmpty()));
        $this->actingAs($guruPengganti->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page->where('jadwals.0.kelas_label', 'LASWININGRAT'));
        Carbon::setTestNow();
    }

    public function test_finalize_alpa_hanya_menandai_pengawas_di_pekan_ujian(): void
    {
        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);

        $mengajar = $this->jadwal('Kamis', '07:00:00', '07:45:00', 'mengajar');
        $pengawas = $this->jadwal('Kamis', '07:00:00', '08:30:00', 'pengawas_ujian', $pekan->id);

        $this->artisan('presensi:finalize-alpa', ['--date' => '2026-11-05'])->assertSuccessful();

        $this->assertFalse(Presensi::where('jadwal_id', $mengajar->id)->exists());
        $this->assertDatabaseHas('presensi', [
            'pegawai_id' => $this->guru->id,
            'jadwal_id' => $pengawas->id,
            'status' => 'alpa',
            'tanggal' => '2026-11-05',
        ]);
    }

    public function test_guru_tanpa_jadwal_mengawas_wajib_kantor_dan_dibuatkan_alpa(): void
    {
        Carbon::setTestNow('2026-11-02 07:00:00');
        Cache::flush();
        PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);
        $this->jadwal('Senin', '07:00:00', '07:45:00', 'mengajar');
        $this->jadwal('Senin', '09:00:00', '10:00:00', 'piket');

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page
                ->component('Mobile/Absen')
                ->where('jadwals', fn ($rows) => collect($rows)->isEmpty())
                ->where('uasKantor', true)
                ->where('officeAttendance', true));

        $this->artisan('presensi:finalize-alpa', ['--date' => '2026-11-02'])->assertSuccessful();
        $this->assertDatabaseHas('presensi', ['pegawai_id' => $this->guru->id, 'tanggal' => '2026-11-02', 'tipe_presensi' => 'kantor', 'status' => 'alpa']);
        Carbon::setTestNow();
    }

    public function test_guru_mode_hanya_jadwal_tetap_wajib_kantor_saat_uas(): void
    {
        Carbon::setTestNow('2026-11-02 07:00:00');
        UnitPresensiModeHistory::create([
            'unit_sekolah_id' => $this->unit->id,
            'mode' => UnitPresensiModeHistory::MODE_HANYA_JADWAL,
            'berlaku_mulai' => '2026-11-01',
        ]);
        PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page
                ->component('Mobile/Absen')
                ->where('uasKantor', true)
                ->where('officeAttendance', true));

        $this->artisan('presensi:finalize-alpa', ['--date' => '2026-11-02'])->assertSuccessful();
        $this->assertDatabaseHas('presensi', [
            'pegawai_id' => $this->guru->id,
            'tanggal' => '2026-11-02',
            'tipe_presensi' => 'kantor',
            'status' => 'alpa',
        ]);
        Carbon::setTestNow();
    }

    public function test_guru_tanpa_jadwal_mengawas_tetap_bisa_presensi_kantor(): void
    {
        Carbon::setTestNow('2026-11-02 07:00:00');
        Cache::flush();
        PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);
        $this->jadwal('Senin', '07:00:00', '07:45:00', 'mengajar');

        $this->actingAs($this->guru->user, 'web_mobile')
            ->get(route('presensi.absen'))
            ->assertInertia(fn ($page) => $page
                ->component('Mobile/Absen')
                ->where('officeAttendance', true));

        $image = imagecreatetruecolor(320, 240);
        imagefilledrectangle($image, 0, 0, 320, 240, imagecolorallocate($image, 20, 80, 60));
        ob_start();
        imagepng($image);
        $photo = ob_get_clean();
        imagedestroy($image);

        $this->actingAs($this->guru->user, 'web_mobile')
            ->postAttendancePhoto(route('presensi.absen.store'), [
                'tipe' => 'masuk',
                'foto' => 'data:image/png;base64,'.base64_encode($photo),
                'latitude' => -6.2,
                'longitude' => 106.8,
                'accuracy' => 15,
            ])
            ->assertOk()
            ->assertJson(['success' => true]);

        $this->assertDatabaseHas('presensi', [
            'pegawai_id' => $this->guru->id,
            'tanggal' => '2026-11-02',
            'tipe_presensi' => 'kantor',
            'status' => 'hadir',
        ]);
        Carbon::setTestNow();
    }

    public function test_guru_tetap_tanpa_jadwal_mengawas_bisa_presensi_harian(): void
    {
        Carbon::setTestNow('2026-11-02 07:00:00');
        PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);
        $this->jadwal('Senin', '07:00:00', '07:45:00', 'mengajar');

        $image = imagecreatetruecolor(320, 240);
        imagefilledrectangle($image, 0, 0, 320, 240, imagecolorallocate($image, 20, 80, 60));
        ob_start();
        imagepng($image);
        $photo = ob_get_clean();
        imagedestroy($image);

        $this->actingAs($this->guru->user, 'web_mobile')
            ->postAttendancePhoto(route('presensi.absen.tetap'), [
                'tipe' => 'masuk',
                'foto' => 'data:image/png;base64,'.base64_encode($photo),
                'latitude' => -6.2,
                'longitude' => 106.8,
                'accuracy' => 15,
            ])
            ->assertOk()
            ->assertJson(['success' => true]);

        $this->assertDatabaseHas('presensi', [
            'pegawai_id' => $this->guru->id,
            'tanggal' => '2026-11-02',
            'tipe_presensi' => 'kantor',
            'status' => 'hadir',
        ]);
        Carbon::setTestNow();
    }

    public function test_perintah_reconcile_lama_tidak_menghapus_alpa_uas(): void
    {
        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);
        $pengawas = $this->jadwal('Kamis', '07:00:00', '08:30:00', 'pengawas_ujian', $pekan->id);
        $otomatisLibur = Presensi::create([
            'pegawai_id' => $this->guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-11-04',
            'tipe_presensi' => 'kantor',
            'keterangan' => 'Tidak hadir (otomatis)',
        ]);
        $otomatisMengawas = Presensi::create([
            'pegawai_id' => $this->guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'jadwal_id' => $pengawas->id,
            'tanggal' => '2026-11-05',
            'tipe_presensi' => 'mengajar',
            'keterangan' => 'Tidak hadir (otomatis)',
        ]);
        $manual = Presensi::create([
            'pegawai_id' => $this->guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-11-03',
            'tipe_presensi' => 'kantor',
            'keterangan' => 'Ditandai admin',
        ]);
        foreach ([$otomatisLibur, $otomatisMengawas, $manual] as $row) {
            $row->status = 'alpa';
            $row->save();
        }

        $this->artisan('presensi:reconcile-uas-libur')->expectsOutputToContain('Alpa otomatis tidak dihapus')->assertSuccessful();
        $this->assertDatabaseHas('presensi', ['id' => $otomatisLibur->id]);

        $this->artisan('presensi:reconcile-uas-libur', ['--apply' => true])->assertSuccessful();
        $this->assertDatabaseHas('presensi', ['id' => $otomatisLibur->id]);
        $this->assertDatabaseHas('presensi', ['id' => $otomatisMengawas->id]);
        $this->assertDatabaseHas('presensi', ['id' => $manual->id]);
    }

    public function test_honor_pengawasan_dihitung_dari_sesi_hadir(): void
    {
        $admin = User::factory()->create(['role' => 'superadmin']);
        $admin->assignRole('superadmin');

        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);

        $pengawas = $this->jadwal('Senin', '07:00:00', '08:30:00', 'pengawas_ujian', $pekan->id);

        $komponen = KomponenGaji::create([
            'kode' => 'honor_pengawas_ujian',
            'nama' => 'Honor Pengawas UAS',
            'jenis' => 'dinamis_pengawasan',
            'tipe' => 'pendapatan',
            'nilai_default' => 50000,
            'unit_sekolah_id' => $this->unit->id,
            'is_active' => true,
            'is_taxable' => false,
            'urutan' => 10,
            'tampil_di_matrix' => true,
        ]);

        $presensi = Presensi::create([
            'pegawai_id' => $this->guru->id,
            'jadwal_id' => $pengawas->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-11-02',
            'jam_masuk' => '07:00:00',
            'tipe_presensi' => 'mengajar',
        ]);
        $presensi->status = 'hadir';
        $presensi->save();

        $this->actingAs($admin, 'web_admin')
            ->post(route('penggajian.run.init'), ['month' => '11', 'year' => '2026'])
            ->assertRedirect(route('penggajian.run.worksheet', ['month' => '11', 'year' => '2026']));

        $penggajian = Penggajian::where('pegawai_id', $this->guru->id)
            ->where('periode_bulan', '11-2026')
            ->firstOrFail();
        $detail = $penggajian->details()->where('komponen_gaji_id', $komponen->id)->firstOrFail();

        $this->assertSame(50000.0, (float) $detail->nominal);
    }

    public function test_laporan_presensi_melabeli_pengawas_ujian(): void
    {
        $pekan = PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Ganjil',
            'tanggal_mulai' => '2026-11-02',
            'tanggal_selesai' => '2026-11-06',
        ]);

        $pengawas = $this->jadwal('Senin', '12:00:00', '13:30:00', 'pengawas_ujian', $pekan->id);

        $presensi = Presensi::create([
            'pegawai_id' => $this->guru->id,
            'jadwal_id' => $pengawas->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-11-02',
            'jam_masuk' => '12:38:19',
            'tipe_presensi' => 'mengajar',
        ]);
        $presensi->status = 'hadir';
        $presensi->save();

        $export = new LaporanPresensiExport(
            '2026-11-02', '2026-11-02',
            null, null, null, null, null, 'pengawas_ujian'
        );

        $heads = $export->headings();
        $this->assertContains('Kelas / Ruang', $heads);

        $row = $export->map($export->collection()->firstOrFail());
        $this->assertSame('Pengawasan', $row[4]);
        $this->assertSame('Pengawas UAS', $row[5]);
        $this->assertSame('Ruang 1', $row[7]);
    }

    public function test_pekan_ujian_menolak_rentang_yang_overlap(): void
    {
        $admin = User::factory()->create(['role' => 'superadmin']);
        $admin->assignRole('superadmin');

        PekanUjian::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'UAS Pertama',
            'tanggal_mulai' => '2027-01-04',
            'tanggal_selesai' => '2027-01-08',
        ]);

        $this->actingAs($admin)
            ->post(route('pekan-ujian.store'), [
                'unit_sekolah_id' => $this->unit->id,
                'nama' => 'UAS Bentrok',
                'tanggal_mulai' => '2027-01-07',
                'tanggal_selesai' => '2027-01-12',
            ])
            ->assertSessionHasErrors('tanggal_mulai');

        $this->actingAs($admin)
            ->post(route('pekan-ujian.store'), [
                'unit_sekolah_id' => $this->unit->id,
                'nama' => 'UAS Berikutnya',
                'tanggal_mulai' => '2027-01-11',
                'tanggal_selesai' => '2027-01-15',
            ])
            ->assertSessionHasNoErrors();

        $this->assertDatabaseHas('pekan_ujian', ['nama' => 'UAS Berikutnya']);
    }

    private function jadwal(string $hari, string $mulai, string $selesai, string $jenis, ?int $pekanUjianId = null): Jadwal
    {
        return Jadwal::create([
            'pegawai_id' => $this->guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'kelas_label' => $jenis === 'pengawas_ujian' ? 'Ruang 1' : '7A',
            'hari' => $hari,
            'jam_mulai' => $mulai,
            'jam_selesai' => $selesai,
            'jenis_jadwal' => $jenis,
            'pekan_ujian_id' => $pekanUjianId,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);
    }

    private function makePegawai(string $nama): Pegawai
    {
        $user = User::factory()->create();
        $pegawai = Pegawai::create([
            'user_id' => $user->id,
            'nik' => '1234567890'.str_pad((string) $user->id, 6, '0', STR_PAD_LEFT),
            'nama_lengkap' => $nama,
            'tempat_lahir' => 'Jakarta',
            'tanggal_lahir' => '1990-01-01',
            'jenis_kelamin' => 'L',
            'agama' => 'Islam',
            'status_pernikahan' => 'kawin',
            'jumlah_tanggungan' => 0,
            'alamat' => 'Jl. Test No. 1',
            'no_hp' => '081234567890',
            'status_kepegawaian' => 'guru_tetap_yayasan',
            'tmt_mengajar' => '2020-01-01',
            'status_aktif' => 'aktif',
            'pendidikan_terakhir' => 'S1',
            'wajib_kantor' => true,
        ]);

        $jabatan = Jabatan::create(['nama' => 'Guru '.$nama, 'is_guru' => true]);
        $pegawai->units()->attach($this->unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        return $pegawai;
    }
}
