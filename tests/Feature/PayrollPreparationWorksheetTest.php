<?php

namespace Tests\Feature;

use App\Models\Jabatan;
use App\Models\PayrollPreparation;
use App\Models\Pegawai;
use App\Models\UnitSekolah;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class PayrollPreparationWorksheetTest extends TestCase
{
    use RefreshDatabase;

    public function test_worksheet_only_shows_latest_employee_version_for_selected_unit_and_month(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $user = User::factory()->create();
        $user->assignRole('superadmin');
        $unit = UnitSekolah::create(['nama' => 'SMK Uji', 'singkatan' => 'SMK']);
        $other = UnitSekolah::create(['nama' => 'Unit lain', 'singkatan' => 'LAIN']);
        $employee = Pegawai::create(['nik' => '1234567890123456', 'nama_lengkap' => 'Guru Uji', 'jenis_kelamin' => 'L', 'status_aktif' => 'aktif']);
        $job = Jabatan::create(['nama' => 'Guru']);
        $employee->units()->attach($unit->id, ['jabatan_id' => $job->id]);
        $data = ['unit_sekolah_id' => $unit->id, 'pegawai_id' => $employee->id, 'period' => '2026-11-01', 'scheme' => 'guru', 'created_by' => $user->id, 'snapshot' => []];
        PayrollPreparation::create($data);
        $latest = PayrollPreparation::create($data);
        PayrollPreparation::create(array_merge($data, ['unit_sekolah_id' => $other->id]));
        PayrollPreparation::create(array_merge($data, ['period' => '2026-10-01']));

        $this->actingAs($user, 'web_admin')->get(route('payroll-preparation.index', ['unit' => $unit->id, 'period' => '2026-11']))
            ->assertOk()->assertInertia(fn (Assert $page) => $page->component('Payroll/Preparation')
            ->has('worksheet', 1)->where('worksheet.0.id', $latest->id)->where('worksheet.0.job', 'Guru'));
    }

    public function test_unit_admin_cannot_export_another_units_worksheet(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $unit = UnitSekolah::create(['nama' => 'Unit A', 'singkatan' => 'A']);
        $other = UnitSekolah::create(['nama' => 'Unit B', 'singkatan' => 'B']);
        $user = User::factory()->create(['unit_sekolah_id' => $unit->id]);
        $user->givePermissionTo('manage_payroll');

        $this->actingAs($user, 'web_admin')->get(route('payroll-preparation.worksheet-export', ['unit' => $other->id, 'period' => '2026-11']))->assertForbidden();
    }

    public function test_validation_explains_missing_deduction_reason_in_plain_language(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $user = User::factory()->create();
        $user->assignRole('superadmin');

        $this->actingAs($user, 'web_admin')->post(route('payroll-preparation.store'), ['other_deduction' => '1000', 'attendance_percent' => '101'])
            ->assertSessionHasErrors([
                'deduction_reason' => 'Tuliskan alasan karena ada potongan lain yang mengurangi gaji.',
                'attendance_percent' => 'persentase kehadiran harus antara 0 dan 100.',
            ]);
    }
}
