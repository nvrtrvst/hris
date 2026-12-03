<?php

namespace Tests\Feature;

use App\Models\UnitSekolah;
use App\Models\User;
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

    private function unit(string $name): UnitSekolah
    {
        return UnitSekolah::create([
            'nama' => $name, 'singkatan' => substr($name, 0, 5),
            'latitude' => -6.2, 'longitude' => 106.8, 'radius_meter' => 100,
        ]);
    }
}
