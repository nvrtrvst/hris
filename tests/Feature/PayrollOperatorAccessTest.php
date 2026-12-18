<?php

namespace Tests\Feature;

use App\Exports\PegawaiKomponenExport;
use App\Models\AuditLog;
use App\Models\Jabatan;
use App\Models\KomponenGaji;
use App\Models\Pegawai;
use App\Models\Penggajian;
use App\Models\UnitSekolah;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Payroll dialihkan ke jabatan dengan flag `is_payroll_operator` (mis. Bendahara).
 * - admin_unit TIDAK lagi punya view_payroll/manage_payroll → tak bisa payroll.
 * - superadmin hanya memantau (view), TIDAK boleh finalize.
 * - operator scoped ke unit pivot pegawai_unit (bisa multi-unit).
 */
class PayrollOperatorAccessTest extends TestCase
{
    use RefreshDatabase;

    private UnitSekolah $unitA;

    private UnitSekolah $unitB;

    private User $operator;

    private User $adminUnit;

    private User $superadmin;

    private Pegawai $pegawaiA;

    private Pegawai $pegawaiB;

    private Penggajian $draftA;

    private Penggajian $draftB;

    private string $periode;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(RolePermissionSeeder::class);

        $this->unitA = UnitSekolah::create([
            'nama' => 'TK Operator',
            'singkatan' => 'TK',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'radius_meter' => 100,
            'durasi_jp' => 45,
            'toleransi_menit' => 0,
            'jam_masuk_kantor' => '07:00',
            'jam_pulang_kantor' => '16:00',
            'max_jam_minggu' => 30,
            'toleransi_slide_menit' => 15,
        ]);

        $this->unitB = UnitSekolah::create([
            'nama' => 'SD Lain',
            'singkatan' => 'SD',
            'latitude' => -6.3,
            'longitude' => 106.9,
            'radius_meter' => 100,
            'durasi_jp' => 45,
            'toleransi_menit' => 0,
            'jam_masuk_kantor' => '07:00',
            'jam_pulang_kantor' => '16:00',
            'max_jam_minggu' => 30,
            'toleransi_slide_menit' => 15,
        ]);

        $jabatanBendahara = Jabatan::create(['nama' => 'Bendahara', 'is_guru' => false, 'is_payroll_operator' => true]);
        $jabatanGuru = Jabatan::create(['nama' => 'Guru', 'is_guru' => true]);

        $this->superadmin = User::factory()->create(['role' => 'superadmin']);
        $this->superadmin->assignRole('superadmin');

        $this->adminUnit = User::factory()->create(['role' => 'admin_unit', 'unit_sekolah_id' => $this->unitA->id]);
        $this->adminUnit->assignRole('admin_unit');

        $this->operator = User::factory()->create(['role' => 'pegawai']);
        $this->operator->assignRole('pegawai');
        $this->pegawaiA = $this->makePegawai($this->operator, 'Bendahara Unit A');
        $this->pegawaiA->units()->attach($this->unitA->id, ['jabatan_id' => $jabatanBendahara->id, 'is_primary' => true]);

        $userB = User::factory()->create(['role' => 'pegawai']);
        $userB->assignRole('pegawai');
        $this->pegawaiB = $this->makePegawai($userB, 'Guru Unit B');
        $this->pegawaiB->units()->attach($this->unitB->id, ['jabatan_id' => $jabatanGuru->id, 'is_primary' => true]);

        $this->periode = now()->format('m-Y');

        $this->draftA = Penggajian::create([
            'pegawai_id' => $this->pegawaiA->id,
            'periode_bulan' => $this->periode,
            'tanggal_generate' => now()->format('Y-m-d'),
            'total_pendapatan' => 2000000,
            'total_potongan' => 0,
            'gaji_bersih' => 2000000,
            'total_taxable' => 2000000,
            'status' => 'draft',
        ]);

        $this->draftB = Penggajian::create([
            'pegawai_id' => $this->pegawaiB->id,
            'periode_bulan' => $this->periode,
            'tanggal_generate' => now()->format('Y-m-d'),
            'total_pendapatan' => 2000000,
            'total_potongan' => 0,
            'gaji_bersih' => 2000000,
            'total_taxable' => 2000000,
            'status' => 'draft',
        ]);
    }

    private function makePegawai(User $user, string $nama): Pegawai
    {
        return Pegawai::create([
            'user_id' => $user->id,
            'nik' => (string) fake()->unique()->numerify('##########'),
            'nama_lengkap' => $nama,
            'tempat_lahir' => 'Bandung',
            'tanggal_lahir' => '1990-01-01',
            'jenis_kelamin' => 'L',
            'agama' => 'Islam',
            'status_pernikahan' => 'kawin',
            'jumlah_tanggungan' => 1,
            'alamat' => 'Jl. Test No. 1',
            'no_hp' => '081200000000',
            'status_kepegawaian' => 'guru_tetap_yayasan',
            'tmt_mengajar' => '2020-01-01',
            'status_aktif' => 'aktif',
            'pendidikan_terakhir' => 'S1',
        ]);
    }

    public function test_operator_melihat_riwayat_hanya_unitnya(): void
    {
        $this->actingAs($this->operator, 'web_admin')
            ->get(route('penggajian.index', ['periode_bulan' => $this->periode]))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Payroll/Index')
                ->has('penggajians.data', 1)
                ->where('penggajians.data.0.pegawai.id', $this->pegawaiA->id));
    }

    public function test_ekspor_gaji_dan_lembur_memeriksa_izin_rute(): void
    {
        $filters = ['type' => 'presensi', 'start_date' => now()->startOfMonth()->toDateString(), 'end_date' => now()->toDateString()];

        foreach (['laporan.penggajian', 'laporan.lemburan'] as $route) {
            $this->actingAs($this->adminUnit, 'web_admin')->get(route($route, $filters))->assertForbidden();
            $this->actingAs($this->operator, 'web_admin')
                ->get(route($route, ['unit_sekolah_id' => $this->unitA->id] + $filters))
                ->assertDownload();
            $this->getJson(route($route, ['unit_sekolah_id' => $this->unitB->id] + $filters))
                ->assertUnprocessable();
        }
    }

    public function test_pdf_memakai_izin_yang_sama_dengan_slip_web(): void
    {
        $this->draftA->update(['status' => 'finalized']);
        $this->actingAs($this->adminUnit, 'web_admin')->get(route('penggajian.pdf', $this->draftA))->assertForbidden();
        $this->actingAs($this->operator, 'web_admin')->get(route('penggajian.pdf', $this->draftB))->assertForbidden();
        $this->get(route('penggajian.pdf', $this->draftA))->assertDownload();

        $this->actingAs($this->pegawaiB->user, 'web_admin');
        foreach (['penggajian.show', 'penggajian.pdf'] as $route) {
            $this->get(route($route, $this->draftA))->assertForbidden();
            $this->get(route($route, $this->draftB))->assertForbidden();
        }
        $this->draftB->update(['status' => 'finalized']);
        $this->get(route('penggajian.show', $this->draftB))->assertOk();
        $this->get(route('penggajian.pdf', $this->draftB))->assertDownload();
    }

    public function test_payload_payroll_tidak_mengirim_data_bank_dan_identitas_sensitif(): void
    {
        $sensitive = [
            'no_rekening' => '000999111',
            'nama_bank' => 'Bank Uji',
            'npwp' => '999111333',
            'no_bpjs_kesehatan' => '999123',
            'no_bpjs_ketenagakerjaan' => '999321',
        ];
        $this->pegawaiA->forceFill($sensitive)->save();
        [$month, $year] = explode('-', $this->periode);
        $this->actingAs($this->operator, 'web_admin')
            ->getJson(route('penggajian.run.worksheet_data', [$month, $year]))
            ->assertOk()
            ->assertJsonMissingPath('0.pegawai.no_rekening')
            ->assertJsonPath('0.pegawai.nama_lengkap', $this->pegawaiA->nama_lengkap);

        $this->draftA->update(['status' => 'finalized']);
        foreach (['web_admin' => 'penggajian.show', 'web_mobile' => 'presensi.gaji.show'] as $guard => $route) {
            $this->actingAs($this->operator, $guard)->get(route($route, $this->draftA))
                ->assertInertia(function (Assert $page) use ($sensitive) {
                    foreach (array_keys($sensitive) as $field) {
                        $page->missing("penggajian.pegawai.$field")->missing("auth.user.pegawai.$field");
                    }
                });
        }
        $this->get(route('presensi.gaji.show', $this->draftB))->assertNotFound();
    }

    public function test_hanya_operator_berwenang_bisa_menandai_slip_final_dibayar(): void
    {
        $url = route('penggajian.mark_paid', $this->draftA);
        $this->actingAs($this->operator, 'web_admin')->post($url)->assertSessionHasErrors('error');
        $this->assertSame('draft', $this->draftA->fresh()->status);
        $this->draftA->update(['status' => 'finalized']);
        $this->draftB->update(['status' => 'finalized']);

        foreach ([$this->adminUnit, $this->superadmin, $this->pegawaiB->user] as $user) {
            $this->actingAs($user, 'web_admin')->post($url)->assertForbidden();
        }

        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.mark_paid', $this->draftB))->assertForbidden();
        $this->post($url)->assertRedirect()->assertSessionHasNoErrors();
        $this->post($url)->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('paid', $this->draftA->fresh()->status);
        $this->assertSame('finalized', $this->draftB->fresh()->status);
        $this->assertSame(1, AuditLog::where('aksi', 'payroll_mark_paid')->where('auditable_id', $this->draftA->id)->count());
        $this->assertDatabaseHas('audit_logs', ['aksi' => 'payroll_mark_paid', 'user_id' => $this->operator->id]);
    }

    public function test_worksheet_save_preserves_original_calculation_and_ignores_browser_formula(): void
    {
        [$month, $year] = explode('-', $this->periode);
        $snapshot = ['group' => 'Honor kerja', 'formula' => 'JP × tarif', 'equation' => '10 × Rp 35000', 'source' => 'Jadwal saat draft dibuat', 'amount' => 350000];
        $this->draftA->details()->create(['nama_komponen' => 'Honor tersimpan', 'tipe' => 'pendapatan', 'nominal' => 350000, 'calculation' => $snapshot]);
        $this->actingAs($this->operator, 'web_admin')->postJson(route('penggajian.run.worksheet_save', ['month' => $month, 'year' => $year]), [
            'penggajian_id' => $this->draftA->id,
            'details' => [['nama_komponen' => 'Honor tersimpan', 'tipe' => 'pendapatan', 'nominal' => 400000, 'calculation' => ['amount' => 400000, 'equation' => 'Palsu']]],
        ])->assertOk();
        $detail = $this->draftA->details()->firstOrFail();
        $this->assertSame('10 × Rp 35000', $detail->calculation['equation']);
        $this->assertEquals(350000, $detail->calculation['amount']);
        $this->assertEquals(400000, $detail->calculation['manual_amount']);
        $this->assertEquals(400000, $this->draftA->fresh()->gaji_bersih);
    }

    public function test_worksheet_data_is_scoped_and_does_not_invent_old_calculations(): void
    {
        [$month, $year] = explode('-', $this->periode);
        $this->draftA->details()->create(['nama_komponen' => 'Honor lama', 'tipe' => 'pendapatan', 'nominal' => 350000]);
        $this->actingAs($this->operator, 'web_admin')->getJson(route('penggajian.run.worksheet_data', ['month' => $month, 'year' => $year]))
            ->assertOk()->assertJsonCount(1)->assertJsonPath('0.id', $this->draftA->id)
            ->assertJsonPath('0.details.0.calculation', null);
    }

    public function test_operator_bisa_generate_draft_unitnya(): void
    {
        $month = now()->addMonth()->format('m');
        $year = now()->addMonth()->format('Y');

        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.run.init'), ['month' => $month, 'year' => $year])
            ->assertRedirect(route('penggajian.run.worksheet', ['month' => $month, 'year' => $year]));

        $this->assertDatabaseHas('penggajian', [
            'pegawai_id' => $this->pegawaiA->id,
            'periode_bulan' => $month.'-'.$year,
        ]);
        $this->assertDatabaseMissing('penggajian', [
            'pegawai_id' => $this->pegawaiB->id,
            'periode_bulan' => $month.'-'.$year,
        ]);
    }

    public function test_komponen_bisa_dimatikan_dan_dihidupkan_untuk_satu_pegawai(): void
    {
        $this->adminUnit->givePermissionTo('manage_payroll');
        $component = KomponenGaji::create([
            'nama' => 'Transport Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
            'nilai_default' => 100000, 'unit_sekolah_id' => null,
            'is_taxable' => false, 'is_active' => true, 'tampil_di_matrix' => true,
        ]);
        $month = now()->addMonth()->format('m');
        $year = now()->addMonth()->format('Y');

        $this->actingAs($this->adminUnit, 'web_admin')
            ->post(route('komponen-gaji.pegawai.batch', $component->id), [
                'pegawai_data' => [['id' => $this->pegawaiA->id, 'nominal' => null, 'is_applicable' => false]],
            ])->assertSessionHasNoErrors();
        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.run.init'), ['month' => $month, 'year' => $year])->assertSessionHasNoErrors();
        $this->assertDatabaseHas('penggajian', ['pegawai_id' => $this->pegawaiA->id, 'periode_bulan' => $month.'-'.$year]);
        $this->assertDatabaseMissing('penggajian_detail', ['komponen_gaji_id' => $component->id]);

        $this->actingAs($this->adminUnit, 'web_admin')
            ->post(route('komponen-gaji.pegawai.batch', $component->id), [
                'pegawai_data' => [['id' => $this->pegawaiA->id, 'nominal' => 50000, 'is_applicable' => true]],
            ])->assertSessionHasNoErrors();
        $this->assertDatabaseHas('pegawai_komponen_gaji', [
            'pegawai_id' => $this->pegawaiA->id, 'komponen_gaji_id' => $component->id,
            'nominal' => 50000, 'is_applicable' => true,
        ]);
        $this->assertTrue((bool) $this->pegawaiA->fresh()->komponenGaji()->findOrFail($component->id)->pivot->is_applicable);
        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.run.init'), ['month' => $month, 'year' => $year])->assertSessionHasNoErrors();
        $this->assertDatabaseHas('penggajian_detail', ['komponen_gaji_id' => $component->id, 'nominal' => 50000]);
    }

    public function test_panel_komponen_menyimpan_penerima_terpilih_dan_tarif_khusus(): void
    {
        $component = KomponenGaji::create([
            'nama' => 'Transport Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
            'nilai_default' => 10000, 'is_taxable' => false, 'is_active' => true,
        ]);

        $this->actingAs($this->superadmin, 'web_admin')
            ->put(route('komponen-gaji.update', $component->id), [
                'nama' => 'Transport Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
                'nilai_default' => 10000, 'application_mode' => 'specific',
                'pegawai_data' => [
                    ['id' => $this->pegawaiA->id, 'is_applicable' => true, 'nominal' => 5000],
                    ['id' => $this->pegawaiB->id, 'is_applicable' => false, 'nominal' => null],
                ],
            ])->assertSessionHasNoErrors();

        $this->assertSame('specific', $component->fresh()->application_mode);
        $this->assertDatabaseHas('pegawai_komponen_gaji', [
            'komponen_gaji_id' => $component->id, 'pegawai_id' => $this->pegawaiA->id,
            'nominal' => 5000, 'is_applicable' => true,
        ]);
        $this->assertDatabaseMissing('pegawai_komponen_gaji', [
            'komponen_gaji_id' => $component->id, 'pegawai_id' => $this->pegawaiB->id,
        ]);
    }

    public function test_panel_komponen_menolak_mode_terpilih_tanpa_penerima(): void
    {
        $component = KomponenGaji::create([
            'nama' => 'Transport Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
            'nilai_default' => 10000, 'is_taxable' => false, 'is_active' => true,
        ]);

        $this->actingAs($this->superadmin, 'web_admin')
            ->put(route('komponen-gaji.update', $component->id), [
                'nama' => 'Transport Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
                'application_mode' => 'specific',
                'pegawai_data' => [['id' => $this->pegawaiA->id, 'is_applicable' => false]],
            ])->assertSessionHasErrors('pegawai_data');

        $this->assertSame('all', $component->fresh()->application_mode);
    }

    public function test_admin_unit_tidak_bisa_generate_payroll(): void
    {
        $this->actingAs($this->adminUnit, 'web_admin')
            ->post(route('penggajian.run.init'), [
                'month' => now()->addMonth()->format('m'),
                'year' => now()->addMonth()->format('Y'),
            ])
            ->assertForbidden();
    }

    public function test_superadmin_tidak_bisa_finalize(): void
    {
        [$month, $year] = explode('-', $this->periode);

        $this->actingAs($this->superadmin, 'web_admin')
            ->post(route('penggajian.run.worksheet_finalize', ['month' => $month, 'year' => $year]))
            ->assertForbidden();
    }

    public function test_superadmin_tidak_bisa_mengubah_detail_worksheet(): void
    {
        [$month, $year] = explode('-', $this->periode);
        $this->actingAs($this->superadmin, 'web_admin')
            ->post(route('penggajian.run.worksheet_save', ['month' => $month, 'year' => $year]), [
                'penggajian_id' => $this->draftA->id,
                'details' => [['komponen_gaji_id' => null, 'nama_komponen' => 'Bonus', 'tipe' => 'pendapatan', 'nominal' => 100000]],
            ])
            ->assertForbidden();

        $this->assertDatabaseHas('penggajian', ['id' => $this->draftA->id, 'gaji_bersih' => 2000000]);
    }

    public function test_operator_finalize_hanya_draft_unitnya(): void
    {
        [$month, $year] = explode('-', $this->periode);

        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.run.worksheet_finalize', ['month' => $month, 'year' => $year]))
            ->assertRedirect(route('penggajian.index'));

        $this->assertSame('finalized', $this->draftA->fresh()->status);
        $this->assertSame('draft', $this->draftB->fresh()->status);
    }

    public function test_operator_bisa_hapus_draft_unitnya(): void
    {
        $this->actingAs($this->operator, 'web_admin')
            ->delete(route('penggajian.destroy', $this->draftA->id))
            ->assertRedirect();

        $this->assertDatabaseMissing('penggajian', ['id' => $this->draftA->id]);
    }

    public function test_operator_tidak_bisa_hapus_draft_unit_lain(): void
    {
        $this->actingAs($this->operator, 'web_admin')
            ->delete(route('penggajian.destroy', $this->draftB->id))
            ->assertForbidden();

        $this->assertDatabaseHas('penggajian', ['id' => $this->draftB->id, 'status' => 'draft']);
    }

    public function test_operator_tidak_bisa_simpan_worksheet_pegawai_unit_lain(): void
    {
        [$month, $year] = explode('-', $this->periode);

        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.run.worksheet_save', ['month' => $month, 'year' => $year]), [
                'penggajian_id' => $this->draftB->id,
                'details' => [['komponen_gaji_id' => null, 'nama_komponen' => 'Bonus', 'tipe' => 'pendapatan', 'nominal' => 100000]],
            ])
            ->assertForbidden();

        $this->assertDatabaseHas('penggajian', ['id' => $this->draftB->id, 'gaji_bersih' => 2000000]);
    }

    public function test_override_komponen_menolak_pegawai_dari_unit_lain(): void
    {
        $this->adminUnit->givePermissionTo('manage_payroll');
        $component = KomponenGaji::create([
            'nama' => 'Tunjangan Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
            'nilai_default' => 100000, 'unit_sekolah_id' => $this->unitA->id,
            'is_taxable' => false, 'is_active' => true, 'tampil_di_matrix' => true,
        ]);

        $this->actingAs($this->adminUnit, 'web_admin')
            ->post(route('komponen-gaji.pegawai.batch', $component->id), [
                'pegawai_data' => [['id' => $this->pegawaiB->id, 'nominal' => 500000]],
            ])
            ->assertForbidden();

        $this->assertDatabaseMissing('pegawai_komponen_gaji', [
            'pegawai_id' => $this->pegawaiB->id,
            'komponen_gaji_id' => $component->id,
        ]);
    }

    public function test_pegawai_tanpa_manage_payroll_tidak_bisa_mengakses_template_nominal(): void
    {
        $component = KomponenGaji::create([
            'nama' => 'Tunjangan Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
            'nilai_default' => 100000, 'unit_sekolah_id' => $this->unitA->id,
            'is_taxable' => false, 'is_active' => true, 'tampil_di_matrix' => true,
        ]);

        $this->actingAs($this->operator, 'web_admin')
            ->get(route('komponen-gaji.pegawai.template', $component->id))
            ->assertForbidden();
    }

    public function test_matrix_nominal_tidak_mengirim_field_pribadi_pegawai(): void
    {
        $this->adminUnit->givePermissionTo('manage_payroll');

        $this->actingAs($this->adminUnit, 'web_admin')
            ->get(route('komponen-gaji.matrix'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Payroll/Matrix')
                ->where('pegawais.0.id', $this->pegawaiA->id)
                ->missing('pegawais.0.nik')
                ->missing('pegawais.0.no_rekening')
                ->missing('pegawais.0.npwp'));
    }

    public function test_matrix_menyimpan_nominal_format_ribuan(): void
    {
        $this->adminUnit->givePermissionTo('manage_payroll');
        $component = KomponenGaji::create([
            'nama' => 'Tunjangan Uji', 'tipe' => 'pendapatan', 'jenis' => 'fixed',
            'nilai_default' => 100000, 'unit_sekolah_id' => $this->unitA->id,
            'is_taxable' => false, 'is_active' => true, 'tampil_di_matrix' => true,
        ]);

        $this->actingAs($this->adminUnit, 'web_admin')
            ->post(route('komponen-gaji.matrix.update'), [
                'pegawai_data' => [[
                    'pegawai_id' => $this->pegawaiA->id,
                    'komponens' => [$component->id => '1,250,000'],
                ]],
            ])
            ->assertRedirect();

        $this->assertSame(1250000.0, (float) $this->pegawaiA->fresh()->komponenGaji()->first()->pivot->nominal);
    }

    public function test_template_override_nominal_memakai_id_pegawai_bukan_nik(): void
    {
        $headings = (new PegawaiKomponenExport(1))->headings();

        $this->assertSame(['Pegawai ID', 'Nama Lengkap', 'Nominal'], $headings);
        $this->assertNotContains('NIK', $headings);
    }

    public function test_operator_payroll_tidak_bisa_ekspor_rekening_bank(): void
    {
        $this->actingAs($this->operator, 'web_admin')
            ->get(route('penggajian.export-bank', ['periode_bulan' => $this->periode]))
            ->assertForbidden();
    }

    public function test_superadmin_dengan_izin_data_sensitif_bisa_ekspor_bank(): void
    {
        $this->actingAs($this->superadmin, 'web_admin')
            ->get(route('penggajian.export-bank', ['periode_bulan' => $this->periode]))
            ->assertOk()
            ->assertHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }

    public function test_finalisasi_worksheet_menghormati_unit_yang_dipilih(): void
    {
        $bendahara = Jabatan::where('is_payroll_operator', true)->firstOrFail();
        $this->pegawaiA->units()->attach($this->unitB->id, ['jabatan_id' => $bendahara->id, 'is_primary' => false]);
        [$month, $year] = explode('-', $this->periode);

        $this->actingAs($this->operator, 'web_admin')
            ->post(route('penggajian.run.worksheet_finalize', ['month' => $month, 'year' => $year]), ['unit' => $this->unitA->id])
            ->assertRedirect(route('penggajian.index'));

        $this->assertSame('finalized', $this->draftA->fresh()->status);
        $this->assertSame('draft', $this->draftB->fresh()->status);
    }
}
