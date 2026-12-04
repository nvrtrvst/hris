<?php

namespace Tests\Feature;

use App\Models\Jabatan;
use App\Models\Pegawai;
use App\Models\Presensi;
use App\Models\PresensiPayrollReview;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\PresensiPayrollReviewDataService;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PresensiPayrollReviewTest extends TestCase
{
    use RefreshDatabase;

    public function test_approval_uses_attendance_report_instead_of_manual_percentages(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();
        $presence = Presensi::create([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $unit->id,
            'tipe_presensi' => 'kantor',
            'tanggal' => '2026-11-02',
            'jam_masuk' => '08:00:00',
        ]);
        $presence->status = 'hadir';
        $presence->save();
        $calculated = app(PresensiPayrollReviewDataService::class)->forEmployee($pegawai, $unit, '2026-11');
        $this->assertNotNull($calculated['monthly'], json_encode($calculated));
        $dataUrl = route('penggajian.presensi-review').'/'.$pegawai->id.'/data?unit_sekolah_id='.$unit->id.'&periode_bulan=2026-11';
        $this->actingAs($admin, 'web_admin')->getJson($dataUrl)
            ->assertOk()->assertJsonPath('source', $calculated['source'])->assertJsonPath('monthly', (int) $calculated['monthly']);

        $this->actingAs($admin, 'web_admin')->from(route('penggajian.presensi-review', ['unit' => $unit->id, 'bulan' => '2026-11']))->post(route('penggajian.presensi-review.store'), [
            'unit_sekolah_id' => $unit->id,
            'periode_bulan' => '2026-11',
            'pegawai_id' => $pegawai->id,
            'setujui' => true,
        ])->assertRedirect()->assertSessionHasNoErrors();

        $review = PresensiPayrollReview::first();
        $this->assertSame('disetujui', $review->status);
        $this->assertSame($admin->id, $review->disetujui_oleh);
        $this->assertEquals($calculated['monthly'], $review->persentase_bulanan);
        $this->assertEquals($calculated['daily'], $review->persentase_harian);
        $this->assertEquals($calculated['weekly'], $review->persentase_mingguan);
        $this->assertSame($calculated['source'], $review->catatan_sumber);
    }

    public function test_rejects_manual_percentages(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();

        $this->actingAs($admin, 'web_admin')->postJson(route('penggajian.presensi-review.store'), [
            'unit_sekolah_id' => $unit->id,
            'periode_bulan' => '2026-11',
            'pegawai_id' => $pegawai->id,
            'harian' => ['2026-11-02' => 99],
            'mingguan' => ['1' => 99],
            'setujui' => true,
        ])->assertUnprocessable()->assertJsonValidationErrors(['harian', 'mingguan']);

        $this->assertDatabaseCount('presensi_payroll_reviews', 0);
    }

    public function test_bulk_preview_returns_report_rows_for_all_employees_in_a_unit(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();
        $presence = Presensi::create([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $unit->id,
            'tipe_presensi' => 'kantor',
            'tanggal' => '2026-11-02',
            'jam_masuk' => '08:00:00',
        ]);
        $presence->status = 'hadir';
        $presence->save();

        $this->actingAs($admin, 'web_admin')->getJson(route('penggajian.presensi-review.bulk-data', [
            'unit_sekolah_id' => $unit->id,
            'periode_bulan' => '2026-11',
        ]))->assertOk()
            ->assertJsonPath('employees.0.id', $pegawai->id)
            ->assertJsonPath('employees.0.group', 'TU')
            ->assertJsonFragment(['date' => '2026-11-02', 'status' => 'Hadir']);
    }

    public function test_bulk_approval_calculates_and_saves_selected_employees(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();
        $presence = Presensi::create([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $unit->id,
            'tipe_presensi' => 'kantor',
            'tanggal' => '2026-11-02',
            'jam_masuk' => '08:00:00',
        ]);
        $presence->status = 'hadir';
        $presence->save();

        $expected = app(PresensiPayrollReviewDataService::class)->forEmployee($pegawai, $unit, '2026-11');
        $this->actingAs($admin, 'web_admin')->post(route('penggajian.presensi-review.approve-batch'), [
            'unit_sekolah_id' => $unit->id,
            'periode_bulan' => '2026-11',
            'pegawai_ids' => [$pegawai->id],
        ])->assertRedirect()->assertSessionHasNoErrors();

        $review = PresensiPayrollReview::query()->where('pegawai_id', $pegawai->id)->firstOrFail();
        $this->assertSame('disetujui', $review->status);
        $this->assertEquals($expected['monthly'], $review->persentase_bulanan);
        $this->assertEquals($expected['daily'], $review->persentase_harian);
    }

    public function test_bulk_approval_requires_reason_when_existing_approval_changes(): void
    {
        $this->seed(RolePermissionSeeder::class);
        [$admin, $unit, $pegawai] = $this->scenario();
        PresensiPayrollReview::create([
            'unit_sekolah_id' => $unit->id,
            'pegawai_id' => $pegawai->id,
            'periode_bulan' => '2026-11',
            'persentase_harian' => [],
            'persentase_mingguan' => [],
            'persentase_bulanan' => 100,
            'status' => 'disetujui',
            'disetujui_oleh' => $admin->id,
            'disetujui_pada' => now(),
        ]);

        $this->actingAs($admin, 'web_admin')->from(route('penggajian.presensi-review', ['unit' => $unit->id, 'bulan' => '2026-11']))
            ->post(route('penggajian.presensi-review.approve-batch'), [
                'unit_sekolah_id' => $unit->id,
                'periode_bulan' => '2026-11',
                'pegawai_ids' => [$pegawai->id],
            ])->assertSessionHasErrors('alasan_perubahan');

        $this->assertDatabaseHas('presensi_payroll_reviews', ['pegawai_id' => $pegawai->id, 'persentase_bulanan' => 100]);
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
        $jabatan = Jabatan::create(['nama' => 'Guru', 'is_guru' => false]);
        $pegawai = Pegawai::create(['nik' => '3273000000000001', 'nama_lengkap' => 'Guru Uji', 'jenis_kelamin' => 'L', 'status_kepegawaian' => 'guru_tetap_yayasan', 'status_aktif' => 'aktif']);
        $pegawai->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        return [$admin, $unit, $pegawai];
    }
}
