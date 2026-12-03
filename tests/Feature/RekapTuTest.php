<?php

namespace Tests\Feature;

use App\Models\Jabatan;
use App\Models\Jadwal;
use App\Models\Pegawai;
use App\Models\Presensi;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\RekapTuService;
use Carbon\Carbon;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RekapTuTest extends TestCase
{
    use RefreshDatabase;

    public function test_preview_without_employees_returns_empty_recap(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $unit = $this->unit('Unit Satu');
        $admin = User::factory()->create();
        $admin->assignRole('superadmin');

        $this->actingAs($admin, 'web_admin')
            ->getJson(route('laporan.rekap-tu.preview', [
                'unit_sekolah_id' => $unit->id,
                'start_date' => '2026-11-01',
                'end_date' => '2026-11-30',
            ]))
            ->assertOk()
            ->assertJsonPath('total', 0)
            ->assertJsonPath('employees', []);
    }

    public function test_admin_unit_cannot_read_other_unit_recap(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $own = $this->unit('Unit Sendiri');
        $other = $this->unit('Unit Lain');
        $admin = User::factory()->create(['unit_sekolah_id' => $own->id]);
        $admin->assignRole('admin_unit');

        $this->actingAs($admin, 'web_admin')
            ->getJson(route('laporan.rekap-tu.preview', [
                'unit_sekolah_id' => $other->id,
                'start_date' => '2026-11-01',
                'end_date' => '2026-11-30',
            ]))
            ->assertForbidden();
    }

    public function test_recap_separates_teaching_picket_and_missing_checkout(): void
    {
        $this->travelTo(Carbon::parse('2026-12-01 10:00:00'));
        $unit = $this->unit('Unit Guru');
        $jabatan = Jabatan::create(['nama' => 'Guru Rekap', 'is_guru' => true]);
        $person = Pegawai::create([
            'user_id' => User::factory()->create()->id,
            'nik' => '1234567890123456', 'nama_lengkap' => 'Guru Rekap',
            'tempat_lahir' => 'Garut', 'tanggal_lahir' => '1990-01-01',
            'jenis_kelamin' => 'L', 'agama' => 'Islam',
            'status_pernikahan' => 'Belum Menikah', 'alamat' => 'Jl. Contoh',
            'no_hp' => '081234567890', 'status_kepegawaian' => 'guru_tetap_yayasan',
            'status_aktif' => 'aktif', 'pendidikan_terakhir' => 'S1',
        ]);
        $person->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);
        $teaching = Jadwal::create([
            'pegawai_id' => $person->id, 'unit_sekolah_id' => $unit->id,
            'hari' => 'Senin', 'jam_mulai' => '08:00', 'jam_selesai' => '08:45',
            'jenis_jadwal' => 'mengajar', 'kelas_label' => '7A',
            'tahun_ajaran' => '2026/2027', 'semester' => 1,
        ]);
        Jadwal::create([
            'pegawai_id' => $person->id, 'unit_sekolah_id' => $unit->id,
            'hari' => 'Senin', 'jam_mulai' => '07:00', 'jam_selesai' => '07:45',
            'jenis_jadwal' => 'piket', 'tahun_ajaran' => '2026/2027', 'semester' => 1,
        ]);
        Presensi::create([
            'pegawai_id' => $person->id, 'unit_sekolah_id' => $unit->id,
            'tanggal' => '2026-11-30', 'tipe_presensi' => 'kantor',
            'jam_masuk' => '07:00:00',
        ])->forceFill(['status' => 'hadir'])->save();
        Presensi::create([
            'pegawai_id' => $person->id, 'unit_sekolah_id' => $unit->id,
            'jadwal_id' => $teaching->id, 'tanggal' => '2026-11-30',
            'tipe_presensi' => 'mengajar', 'jam_masuk' => '08:00:00',
        ])->forceFill(['status' => 'hadir'])->save();

        $result = app(RekapTuService::class)->build($unit->id, '2026-11-30', '2026-11-30', $person->id);
        $this->assertSame(1, $result['total']);
        $summary = $result['employees'][0]['summary'];
        $this->assertSame(1.0, $summary['jp_tercatat']);
        $this->assertSame(1, $summary['piket_hadir']);
        $this->assertSame(1, $summary['belum_pulang']);

        Presensi::where('jadwal_id', $teaching->id)->update(['jam_masuk' => '08:02:33']);
        $missing = $teaching->replicate();
        $missing->jam_mulai = '09:00';
        $missing->jam_selesai = '09:45';
        $missing->save();
        Presensi::create([
            'pegawai_id' => $person->id, 'unit_sekolah_id' => $unit->id,
            'jadwal_id' => $missing->id, 'tanggal' => '2026-11-30',
            'tipe_presensi' => 'mengajar',
        ])->forceFill(['status' => 'alpa'])->save();
        Presensi::whereNull('jadwal_id')->update(['status' => 'alpa', 'jam_masuk' => null]);

        $result = app(RekapTuService::class)->build($unit->id, '2026-11-30', '2026-11-30', $person->id);
        $summary = $result['employees'][0]['summary'];
        $this->assertSame(0.94, $summary['jp_tercatat']);
        $this->assertSame(1.0, $summary['jp_hadir']);
        $this->assertSame(0, $summary['belum_pulang']);
        $sessions = $result['employees'][0]['detail'][0]['mengajar'];
        $this->assertTrue($sessions[0]['perlu_periksa']);
        $this->assertEquals(0, $sessions[1]['masuk_jp']);

        // Reproduce the production case: two attended JP and four alpa rows.
        $unit->update(['durasi_jp' => 40]);
        $teaching->update(['jam_mulai' => '08:10', 'jam_selesai' => '08:50']);
        $missing->update(['jam_mulai' => '08:50', 'jam_selesai' => '09:30']);
        Presensi::where('jadwal_id', $teaching->id)->update(['jam_masuk' => '08:12:33']);
        Presensi::where('jadwal_id', $missing->id)->update(['status' => 'hadir', 'jam_masuk' => '08:50:00']);
        foreach (['10:30', '11:10', '13:40', '14:20'] as $start) {
            $slot = $teaching->replicate();
            $slot->jam_mulai = $start;
            $slot->jam_selesai = Carbon::parse($start)->addMinutes(40)->format('H:i');
            $slot->save();
            Presensi::create([
                'pegawai_id' => $person->id, 'unit_sekolah_id' => $unit->id,
                'jadwal_id' => $slot->id, 'tanggal' => '2026-11-30',
                'tipe_presensi' => 'mengajar',
            ])->forceFill(['status' => 'alpa'])->save();
        }
        $result = app(RekapTuService::class)->build($unit->id, '2026-11-30', '2026-11-30', $person->id);
        $summary = $result['employees'][0]['summary'];
        $this->assertSame(1.94, $summary['jp_tercatat']);
        $this->assertSame(2.0, $summary['jp_hadir']);
        $this->assertSame(6.0, $summary['jp_terjadwal']);
    }

    private function unit(string $name): UnitSekolah
    {
        return UnitSekolah::create([
            'nama' => $name, 'singkatan' => substr($name, 0, 5),
            'latitude' => -6.2, 'longitude' => 106.8, 'radius_meter' => 100,
        ]);
    }
}
