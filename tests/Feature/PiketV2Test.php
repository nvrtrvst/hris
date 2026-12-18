<?php

namespace Tests\Feature;

use App\Models\AbsenSiswaRevisi;
use App\Models\AbsenSiswaSesi;
use App\Models\Jabatan;
use App\Models\Jadwal;
use App\Models\LaporanPiket;
use App\Models\Pegawai;
use App\Models\PengajuanIzin;
use App\Models\PiketArea;
use App\Models\PiketItemTemplate;
use App\Models\PiketPenugasan;
use App\Models\PiketPetugas;
use App\Models\PiketPetugasKelas;
use App\Models\PiketPos;
use App\Models\PiketRound;
use App\Models\PiketSesi;
use App\Models\PiketSiswaTerlambat;
use App\Models\Presensi;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\PiketService;
use Carbon\Carbon;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PiketV2Test extends TestCase
{
    use RefreshDatabase;

    private UnitSekolah $unit;

    private User $admin;

    private PiketArea $area;

    private PiketPos $gerbang;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolePermissionSeeder::class);

        $this->unit = UnitSekolah::create([
            'nama' => 'SMK Test',
            'singkatan' => 'SMK',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'radius_meter' => 100,
            'durasi_jp' => 45,
            'toleransi_menit' => 0,
        ]);
        $this->unit->forceFill(['piket_mode' => 'area'])->save();

        $this->admin = User::factory()->create();
        $this->admin->assignRole('superadmin');

        $this->area = PiketArea::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'Kampus 1',
            'urutan' => 1,
        ]);

        $this->gerbang = PiketPos::create([
            'unit_sekolah_id' => $this->unit->id,
            'area_id' => $this->area->id,
            'nama' => 'Gerbang Kampus 1',
            'jam_mulai' => '06:30',
            'jam_selesai' => '07:15',
            'is_wajib' => true,
            'aktif' => true,
        ]);

        PiketItemTemplate::create([
            'unit_sekolah_id' => $this->unit->id,
            'kode' => 'kelas_kosong',
            'label' => 'Kelas kosong',
            'seksi' => 'kbm',
            'scope' => 'area',
            'tipe' => 'centang',
            'wajib' => true,
            'urutan' => 1,
        ]);
    }

    private function pegawai(string $nama): Pegawai
    {
        $jabatan = Jabatan::firstOrCreate(['nama' => 'Guru']);
        $user = User::factory()->create();
        $pegawai = Pegawai::create([
            'user_id' => $user->id,
            'nik' => '3273'.str_pad((string) random_int(0, 999999999999), 12, '0', STR_PAD_LEFT),
            'nama_lengkap' => $nama,
            'jenis_kelamin' => 'L',
            'status_kepegawaian' => 'guru_tetap_yayasan',
            'status_aktif' => 'aktif',
            'tmt_mengajar' => '2020-01-01',
            'wajib_kantor' => true,
        ]);
        $pegawai->units()->attach($this->unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        return $pegawai;
    }

    private function jadwal(Pegawai $pegawai): Jadwal
    {
        return Jadwal::create([
            'pegawai_id' => $pegawai->id,
            'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Senin',
            'jam_mulai' => '07:00:00',
            'jam_selesai' => '15:00:00',
            'jenis_jadwal' => 'piket',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);
    }

    private function masuk(Pegawai $pegawai): void
    {
        $p = Presensi::create([
            'pegawai_id' => $pegawai->id,
            'tipe_presensi' => 'kantor',
            'tanggal' => now()->toDateString(),
            'jam_masuk' => '06:40:00',
            'unit_sekolah_id' => $this->unit->id,
        ]);
        $p->status = 'hadir';
        $p->save();
    }

    private function geo(): array
    {
        return ['latitude' => -6.2, 'longitude' => 106.8, 'accuracy' => 15];
    }

    public function test_sesi_menautkan_petugas_dan_laporan(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');

        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $this->masuk($a);
        $this->masuk($b);
        $jadwalA = $this->jadwal($a);
        $this->jadwal($b);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);
        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $b->id,
            'area_id' => $this->area->id,
            'pos_id' => $this->gerbang->id,
            'peran' => 'gerbang',
            'aktif' => true,
        ]);

        $this->actingAs($a->user, 'web_mobile')
            ->get(route('presensi.piket.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Mobile/Piket')
                ->where('piket.v2', true)
                ->where('piket.area.nama', 'Kampus 1')
                ->where('piket.pos.0.nama', 'Gerbang Kampus 1')
                ->has('piket.team', 2)
            );

        $sesi = PiketSesi::where('unit_sekolah_id', $this->unit->id)->firstOrFail();
        $this->assertSame(2, $sesi->petugas()->count());
        $this->assertDatabaseHas('laporan_piket', ['pegawai_id' => $a->id, 'sesi_id' => $sesi->id]);
    }

    public function test_pos_wajib_memblokir_kirim_dan_override_membuka(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');

        $a = $this->pegawai('Petugas A');
        $this->masuk($a);
        $jadwal = $this->jadwal($a);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $sesi = PiketService::sessionFor($a, $jadwal);
        $petugas = PiketService::petugasFor($sesi, $a->id);
        $laporan = LaporanPiket::find($petugas->laporan_piket_id);
        $laporan->forceFill([
            'items' => [
                'kelas_kosong' => ['done_at' => '15:30', 'nihil' => true],
            ],
        ])->save();

        $this->assertDatabaseHas('laporan_piket', ['pegawai_id' => $a->id, 'tanggal' => '2026-10-26']);
        $this->assertSame(1, LaporanPiket::count());

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasErrors('laporan');

        $this->assertSame(LaporanPiket::STATUS_DRAFT, $laporan->fresh()->status);

        $this->actingAs($this->admin, 'web_admin')
            ->post(route('piket.sesi.pos.layani', [$sesi->id, $this->gerbang->id]), [
                'petugas_id' => $a->id,
                'alasan' => 'Petugas gerbang berhalangan, digantikan.',
            ])
            ->assertRedirect();

        $this->assertDatabaseHas('piket_pos_log', [
            'sesi_id' => $sesi->id,
            'pos_id' => $this->gerbang->id,
            'sumber' => 'override',
        ]);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasNoErrors();

        $this->assertSame(LaporanPiket::STATUS_SUBMITTED, $laporan->fresh()->status);
        $this->assertSame('complete', $sesi->fresh()->status);

        $round = PiketRound::create([
            'sesi_id' => $sesi->id,
            'area_id' => $this->area->id,
            'petugas_id' => $a->id,
            'putaran' => 1,
            'jendela_mulai' => '15:00',
            'jendela_selesai' => '17:00',
            'selesai_at' => now()->subMinutes(5),
            'status' => 'tepat',
        ]);

        $this->post(route('presensi.piket.pos'), $this->geo() + [
            'pos_id' => $this->gerbang->id,
            'catatan' => 'Percobaan ubah setelah laporan terkirim.',
        ])->assertSessionHasErrors('laporan');
        $this->post(route('presensi.piket.round', $round), $this->geo())
            ->assertSessionHasErrors('laporan');

        $this->assertDatabaseHas('piket_pos_log', [
            'sesi_id' => $sesi->id,
            'pos_id' => $this->gerbang->id,
            'sumber' => 'override',
        ]);
        $this->assertTrue($round->fresh()->selesai_at->equalTo($round->selesai_at));
    }

    public static function modePiket(): array
    {
        return ['area' => ['area'], 'simple' => ['simple']];
    }

    #[DataProvider('modePiket')]
    public function test_laporan_terkirim_terkunci_tanpa_mengunci_petugas_lain(string $mode): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');
        $this->unit->forceFill(['piket_mode' => $mode])->save();
        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $this->masuk($a);
        $this->masuk($b);
        $jadwalA = $this->jadwal($a);
        $this->jadwal($b);
        $this->jadwal($this->pegawai('Petugas Shift Lain'))->update(['jam_selesai' => '16:00:00']);

        if ($mode === 'area') {
            foreach ([$a, $b] as $pegawai) {
                PiketPenugasan::create([
                    'unit_sekolah_id' => $this->unit->id,
                    'pegawai_id' => $pegawai->id,
                    'area_id' => $this->area->id,
                    'peran' => 'area',
                    'aktif' => true,
                ]);
            }
        }

        $sesi = PiketService::sessionFor($a, $jadwalA);
        $laporanA = PiketService::laporanFor($sesi, $a->id);
        $petugasA = PiketService::petugasFor($sesi, $a->id);
        $items = array_fill_keys(PiketService::wajibCodes($this->unit, $petugasA), ['done_at' => '15:00:00']);
        $laporanA->update(['items' => $items]);

        if ($mode === 'area') {
            PiketService::recordPos($sesi, $this->gerbang, $a->id, true, null);
            PiketService::ensureRounds($sesi, $jadwalA);
            PiketRound::where('sesi_id', $sesi->id)->update(['selesai_at' => now(), 'status' => 'tepat']);
        }

        $this->assertSame(2, $sesi->petugas()->count());
        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasNoErrors();
        $this->assertSame('incomplete', $sesi->fresh()->status);
        $this->assertNull($sesi->fresh()->ditutup_at);
        $this->assertSame(LaporanPiket::STATUS_SUBMITTED, $laporanA->fresh()->status);
        $this->post(route('presensi.piket.item'), [
            'kode' => 'kelas_kosong',
            'mode' => 'nihil',
            ...$this->geo(),
        ])->assertSessionHasErrors('laporan');

        if ($mode === 'simple') {
            $this->assertNull(PiketService::laporanFor($sesi, $b->id));
        }

        $this->actingAs($b->user, 'web_mobile')
            ->get(route('presensi.piket.index'))
            ->assertInertia(fn (Assert $page) => $page
                ->where('piket.sesi.status', 'incomplete')
                ->where('piket.laporan.status', LaporanPiket::STATUS_DRAFT)
                ->where('piket.laporan.pegawai_id', $b->id));
        $laporanB = PiketService::laporanFor($sesi, $b->id);
        $this->post(route('presensi.piket.submit'))->assertSessionHasErrors('laporan');

        $laporanB->update(['items' => array_diff_key($items, ['kelas_kosong' => true])]);
        $this->post(route('presensi.piket.item'), [
            'kode' => 'kelas_kosong',
            'mode' => 'nihil',
            ...$this->geo(),
        ])->assertSessionHasNoErrors();
        $this->assertNotNull($laporanB->fresh()->item('kelas_kosong')['done_at'] ?? null);
        $savedItems = $laporanA->fresh()->items;
        ksort($items);
        ksort($savedItems);
        $this->assertSame($items, $savedItems);
        $this->assertSame('incomplete', $sesi->fresh()->status);

        $this->post(route('presensi.piket.submit'))->assertSessionHasNoErrors();
        $this->assertSame(LaporanPiket::STATUS_SUBMITTED, $laporanB->fresh()->status);
        $this->assertSame('complete', $sesi->fresh()->status);
        $this->assertNotNull($sesi->fresh()->ditutup_at);
        $this->assertSame($b->user_id, $sesi->fresh()->ditutup_oleh);
    }

    public function test_petugas_tidak_bisa_mencatat_pos_area_lain(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');

        $lain = PiketArea::create([
            'unit_sekolah_id' => $this->unit->id,
            'nama' => 'Kampus 2',
            'urutan' => 2,
        ]);
        $posLain = PiketPos::create([
            'unit_sekolah_id' => $this->unit->id,
            'area_id' => $lain->id,
            'nama' => 'Gerbang Kampus 2',
            'jam_mulai' => '06:30',
            'jam_selesai' => '07:15',
            'is_wajib' => false,
            'aktif' => true,
        ]);

        $a = $this->pegawai('Petugas A');
        $this->masuk($a);
        $this->jadwal($a);
        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.pos'), [
                'pos_id' => $posLain->id,
                'nihil' => true,
                ...$this->geo(),
            ])
            ->assertForbidden();
    }

    public function test_ronde_dibuat_dan_memblokir_kirim(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');

        $a = $this->pegawai('Petugas A');
        $this->masuk($a);
        $jadwal = $this->jadwal($a);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $sesi = PiketService::sessionFor($a, $jadwal);
        PiketService::ensureRounds($sesi, $jadwal);

        $this->assertSame(2, PiketRound::where('sesi_id', $sesi->id)->count());

        $petugas = PiketService::petugasFor($sesi, $a->id);
        $laporan = LaporanPiket::find($petugas->laporan_piket_id);
        $laporan->forceFill(['items' => ['kelas_kosong' => ['done_at' => '15:30', 'nihil' => true]]])->save();

        PiketService::recordPos($sesi, $this->gerbang, $a->id, true, null);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasErrors('laporan');

        foreach (PiketRound::where('sesi_id', $sesi->id)->get() as $round) {
            $round->forceFill(['selesai_at' => now(), 'status' => 'terlambat', 'alasan' => 'Menunggu instruksi kepala sekolah.'])->save();
        }

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasNoErrors();

        $this->assertSame(LaporanPiket::STATUS_SUBMITTED, $laporan->fresh()->status);
    }

    public function test_ronde_terlambat_wajib_alasan(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');

        $a = $this->pegawai('Petugas A');
        $this->masuk($a);
        $jadwal = $this->jadwal($a);
        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $sesi = PiketService::sessionFor($a, $jadwal);
        PiketService::ensureRounds($sesi, $jadwal);
        $round = PiketRound::where('sesi_id', $sesi->id)->firstOrFail();

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.round', $round->id), $this->geo())
            ->assertSessionHasErrors('round');

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.round', $round->id), [
                'alasan' => 'Mendampingi siswa sakit di UKS.',
                ...$this->geo(),
            ])
            ->assertSessionHasNoErrors();

        $this->assertNotNull($round->fresh()->selesai_at);
        $this->assertSame('terlambat', $round->fresh()->status);
    }

    public function test_bentrok_mengajar_dikecualikan_dan_kirim_setelah_kelas(): void
    {
        Carbon::setTestNow('2026-10-27 15:00:00');

        $a = $this->pegawai('Guru Piket');
        $this->masuk($a);
        $jadwal = $this->jadwal($a);
        $jadwal->forceFill(['hari' => 'Selasa', 'jam_selesai' => '18:00:00'])->save();

        Jadwal::create([
            'pegawai_id' => $a->id,
            'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Selasa',
            'jam_mulai' => '14:00:00',
            'jam_selesai' => '18:00:00',
            'jenis_jadwal' => 'mengajar',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $this->assertTrue(PiketService::overlapsTeaching($a, 'Selasa', '14:30', '15:30'));
        $this->assertSame('18:00', PiketService::lastTeachingEnd($a, 'Selasa'));

        $sesi = PiketService::sessionFor($a, $jadwal);
        PiketService::ensureRounds($sesi, $jadwal);
        foreach (PiketRound::where('sesi_id', $sesi->id)->get() as $round) {
            $round->forceFill(['selesai_at' => now(), 'status' => 'tepat'])->save();
        }
        $petugas = PiketService::petugasFor($sesi, $a->id);
        $laporan = LaporanPiket::find($petugas->laporan_piket_id);
        $laporan->forceFill(['items' => ['kelas_kosong' => ['done_at' => '13:00', 'nihil' => true]]])->save();
        PiketService::recordPos($sesi, $this->gerbang, $a->id, true, null);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasErrors('laporan');

        Carbon::setTestNow('2026-10-27 18:30:00');
        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.submit'))
            ->assertSessionHasNoErrors();

        $this->assertSame(LaporanPiket::STATUS_SUBMITTED, $laporan->fresh()->status);
    }

    public function test_admin_bisa_membuka_ronde(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');

        $a = $this->pegawai('Petugas A');
        $this->masuk($a);
        $jadwal = $this->jadwal($a);
        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $sesi = PiketService::sessionFor($a, $jadwal);
        PiketService::ensureRounds($sesi, $jadwal);
        PiketService::recordPos($sesi, $this->gerbang, $a->id, true, null);

        $petugas = PiketService::petugasFor($sesi, $a->id);
        $laporan = LaporanPiket::find($petugas->laporan_piket_id);
        $laporan->forceFill(['status' => LaporanPiket::STATUS_SUBMITTED, 'submitted_at' => now()])->save();

        $round = PiketRound::where('sesi_id', $sesi->id)->firstOrFail();

        $this->actingAs($this->admin, 'web_admin')
            ->post(route('piket.round.buka', $round->id), ['alasan' => 'Laporan sudah dikirim sebelum sesi aktif.'])
            ->assertRedirect();

        $this->assertSame('dikecualikan', $round->fresh()->status);
        $this->assertSame('complete', $sesi->fresh()->status);
        $this->assertDatabaseHas('audit_logs', ['aksi' => 'waive_piket_round']);
    }

    private function siapkanAbsenArea(Pegawai $pegawai): Jadwal
    {
        $this->masuk($pegawai);
        $jadwal = $this->jadwal($pegawai);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $pegawai->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        DB::table('piket_area_kelas')->insert([
            'unit_sekolah_id' => $this->unit->id,
            'area_id' => $this->area->id,
            'kelas_label' => 'X - A',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $jadwal;
    }

    private function fakeKeuanganAbsen(): void
    {
        config(['keuangan.url' => 'http://keuangan.test', 'keuangan.key' => 'test-key']);

        Http::fake([
            '*/api/integration/kelas-by-unit*' => Http::response([
                'data' => [
                    'classes' => [
                        ['id' => '101', 'grade' => 'X', 'name' => 'A', 'major_name' => ''],
                        ['id' => 'cls-simple', 'grade' => '7', 'name' => 'Ahmad', 'major_name' => ''],
                        ['id' => 'K1', 'grade' => 'K1', 'name' => '', 'major_name' => ''],
                        ['id' => 'K2', 'grade' => 'K2', 'name' => '', 'major_name' => ''],
                    ],
                ],
            ]),
            '*/api/integration/siswa-by-class*' => Http::response([
                'data' => [
                    'students' => [
                        ['nis' => '001', 'nama' => 'Siswa Satu'],
                        ['nis' => '002', 'nama' => 'Siswa Dua'],
                    ],
                ],
            ]),
        ]);
    }

    private function payloadAbsen(array $overrides = []): array
    {
        $this->fakeKeuanganAbsen();

        return array_merge([
            'class_id' => '101',
            'class_label' => 'X A',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'accuracy' => 15,
            'siswa' => [
                ['nis' => '001', 'nama' => 'Siswa Satu', 'status' => 'hadir', 'keterangan' => null],
                ['nis' => '002', 'nama' => 'Siswa Dua', 'status' => 'izin', 'keterangan' => 'Acara keluarga'],
            ],
        ], $overrides);
    }

    public function test_absen_siswa_menyimpan_revisi_dan_alasan_timpa(): void
    {
        Carbon::setTestNow('2026-10-26 09:00:00');
        $a = $this->pegawai('Petugas A');
        $this->siapkanAbsenArea($a);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.absen-siswa'), $this->payloadAbsen())
            ->assertSessionHasNoErrors();

        $sesi = AbsenSiswaSesi::where('pegawai_id', $a->id)->firstOrFail();
        $this->assertNotNull($sesi->done_at);
        $this->assertSame(1, AbsenSiswaRevisi::where('absen_siswa_sesi_id', $sesi->id)->count());

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.absen-siswa'), $this->payloadAbsen())
            ->assertSessionHasErrors('alasan');

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.absen-siswa'), $this->payloadAbsen(['alasan' => 'Koreksi status izin']))
            ->assertSessionHasNoErrors();

        $revisi = AbsenSiswaRevisi::where('absen_siswa_sesi_id', $sesi->id)->orderBy('id')->get();
        $this->assertCount(2, $revisi);
        $this->assertSame('Koreksi status izin', $revisi->last()->alasan);
    }

    public function test_admin_bisa_koreksi_absen_siswa_setelah_laporan_dikirim(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');
        $this->fakeKeuanganAbsen();
        $a = $this->pegawai('Petugas A');
        $jadwal = $this->siapkanAbsenArea($a);

        $sesi = AbsenSiswaSesi::create([
            'unit_sekolah_id' => $this->unit->id,
            'pegawai_id' => $a->id,
            'tanggal' => now()->toDateString(),
            'class_id' => '101',
            'class_label' => 'X A',
        ]);
        $sesi->details()->create(['nis' => '001', 'nama_snapshot' => 'Siswa Satu', 'status' => 'hadir']);

        $laporan = LaporanPiket::create([
            'pegawai_id' => $a->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => now()->toDateString(),
            'status' => LaporanPiket::STATUS_SUBMITTED,
            'submitted_at' => now(),
            'items' => [],
        ]);

        $this->actingAs($this->admin, 'web_admin')
            ->post(route('absen-siswa.koreksi', $sesi->id), [
                'alasan' => 'Surat dokter masuk setelah laporan dikirim',
                'siswa' => [
                    ['nis' => '001', 'nama' => 'Nama Palsu', 'status' => 'sakit', 'keterangan' => 'Demam'],
                ],
            ])
            ->assertRedirect();

        $detail = $sesi->details()->first();
        $this->assertSame('sakit', $detail->status);
        $this->assertSame('Siswa Satu', $detail->nama_snapshot);
        $this->assertDatabaseHas('absen_siswa_revisi', [
            'absen_siswa_sesi_id' => $sesi->id,
            'peran' => 'admin',
        ]);
    }

    public function test_setujui_amanat_piket_memverifikasi_tugas_sakit_bersurat(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');

        $piket = $this->pegawai('Petugas Piket');
        $guru = $this->pegawai('Guru Sakit');

        $izin = PengajuanIzin::create([
            'pegawai_id' => $guru->id,
            'jenis_izin' => 'sakit',
            'tanggal_mulai' => '2026-10-26',
            'tanggal_selesai' => '2026-10-26',
            'alasan' => 'Demam tinggi perlu istirahat.',
            'dengan_surat_dokter' => true,
        ]);
        $izin->forceFill(['status' => 'disetujui'])->save();

        $laporan = LaporanPiket::create([
            'pegawai_id' => $piket->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-10-26',
            'status' => LaporanPiket::STATUS_SUBMITTED,
            'submitted_at' => now(),
            'items' => [
                LaporanPiket::ITEM_KELAS_KOSONG => ['entries' => [[
                    'kelas' => 'X A',
                    'guru_pegawai_id' => $guru->id,
                    'guru_nama' => 'Guru Sakit',
                    'ada_amanat' => true,
                    'tersampaikan' => true,
                    'validasi' => 'cocok',
                    'sumber' => 'manual',
                ]]],
            ],
        ]);

        $this->actingAs($this->admin, 'web_admin')
            ->post(route('laporan-piket.validasi', $laporan->id), ['entry_index' => 0, 'aksi' => 'setujui'])
            ->assertRedirect();

        $this->assertTrue((bool) $izin->fresh()->tugas_terverifikasi);
        $this->assertNotNull($izin->fresh()->tugas_diverifikasi_at);
    }

    public function test_setujui_amanat_belum_tersampaikan_tidak_memverifikasi_tugas(): void
    {
        Carbon::setTestNow('2026-10-26 16:00:00');

        $piket = $this->pegawai('Petugas Piket');
        $guru = $this->pegawai('Guru Sakit');

        $izin = PengajuanIzin::create([
            'pegawai_id' => $guru->id,
            'jenis_izin' => 'sakit',
            'tanggal_mulai' => '2026-10-26',
            'tanggal_selesai' => '2026-10-26',
            'alasan' => 'Demam tinggi perlu istirahat.',
            'dengan_surat_dokter' => true,
        ]);
        $izin->forceFill(['status' => 'disetujui'])->save();

        $laporan = LaporanPiket::create([
            'pegawai_id' => $piket->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-10-26',
            'status' => LaporanPiket::STATUS_SUBMITTED,
            'submitted_at' => now(),
            'items' => [
                LaporanPiket::ITEM_KELAS_KOSONG => ['entries' => [[
                    'kelas' => 'X A',
                    'guru_pegawai_id' => $guru->id,
                    'guru_nama' => 'Guru Sakit',
                    'ada_amanat' => true,
                    'tersampaikan' => false,
                    'validasi' => 'cocok',
                    'sumber' => 'manual',
                ]]],
            ],
        ]);

        $this->actingAs($this->admin, 'web_admin')
            ->post(route('laporan-piket.validasi', $laporan->id), ['entry_index' => 0, 'aksi' => 'setujui'])
            ->assertRedirect();

        $this->assertFalse((bool) $izin->fresh()->tugas_terverifikasi);
    }

    public function test_kelas_unit_area_tidak_error_dan_terfilter(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');
        config(['keuangan.url' => 'https://keuangan.test', 'keuangan.key' => 'test-key']);

        $piket = $this->pegawai('Petugas Piket');
        $jadwal = $this->jadwal($piket);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $piket->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        DB::table('piket_area_kelas')->insert([
            'unit_sekolah_id' => $this->unit->id,
            'area_id' => $this->area->id,
            'kelas_label' => 'X A',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        Http::fake([
            '*' => Http::response([
                'data' => ['classes' => [
                    ['id' => 1, 'grade' => 'X', 'name' => 'A'],
                    ['id' => 2, 'grade' => 'Y', 'name' => 'B'],
                ]],
            ]),
        ]);

        $this->actingAs($piket->user, 'web_mobile')
            ->getJson(route('presensi.jadwal.kelas', ['jadwal_id' => $jadwal->id]))
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonCount(1, 'kelas')
            ->assertJsonPath('kelas.0.name', 'A');
    }

    public function test_cek_absen_menyimpan_guru_pegawai_id(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');

        $piket = $this->pegawai('Petugas Piket');
        $guru = $this->pegawai('Guru Sakit');
        $this->masuk($piket);
        $this->jadwal($piket);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $piket->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);
        PiketItemTemplate::create([
            'unit_sekolah_id' => $this->unit->id,
            'kode' => 'cek_absen',
            'label' => 'Cek guru',
            'seksi' => 'pagi',
            'scope' => 'area',
            'tipe' => 'tambah',
            'wajib' => true,
            'urutan' => 2,
        ]);

        $this->actingAs($piket->user, 'web_mobile')
            ->post(route('presensi.piket.item'), [
                'kode' => 'cek_absen',
                'mode' => 'tambah',
                'guru_pegawai_id' => $guru->id,
                'keterangan_absen' => 'Sakit, tidak masuk kelas.',
                ...$this->geo(),
            ])
            ->assertRedirect();

        $entry = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail()
            ->items['cek_absen']['entries'][0];

        $this->assertSame($guru->id, $entry['guru_pegawai_id']);
        $this->assertSame('Guru Sakit', $entry['nama_guru']);
        $this->assertSame('daftar', $entry['sumber']);
    }

    public function test_cek_absen_sakit_konflik_dengan_presensi_hadir(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');

        $piket = $this->pegawai('Petugas Piket');
        $guru = $this->pegawai('Guru Sakit');
        $this->masuk($piket);
        $this->jadwal($piket);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $piket->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);
        PiketItemTemplate::create([
            'unit_sekolah_id' => $this->unit->id,
            'kode' => 'cek_absen',
            'label' => 'Cek guru',
            'seksi' => 'pagi',
            'scope' => 'area',
            'tipe' => 'tambah',
            'wajib' => true,
            'urutan' => 2,
        ]);

        $presensi = Presensi::create([
            'pegawai_id' => $guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'tipe_presensi' => 'kantor',
            'tanggal' => '2026-10-26',
            'jam_masuk' => '06:45:00',
        ]);
        $presensi->forceFill(['status' => 'hadir'])->save();

        $this->actingAs($piket->user, 'web_mobile')
            ->post(route('presensi.piket.item'), [
                'kode' => 'cek_absen',
                'mode' => 'tambah',
                'guru_pegawai_id' => $guru->id,
                'status_absen' => 'sakit',
                'keterangan_absen' => 'Sakit, tidak masuk kelas.',
                ...$this->geo(),
            ])
            ->assertRedirect();

        $entry = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail()
            ->items['cek_absen']['entries'][0];

        $this->assertSame('sakit', $entry['status_absen']);
        $this->assertSame('perlu_cek', $entry['validasi']);
        $this->assertStringContainsString('Presensi hadir pukul 06:45', $entry['validasi_catatan']);

        $jadwalGuru = Jadwal::create([
            'pegawai_id' => $guru->id, 'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Senin', 'kelas_label' => 'X A', 'jam_mulai' => '07:00:00', 'jam_selesai' => '08:00:00',
            'jenis_jadwal' => 'mengajar', 'tahun_ajaran' => '2026/2027', 'semester' => 1,
        ]);
        $observation = [
            'kode' => 'cek_absen', 'mode' => 'tambah', 'slot_jadwal_id' => $jadwalGuru->id,
            'status_absen' => 'tidak_terlihat', 'keterangan_absen' => 'Guru tidak terlihat saat kelas diperiksa.', ...$this->geo(),
        ];
        $this->post(route('presensi.piket.item'), $observation + ['guru_pegawai_id' => $piket->id])
            ->assertSessionHasErrors('slot_jadwal_id');
        $this->post(route('presensi.piket.item'), $observation + ['guru_pegawai_id' => $guru->id])
            ->assertSessionHasNoErrors();
        $saved = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail()->items['cek_absen']['entries'][1];
        $this->assertSame('tidak_terlihat', $saved['status_absen']);
        $this->assertSame($jadwalGuru->id, $saved['slot_jadwal_id']);
        $this->assertNull($saved['validasi']);

        $presensi->update(['jam_masuk' => '08:15:00']);
        $this->get(route('presensi.piket.index'))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('piket.laporan.items.cek_absen.entries.0.konflik_presensi.presensi_jam', '08:15'));

        $laporan = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail();
        $this->actingAs($piket->user, 'web_admin')->post(route('laporan-piket.validasi', $laporan->id), [
            'kode' => 'cek_absen', 'entry_index' => 0, 'aksi' => 'setujui', 'alasan' => 'Pengecekan oleh petugas.',
        ])->assertForbidden();
        $this->actingAs($this->admin, 'web_admin')->get(route('laporan.piket', [
            'start_date' => '2026-10-26', 'end_date' => '2026-10-26',
        ]))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('laporan.0.items.cek_absen.entries.0.konflik_presensi.presensi_jam', '08:15'));

        $review = ['kode' => 'cek_absen', 'entry_index' => 0, 'aksi' => 'klarifikasi'];
        $this->post(route('laporan-piket.validasi', $laporan->id), $review)->assertSessionHasErrors('alasan');
        $this->post(route('laporan-piket.validasi', $laporan->id), $review + ['alasan' => 'Konfirmasi keberadaan guru di kelas.'])
            ->assertSessionHasNoErrors();
        $this->assertNull($laporan->fresh()->items['cek_absen']['entries'][0]['verified_at']);
        $review['aksi'] = 'setujui';
        $this->post(route('laporan-piket.validasi', $laporan->id), $review + ['alasan' => 'Petugas telah memeriksa kelas.'])
            ->assertSessionHasNoErrors();
        $this->assertCount(2, $laporan->fresh()->items['cek_absen']['entries'][0]['review_history']);
        $this->assertSame('hadir', $presensi->fresh()->status);
        $this->actingAs($piket->user, 'web_mobile')->get(route('presensi.piket.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('piket.laporan.items.cek_absen.entries.0.verified', 'setujui')
                ->where('piket.laporan.items.cek_absen.entries.0.review_reason', 'Petugas telah memeriksa kelas.'));

        Carbon::setTestNow();
    }

    public function test_validasi_kelas_kosong_memakai_presensi_slot_bukan_harian(): void
    {
        Carbon::setTestNow('2026-10-26 10:00:00');

        $piket = $this->pegawai('Petugas Piket');
        $guru = $this->pegawai('Guru Kelas');
        $this->masuk($piket);
        $this->jadwal($piket);

        $pagi = Jadwal::create([
            'pegawai_id' => $guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Senin',
            'jam_mulai' => '07:00:00',
            'jam_selesai' => '07:45:00',
            'jenis_jadwal' => 'mengajar',
            'kelas_label' => 'X A',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);
        $siang = Jadwal::create([
            'pegawai_id' => $guru->id,
            'unit_sekolah_id' => $this->unit->id,
            'hari' => 'Senin',
            'jam_mulai' => '09:00:00',
            'jam_selesai' => '09:45:00',
            'jenis_jadwal' => 'mengajar',
            'kelas_label' => 'X B',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);

        $presensi = Presensi::create([
            'pegawai_id' => $guru->id,
            'jadwal_id' => $pagi->id,
            'unit_sekolah_id' => $this->unit->id,
            'tipe_presensi' => 'mengajar',
            'tanggal' => '2026-10-26',
            'jam_masuk' => '07:00:00',
        ]);
        $presensi->status = 'hadir';
        $presensi->save();

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $piket->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $this->actingAs($piket->user, 'web_mobile')
            ->post(route('presensi.piket.item'), [
                'kode' => 'kelas_kosong',
                'mode' => 'tambah',
                'slot_jadwal_id' => $siang->id,
                'ada_amanat' => false,
                ...$this->geo(),
            ])
            ->assertRedirect();

        $entry = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail()
            ->items['kelas_kosong']['entries'][0];

        $this->assertSame('cocok', $entry['validasi']);
        $this->assertSame($siang->id, $entry['slot_jadwal_id']);
    }

    public function test_absensi_siswa_area_tampil_setelah_label_dinormalisasi(): void
    {
        Carbon::setTestNow('2026-10-26 10:00:00');

        $piket = $this->pegawai('Petugas Piket');
        $this->masuk($piket);
        $this->jadwal($piket);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $piket->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        DB::table('piket_area_kelas')->insert([
            'unit_sekolah_id' => $this->unit->id,
            'area_id' => $this->area->id,
            'kelas_label' => '1 - Kelas 1',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $sesi = AbsenSiswaSesi::create([
            'unit_sekolah_id' => $this->unit->id,
            'pegawai_id' => $piket->id,
            'tanggal' => '2026-10-26',
            'class_id' => 'cls_1',
            'class_label' => '1 Kelas 1',
            'done_at' => now(),
        ]);
        $sesi->details()->create(['nis' => '001', 'nama_snapshot' => 'Siswa Satu', 'status' => 'sakit', 'keterangan' => 'Demam']);

        Jadwal::create([
            'pegawai_id' => $piket->id,
            'unit_sekolah_id' => $this->unit->id,
            'kelas_label' => null,
            'hari' => 'Senin',
            'jam_mulai' => '11:00:00',
            'jam_selesai' => '11:45:00',
            'jenis_jadwal' => 'mengajar',
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
        ]);

        $this->actingAs($piket->user, 'web_mobile')
            ->get(route('presensi.piket.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Mobile/Piket')
                ->has('absensiSiswa', 1)
                ->where('absensiSiswa.0.class_label', '1 Kelas 1')
            );
    }

    public function test_pembagian_absen_round_robin_tiga_petugas(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');
        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $c = $this->pegawai('Petugas C');
        $this->masuk($a);
        $this->masuk($b);
        $this->masuk($c);
        $this->jadwal($a);

        foreach ([$a, $b, $c] as $petugas) {
            PiketPenugasan::create([
                'unit_sekolah_id' => $this->unit->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
                'pegawai_id' => $petugas->id,
                'area_id' => $this->area->id,
                'peran' => 'area',
                'aktif' => true,
            ]);
        }

        foreach (['K1', 'K2', 'K3', 'K4', 'K5', 'K6'] as $label) {
            DB::table('piket_area_kelas')->insert([
                'unit_sekolah_id' => $this->unit->id,
                'area_id' => $this->area->id,
                'kelas_label' => $label,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $sesi = PiketService::sessionFor($a, $this->jadwal($a));
        PiketService::ensureAbsenAssignments($sesi);

        $this->assertSame(6, PiketPetugasKelas::where('sesi_id', $sesi->id)->count());
        $this->assertSame(2, PiketPetugasKelas::where('sesi_id', $sesi->id)->where('petugas_id', $a->id)->count());
        $this->assertSame(2, PiketPetugasKelas::where('sesi_id', $sesi->id)->where('petugas_id', $b->id)->count());
        $this->assertSame(2, PiketPetugasKelas::where('sesi_id', $sesi->id)->where('petugas_id', $c->id)->count());
    }

    public function test_fase_dibagi_round_robin_dan_berotasi_harian(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');
        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $c = $this->pegawai('Petugas C');

        foreach ([$a, $b, $c] as $petugas) {
            PiketPenugasan::create([
                'unit_sekolah_id' => $this->unit->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
                'pegawai_id' => $petugas->id,
                'area_id' => $this->area->id,
                'peran' => 'area',
                'aktif' => true,
            ]);
        }

        $slot = $this->jadwal($a);
        $sesiHariIni = PiketService::sessionFor($a, $slot);
        PiketService::ensureRounds($sesiHariIni, $slot);

        $roundsHariIni = PiketRound::where('sesi_id', $sesiHariIni->id)->orderBy('putaran')->pluck('petugas_id')->all();
        $this->assertCount(2, $roundsHariIni);
        $this->assertNotSame($roundsHariIni[0], $roundsHariIni[1]);

        Carbon::setTestNow('2026-10-27 07:00:00');
        $slotBesok = $this->jadwal($a);
        $sesiBesok = PiketService::sessionFor($a, $slotBesok);
        PiketService::ensureRounds($sesiBesok, $slotBesok);

        $roundsBesok = PiketRound::where('sesi_id', $sesiBesok->id)->orderBy('putaran')->pluck('petugas_id')->all();
        $this->assertCount(2, $roundsBesok);
        $this->assertNotSame($roundsBesok[0], $roundsBesok[1]);
        $this->assertNotSame($roundsHariIni, $roundsBesok);
    }

    public function test_pos_dibagi_round_robin_dan_sisa_petugas_menjadi_backup(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');
        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $c = $this->pegawai('Petugas C');

        foreach ([$a, $b, $c] as $petugas) {
            PiketPenugasan::create([
                'unit_sekolah_id' => $this->unit->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
                'pegawai_id' => $petugas->id,
                'area_id' => $this->area->id,
                'peran' => 'area',
                'aktif' => true,
            ]);
        }

        PiketPos::create([
            'unit_sekolah_id' => $this->unit->id,
            'area_id' => $this->area->id,
            'nama' => 'Parkir Kampus 1',
            'jam_mulai' => '06:30',
            'jam_selesai' => '07:15',
            'is_wajib' => true,
            'aktif' => true,
        ]);

        $sesi = PiketService::sessionFor($a, $this->jadwal($a));
        $petugas = PiketPetugas::where('sesi_id', $sesi->id)->orderBy('id')->get();
        $assigned = $petugas->whereNotNull('pos_id');
        $backup = $petugas->firstWhere('pos_id', null);

        $this->assertCount(2, $assigned);
        $this->assertNotNull($backup);
        $this->assertCount(1, PiketService::posFor($this->unit, $assigned->first()));
        $this->assertCount(2, PiketService::posFor($this->unit, $backup));
    }

    public function test_blocker_fase_hanya_milik_petugas_sendiri(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');
        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $c = $this->pegawai('Petugas C');

        foreach ([$a, $b, $c] as $petugas) {
            PiketPenugasan::create([
                'unit_sekolah_id' => $this->unit->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
                'pegawai_id' => $petugas->id,
                'area_id' => $this->area->id,
                'peran' => 'area',
                'aktif' => true,
            ]);
        }

        $slot = $this->jadwal($a);
        $sesi = PiketService::sessionFor($a, $slot);
        PiketService::ensureRounds($sesi, $slot);

        $round = PiketRound::where('sesi_id', $sesi->id)->firstOrFail();
        $owners = PiketRound::where('sesi_id', $sesi->id)->pluck('petugas_id')->all();
        $nonOwner = collect([$a, $b, $c])->first(fn (Pegawai $p) => ! in_array($p->id, $owners, true));

        $this->assertNotNull($nonOwner);

        $laporanPemilik = LaporanPiket::where('sesi_id', $sesi->id)
            ->where('pegawai_id', $round->petugas_id)
            ->firstOrFail();
        $laporanLain = LaporanPiket::where('sesi_id', $sesi->id)
            ->where('pegawai_id', $nonOwner->id)
            ->firstOrFail();

        $this->assertStringContainsString('Fase', (string) PiketService::roundBlockReason($laporanPemilik));
        $this->assertNull(PiketService::roundBlockReason($laporanLain));
    }

    public function test_kelas_petugas_tidak_hadir_dialihkan_ke_petugas_hadir(): void
    {
        Carbon::setTestNow('2026-10-26 09:00:00');
        $a = $this->pegawai('Petugas A');
        $b = $this->pegawai('Petugas B');
        $c = $this->pegawai('Petugas C');
        $this->masuk($a);
        $this->masuk($b);
        $this->jadwal($a);

        foreach ([$a, $b, $c] as $petugas) {
            PiketPenugasan::create([
                'unit_sekolah_id' => $this->unit->id,
                'tahun_ajaran' => '2026/2027',
                'semester' => 1,
                'pegawai_id' => $petugas->id,
                'area_id' => $this->area->id,
                'peran' => 'area',
                'aktif' => true,
            ]);
        }

        foreach (['K1', 'K2', 'K3', 'K4', 'K5', 'K6'] as $label) {
            DB::table('piket_area_kelas')->insert([
                'unit_sekolah_id' => $this->unit->id,
                'area_id' => $this->area->id,
                'kelas_label' => $label,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $sesi = PiketService::sessionFor($a, $this->jadwal($a));
        PiketService::ensureAbsenAssignments($sesi);

        $this->assertTrue(PiketService::reassignAbsenIfNeeded($sesi));

        $this->assertSame('tidak_hadir', PiketPetugas::where('sesi_id', $sesi->id)->where('pegawai_id', $c->id)->value('status'));
        $this->assertSame(0, PiketPetugasKelas::where('sesi_id', $sesi->id)->where('petugas_id', $c->id)->count());
        $this->assertSame(6, PiketPetugasKelas::where('sesi_id', $sesi->id)->count());
        $this->assertSame(3, PiketPetugasKelas::where('sesi_id', $sesi->id)->where('petugas_id', $a->id)->count());
        $this->assertSame(3, PiketPetugasKelas::where('sesi_id', $sesi->id)->where('petugas_id', $b->id)->count());
    }

    public function test_absen_siswa_baru_selesai_setelah_semua_kelas_tersimpan(): void
    {
        Carbon::setTestNow('2026-10-26 10:00:00');
        $this->fakeKeuanganAbsen();
        $piket = $this->pegawai('Petugas Piket');
        $this->masuk($piket);
        $jadwal = $this->jadwal($piket);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $piket->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);
        foreach (['K1', 'K2'] as $label) {
            DB::table('piket_area_kelas')->insert([
                'unit_sekolah_id' => $this->unit->id,
                'area_id' => $this->area->id,
                'kelas_label' => $label,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $sesi = PiketService::sessionFor($piket, $jadwal);
        PiketService::ensureAbsenAssignments($sesi);

        $payload = fn (string $class) => [
            'class_id' => $class,
            'class_label' => $class,
            'siswa' => [['nis' => '001', 'nama' => 'Siswa', 'status' => 'hadir']],
            ...$this->geo(),
        ];

        $this->actingAs($piket->user, 'web_mobile')
            ->post(route('presensi.piket.absen-siswa'), $payload('K1'))
            ->assertRedirect();

        $laporan = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail();
        $this->assertNull($laporan->item('absen_siswa')['done_at'] ?? null);

        $this->get(route('presensi.piket.index'))
            ->assertInertia(fn (Assert $page) => $page
                ->where('piket.absen_coverage.assigned_count', 2)
                ->where('piket.absen_coverage.completed_count', 1)
                ->where('piket.absen_coverage.missing', ['K2'])
                ->where('piket.assignment_version', (int) $sesi->fresh()->assignment_version));

        $this->actingAs($piket->user, 'web_mobile')
            ->post(route('presensi.piket.absen-siswa'), $payload('K2'))
            ->assertRedirect();

        $laporan->refresh();
        $this->assertNotNull($laporan->item('absen_siswa')['done_at'] ?? null);
    }

    public function test_version_endpoint_mengembalikan_versi_pembagian(): void
    {
        Carbon::setTestNow('2026-10-26 09:00:00');
        $piket = $this->pegawai('Petugas Piket');
        $this->masuk($piket);
        $this->jadwal($piket);

        $this->actingAs($piket->user, 'web_mobile')
            ->getJson(route('presensi.piket.assignment-version'))
            ->assertOk()
            ->assertJsonPath('version', 1);
    }

    public function test_laporan_piket_v2_menampilkan_progress_pos_dan_filter_kualitas(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');

        $a = $this->pegawai('Petugas A');
        $this->masuk($a);
        $jadwal = $this->jadwal($a);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'peran' => 'area',
            'aktif' => true,
        ]);

        $sesi = PiketService::sessionFor($a, $jadwal);
        $this->assertNotNull($sesi);

        $this->actingAs($this->admin, 'web_admin')
            ->get(route('laporan.piket', ['start_date' => '2026-10-26', 'end_date' => '2026-10-26']))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Laporan/Piket')
                ->where('laporan.0.legacy', false)
                ->where('laporan.0.progress.item_total', 1)
                ->where('laporan.0.progress.pos_total', 1)
                ->where('laporan.0.progress.pos_done', 0)
                ->has('laporan.0.pos', 1)
                ->where('laporan.0.pos.0.nama', 'Gerbang Kampus 1')
                ->where('laporan.0.pos_belum.0', 'Gerbang Kampus 1')
            );

        $this->actingAs($this->admin, 'web_admin')
            ->get(route('laporan.piket', ['start_date' => '2026-10-26', 'end_date' => '2026-10-26', 'kualitas' => 'pos_belum']))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('laporan', 1));

        $this->actingAs($this->admin, 'web_admin')
            ->get(route('laporan.piket', ['start_date' => '2026-10-26', 'end_date' => '2026-10-26', 'kualitas' => 'fase_terlewat']))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('laporan', 0));
    }

    public function test_fase_tanggal_lampau_dihitung_terlewat(): void
    {
        Carbon::setTestNow('2026-10-29 05:10:00');

        $piket = $this->pegawai('Petugas Piket');
        $sesi = PiketSesi::create([
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-10-28',
            'jam_mulai' => '07:30',
            'jam_selesai' => '18:00',
            'status' => 'open',
        ]);

        foreach ([1 => ['11:42', '12:02'], 2 => ['13:27', '13:47']] as $putaran => [$mulai, $selesai]) {
            PiketRound::create([
                'sesi_id' => $sesi->id,
                'area_id' => $this->area->id,
                'petugas_id' => $piket->id,
                'putaran' => $putaran,
                'jendela_mulai' => $mulai,
                'jendela_selesai' => $selesai,
                'status' => 'tertunda',
            ]);
        }

        $laporan = LaporanPiket::create([
            'pegawai_id' => $piket->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => '2026-10-28',
            'status' => LaporanPiket::STATUS_DRAFT,
            'items' => [],
        ]);
        $laporan->forceFill(['sesi_id' => $sesi->id])->save();

        $this->actingAs($this->admin, 'web_admin')
            ->get(route('piket.index', ['tanggal' => '2026-10-28']))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Piket/Index')
                ->where('sessions.0.round_terlewat', 2)
                ->where('sessions.0.perlu_tindakan', true)
            );

        $reason = PiketService::roundBlockReason($laporan);
        $this->assertStringContainsString('belum diselesaikan', $reason);
        $this->assertStringNotContainsString('belum dibuka', $reason);
    }

    public function test_siswa_terlambat_disimpan_dan_menghitung_gerbang(): void
    {
        config(['keuangan.url' => 'http://keuangan.test', 'keuangan.key' => 'test-key']);
        Carbon::setTestNow('2026-10-26 07:00:00');

        $a = $this->pegawai('Petugas Gerbang');
        $this->masuk($a);
        $this->jadwal($a);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'pos_id' => $this->gerbang->id,
            'peran' => 'gerbang',
            'aktif' => true,
        ]);

        Http::fake([
            '*/api/integration/siswa-by-class*' => Http::response([
                'data' => ['students' => [['nis' => '001', 'nama' => 'Siswa Terlambat']]],
            ]),
        ]);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.siswa-terlambat'), [
                'class_id' => 'cls-1',
                'class_label' => '10 TKJ 1',
                'tingkat' => '10',
                'kelas' => 'TKJ 1',
                'jurusan' => 'TKJ',
                'nis' => '001',
                ...$this->geo(),
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $this->assertDatabaseHas('piket_siswa_terlambat', [
            'nis' => '001',
            'nama_snapshot' => 'Siswa Terlambat',
            'class_label' => '10 TKJ 1',
        ]);
        $this->assertDatabaseHas('piket_pos_log', [
            'pos_id' => $this->gerbang->id,
            'jumlah' => 1,
        ]);
    }

    public function test_beberapa_siswa_terlambat_disimpan_sekaligus(): void
    {
        config(['keuangan.url' => 'http://keuangan.test', 'keuangan.key' => 'test-key']);
        Carbon::setTestNow('2026-10-26 07:00:00');

        $a = $this->pegawai('Petugas Gerbang');
        $this->masuk($a);
        $this->jadwal($a);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'pos_id' => $this->gerbang->id,
            'peran' => 'gerbang',
            'aktif' => true,
        ]);

        Http::fake([
            '*/api/integration/siswa-by-class*' => Http::response([
                'data' => ['students' => [
                    ['nis' => '001', 'nama' => 'Siswa Satu'],
                    ['nis' => '002', 'nama' => 'Siswa Dua'],
                ]],
            ]),
        ]);

        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.siswa-terlambat.batch'), [
                'class_id' => 'cls-1',
                'class_label' => '10 TKJ 1',
                'tingkat' => '10',
                'kelas' => 'TKJ 1',
                'jurusan' => 'TKJ',
                'nis' => ['001', '002'],
                ...$this->geo(),
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $this->assertDatabaseCount('piket_siswa_terlambat', 2);
        $this->assertDatabaseHas('piket_pos_log', [
            'pos_id' => $this->gerbang->id,
            'jumlah' => 2,
        ]);
    }

    public function test_siswa_terlambat_tidak_bisa_dicatat_dua_kali(): void
    {
        config(['keuangan.url' => 'http://keuangan.test', 'keuangan.key' => 'test-key']);
        Carbon::setTestNow('2026-10-26 07:00:00');

        $a = $this->pegawai('Petugas Gerbang');
        $this->masuk($a);
        $this->jadwal($a);

        PiketPenugasan::create([
            'unit_sekolah_id' => $this->unit->id,
            'tahun_ajaran' => '2026/2027',
            'semester' => 1,
            'pegawai_id' => $a->id,
            'area_id' => $this->area->id,
            'pos_id' => $this->gerbang->id,
            'peran' => 'gerbang',
            'aktif' => true,
        ]);

        Http::fake([
            '*/api/integration/siswa-by-class*' => Http::response([
                'data' => ['students' => [['nis' => '001', 'nama' => 'Siswa Terlambat']]],
            ]),
        ]);

        $payload = [
            'class_id' => 'cls-1',
            'class_label' => '10 TKJ 1',
            'tingkat' => '10',
            'kelas' => 'TKJ 1',
            'jurusan' => 'TKJ',
            'nis' => '001',
            ...$this->geo(),
        ];

        $this->actingAs($a->user, 'web_mobile')->post(route('presensi.piket.siswa-terlambat'), $payload);
        $this->actingAs($a->user, 'web_mobile')
            ->post(route('presensi.piket.siswa-terlambat'), $payload)
            ->assertSessionHasErrors('nis');

        $this->assertDatabaseCount('piket_siswa_terlambat', 1);
    }

    public function test_laporan_keterlambatan_menampilkan_data(): void
    {
        $late = PiketSiswaTerlambat::create([
            'unit_sekolah_id' => $this->unit->id,
            'piket_sesi_id' => PiketSesi::create([
                'unit_sekolah_id' => $this->unit->id,
                'tanggal' => '2026-10-26',
                'jam_mulai' => '07:30',
                'jam_selesai' => '18:00',
                'status' => 'open',
            ])->id,
            'pegawai_id' => $this->admin->pegawai?->id,
            'tanggal' => '2026-10-26',
            'class_id' => 'cls-1',
            'class_label' => '10 TKJ 1',
            'nis' => '001',
            'nama_snapshot' => 'Siswa Terlambat',
            'jam_terlambat' => '07:18:00',
        ]);

        $this->actingAs($this->admin, 'web_admin')
            ->get(route('laporan.keterlambatan-siswa', ['start_date' => '2026-10-26', 'end_date' => '2026-10-26']))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Laporan/KeterlambatanSiswa')
                ->where('rows.0.nis', '001')
                ->where('summary.total', 1)
            );
    }

    public function test_absen_siswa_mode_simple_menandai_item_piket(): void
    {
        Carbon::setTestNow('2026-10-26 07:00:00');
        $this->fakeKeuanganAbsen();
        $this->unit->forceFill(['piket_mode' => 'simple'])->save();

        $piket = $this->pegawai('Petugas Simple');
        $this->masuk($piket);
        $this->jadwal($piket);

        $this->actingAs($piket->user, 'web_mobile')
            ->post(route('presensi.piket.absen-siswa'), [
                'class_id' => 'cls-simple',
                'class_label' => '7 Ahmad',
                'siswa' => [
                    ['nis' => '001', 'nama' => 'Siswa', 'status' => 'hadir'],
                ],
                ...$this->geo(),
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $laporan = LaporanPiket::where('pegawai_id', $piket->id)->firstOrFail();
        $this->assertNotNull($laporan->item('absen_siswa')['done_at'] ?? null);
        $this->assertSame(1, $laporan->item('absen_siswa')['sesi_count'] ?? null);
    }

    public function test_mode_simple_tidak_memblokir_pos_gerbang(): void
    {
        $this->unit->forceFill(['piket_mode' => 'simple'])->save();

        $piket = $this->pegawai('Petugas Simple');
        $sesi = PiketSesi::create([
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => now()->toDateString(),
            'jam_mulai' => '07:00',
            'jam_selesai' => '15:40',
            'status' => 'open',
        ]);
        $laporan = LaporanPiket::create([
            'pegawai_id' => $piket->id,
            'unit_sekolah_id' => $this->unit->id,
            'tanggal' => now()->toDateString(),
            'status' => LaporanPiket::STATUS_DRAFT,
            'items' => [],
        ]);
        $laporan->forceFill(['sesi_id' => $sesi->id])->save();

        $this->assertSame([], PiketService::unservedRequiredPos($sesi));
        $this->assertNull(PiketService::sessionBlockReason($laporan));
    }
}
