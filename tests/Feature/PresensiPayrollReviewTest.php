<?php

namespace Tests\Feature;

use App\Models\Jabatan;
use App\Models\Pegawai;
use App\Models\PresensiPayrollReview;
use App\Models\UnitSekolah;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PresensiPayrollReviewTest extends TestCase
{
    use RefreshDatabase;

    public function test_saves_weekly_values_and_approves_monthly_average(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();
        $this->actingAs($admin, 'web_admin')->post(route('penggajian.presensi-review.store'), [
            'unit_sekolah_id' => $unit->id,
            'periode_bulan' => '2026-11',
            'pegawai_id' => $pegawai->id,
            'harian' => ['2026-11-02' => 100, '2026-11-03' => 100, '2026-11-04' => 0],
            'mingguan' => ['1' => 88, '2' => 100, '3' => 100, '4' => 100],
            'catatan_sumber' => 'Lembar presensi November',
            'setujui' => true,
        ])->assertRedirect();

        $this->assertDatabaseHas('presensi_payroll_reviews', [
            'unit_sekolah_id' => $unit->id,
            'pegawai_id' => $pegawai->id,
            'periode_bulan' => '2026-11',
            'persentase_bulanan' => 97,
            'status' => 'disetujui',
            'disetujui_oleh' => $admin->id,
        ]);
        $this->assertSame(4, count(PresensiPayrollReview::first()->persentase_mingguan));
    }

    public function test_approved_record_cannot_be_changed_without_reason(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();
        PresensiPayrollReview::create([
            'unit_sekolah_id' => $unit->id,
            'pegawai_id' => $pegawai->id,
            'periode_bulan' => '2026-11',
            'persentase_harian' => [],
            'persentase_mingguan' => [100],
            'persentase_bulanan' => 100,
            'status' => 'disetujui',
            'disetujui_oleh' => $admin->id,
            'disetujui_pada' => now(),
        ]);

        $this->actingAs($admin, 'web_admin')->from(route('penggajian.presensi-review', ['unit' => $unit->id, 'bulan' => '2026-11']))
            ->post(route('penggajian.presensi-review.store'), [
                'unit_sekolah_id' => $unit->id,
                'periode_bulan' => '2026-11',
                'pegawai_id' => $pegawai->id,
                'harian' => [],
                'mingguan' => ['1' => 90],
                'setujui' => true,
            ])->assertSessionHasErrors('alasan_perubahan');

        $this->assertDatabaseHas('presensi_payroll_reviews', ['pegawai_id' => $pegawai->id, 'persentase_bulanan' => 100]);
    }

    public function test_payroll_draft_is_blocked_until_employee_attendance_is_approved(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit] = $this->scenario();

        $this->withoutAutomaticPayrollAttendanceApproval()->actingAs($admin, 'web_admin')->from(route('penggajian.presensi-review', ['unit' => $unit->id, 'bulan' => '2026-11']))
            ->post(route('penggajian.run.init'), ['month' => '11', 'year' => '2026', 'unit_sekolah_id' => $unit->id])
            ->assertSessionHasErrors('attendance_review');

        $this->assertDatabaseCount('penggajian', 0);
    }

    public function test_payroll_includes_approved_employees_and_skips_pending_ones(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $approved] = $this->scenario();
        $jabatan = Jabatan::first();
        $pending = Pegawai::create(['nik' => '3273000000000002', 'nama_lengkap' => 'Guru Belum Setuju', 'jenis_kelamin' => 'P', 'status_kepegawaian' => 'guru_tetap_yayasan', 'status_aktif' => 'aktif']);
        $pending->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);
        PresensiPayrollReview::create([
            'unit_sekolah_id' => $unit->id,
            'pegawai_id' => $approved->id,
            'periode_bulan' => '2026-11',
            'persentase_harian' => [],
            'persentase_mingguan' => [1 => 100],
            'persentase_bulanan' => 100,
            'status' => 'disetujui',
            'disetujui_oleh' => $admin->id,
            'disetujui_pada' => now(),
        ]);

        $response = $this->withoutAutomaticPayrollAttendanceApproval()->actingAs($admin, 'web_admin')
            ->post(route('penggajian.run.init'), ['month' => '11', 'year' => '2026', 'unit_sekolah_id' => $unit->id]);

        $response->assertRedirect(route('penggajian.run.worksheet', ['month' => '11', 'year' => '2026', 'unit' => $unit->id]))
            ->assertSessionHas('payroll_attendance_skipped', fn ($rows) => count($rows) === 1 && $rows[0]['id'] === $pending->id);
        $this->assertDatabaseHas('penggajian', ['pegawai_id' => $approved->id, 'periode_bulan' => '11-2026']);
        $this->assertDatabaseMissing('penggajian', ['pegawai_id' => $pending->id, 'periode_bulan' => '11-2026']);
    }

    private function scenario(): array
    {
        $admin = User::factory()->create();
        $admin->assignRole('superadmin');
        $unit = UnitSekolah::create(['nama' => 'SMK Uji', 'singkatan' => 'SMK', 'latitude' => -6.2, 'longitude' => 106.8, 'radius_meter' => 100]);
        $jabatan = Jabatan::create(['nama' => 'Guru']);
        $pegawai = Pegawai::create(['nik' => '3273000000000001', 'nama_lengkap' => 'Guru Uji', 'jenis_kelamin' => 'L', 'status_kepegawaian' => 'guru_tetap_yayasan', 'status_aktif' => 'aktif']);
        $pegawai->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        return [$admin, $unit, $pegawai];
    }
}
