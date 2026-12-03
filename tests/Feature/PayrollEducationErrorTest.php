<?php

namespace Tests\Feature;

use App\Models\EducationLevel;
use App\Models\Jabatan;
use App\Models\KomponenGaji;
use App\Models\Pegawai;
use App\Models\UnitSekolah;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class PayrollEducationErrorTest extends TestCase
{
    use RefreshDatabase;

    public function test_error_lists_only_affected_employees_in_selected_unit(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $admin = User::factory()->create();
        $admin->assignRole('superadmin');
        $unit = UnitSekolah::create(['nama' => 'Unit A', 'singkatan' => 'A', 'latitude' => -6.2, 'longitude' => 106.8, 'radius_meter' => 100]);
        $other = UnitSekolah::create(['nama' => 'Unit B', 'singkatan' => 'B', 'latitude' => -6.2, 'longitude' => 106.8, 'radius_meter' => 100]);
        $jabatan = Jabatan::create(['nama' => 'Guru']);
        $affected = $this->employee($unit, $jabatan, 'Pegawai Pendidikan Kosong', '');
        $this->employee($other, $jabatan, 'Pegawai Unit Lain', '');
        KomponenGaji::create(['nama' => 'Tunjangan Pendidikan', 'kode' => 'tunjangan_pendidikan', 'jenis' => 'dinamis_pendidikan', 'tipe' => 'pendapatan', 'nilai_default' => 0, 'is_active' => true]);

        $this->actingAs($admin, 'web_admin')->from(route('penggajian.run'))
            ->post(route('penggajian.run.init'), ['month' => '11', 'year' => '2026', 'unit_sekolah_id' => $unit->id])
            ->assertRedirect(route('penggajian.run'))
            ->assertSessionHasErrors('education_setup')
            ->assertSessionHas('payroll_education_issues', fn ($issues) => count($issues) === 1
                && $issues[0]['id'] === $affected->id
                && $issues[0]['nama'] === 'Pegawai Pendidikan Kosong'
                && $issues[0]['reason'] === 'Pendidikan terakhir belum diisi.');

        $this->get(route('penggajian.run'))->assertInertia(fn (Assert $page) => $page
            ->component('Payroll/Run/Index')->has('educationIssues', 1)
            ->where('educationIssues.0.id', $affected->id));
        $this->assertDatabaseCount('penggajian', 0);
    }

    public function test_missing_points_identifies_employee_and_the_reference_to_fix(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $admin = User::factory()->create();
        $admin->assignRole('superadmin');
        $unit = UnitSekolah::create(['nama' => 'Unit A', 'singkatan' => 'A', 'latitude' => -6.2, 'longitude' => 106.8, 'radius_meter' => 100]);
        $jabatan = Jabatan::create(['nama' => 'Guru']);
        $affected = $this->employee($unit, $jabatan, 'Pegawai S1', 'S1');
        EducationLevel::updateOrCreate(['kode' => 'S1'], ['nama' => 'Sarjana', 'poin' => null, 'urutan' => 1]);
        KomponenGaji::create(['nama' => 'Tunjangan Pendidikan', 'kode' => 'tunjangan_pendidikan', 'jenis' => 'dinamis_pendidikan', 'tipe' => 'pendapatan', 'nilai_default' => 0, 'is_active' => true]);

        $this->actingAs($admin, 'web_admin')->post(route('penggajian.run.init'), ['month' => '11', 'year' => '2026', 'unit_sekolah_id' => $unit->id])
            ->assertSessionHasErrors('education_setup')
            ->assertSessionHas('payroll_education_issues', fn ($issues) => $issues[0]['id'] === $affected->id
                && str_contains($issues[0]['reason'], 'Poin pendidikan S1 belum diatur'));
        $this->assertDatabaseCount('penggajian', 0);
    }

    private function employee(UnitSekolah $unit, Jabatan $jabatan, string $name, string $education): Pegawai
    {
        $employee = Pegawai::create(['nik' => '3273'.str_pad((string) random_int(0, 999999999999), 12, '0', STR_PAD_LEFT),
            'nama_lengkap' => $name, 'jenis_kelamin' => 'L', 'status_kepegawaian' => 'guru_tetap_yayasan',
            'status_aktif' => 'aktif', 'pendidikan_terakhir' => $education]);
        $employee->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        return $employee;
    }
}
