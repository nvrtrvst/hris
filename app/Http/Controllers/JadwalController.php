<?php

namespace App\Http\Controllers;

use App\Exports\JadwalTemplateExport;
use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Imports\JadwalImport;
use App\Models\Jadwal;
use App\Models\MataPelajaran;
use App\Models\Pegawai;
use App\Models\PegawaiMapel;
use App\Models\PekanUjian;
use App\Models\Presensi;
use App\Models\UnitLokasi;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\JpCalculator;
use App\Services\LaporanPdfService;
use App\Services\MataPelajaranScope;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Maatwebsite\Excel\Facades\Excel;

class JadwalController extends Controller
{
    use ScopesPimpinan;

    public function index(Request $request)
    {
        $user = auth()->user();
        $isAdmin = $user && ($user->can('view_jadwal') || $user->can('manage_jadwal'));
        $search = trim((string) $request->input('search', ''));

        $query = Jadwal::with(['pegawai:id,nama_lengkap', 'unitSekolah:id,nama,singkatan,durasi_jp', 'pegawaiMapel.mataPelajaran:id,nama']);

        // Unit efektif user — pimpinan bisa saja unit_sekolah_id NULL.
        $unitId = $this->resolveUnitId($user);
        $isKepsek = $this->isKepsek($user);

        // Filter jenis pegawai (Dapodik-style). Kepsek memantau seluruh unit
        // (guru + tendik) → default 'semua'; selain itu papan guru.
        $jenis = $request->input('jenis_filter');
        if ($jenis === '' || $jenis === null) {
            $jenis = $isKepsek ? 'semua' : 'pendidik';
        }

        // Superadmin tanpa filter unit: skip load jadwal (bisa ribuan row di
        // semua unit → lambat). Halaman menampilkan prompt pilih unit;
        // admin_unit/pimpinan/pegawai tetap load langsung (scope-nya kecil).
        $needsUnitFilter = false;
        if ($this->isPimpinanReadOnly($user)) {
            if ($isKepsek) {
                // Kepsek: SELURUH jadwal unit (guru + tendik), bukan bawahan saja.
                $unitId ? $query->where('unit_sekolah_id', $unitId) : $query->whereRaw('1 = 0');
            } else {
                // Pimpinan lain (kepala TU/ketua yayasan): HANYA bawahan langsung.
                $this->scopePimpinanBawahan($query, $user);
            }
        } elseif (! $isAdmin) {
            $pegawai = Pegawai::where('user_id', auth()->id())->first();
            if ($pegawai) {
                $query->where('pegawai_id', $pegawai->id);
            } else {
                $query->where('id', -1);
            }
        } elseif ($unitId) {
            $query->where('unit_sekolah_id', $unitId);
        } elseif ($request->filled('unit_sekolah_id')) {
            $query->where('unit_sekolah_id', $request->unit_sekolah_id);
        } elseif ($search === '') {
            $needsUnitFilter = true;
            $query->where('id', -1);
        }

        // Polling hanya butuh badge presensi; lewati papan jadwal penuh.
        if ($this->wantsPresensiHariIniOnly($request)) {
            return inertia('Jadwal/Index', [
                'presensiHariIni' => $this->presensiHariIniData($request, $unitId, $needsUnitFilter),
            ]);
        }

        if ($request->filled('kelas_label')) {
            $query->where('kelas_label', $request->kelas_label);
        }

        if ($search !== '') {
            $query->whereHas('pegawai', fn ($q) => $q->where('nama_lengkap', 'like', "%{$search}%"));
        }

        // Filter jenis pegawai (Dapodik-style). 'semua' = tampilkan semua.
        if ($jenis === 'pendidik') {
            $query->whereHas('pegawai.jabatans', fn ($q) => $q->where('is_guru', true));
        } elseif ($jenis === 'kependidikan') {
            $query->whereHas('pegawai', fn ($q) => $q->whereDoesntHave('jabatans', fn ($q2) => $q2->where('is_guru', true)));
        }

        $jadwals = $query->orderByRaw("CASE hari WHEN 'Senin' THEN 1 WHEN 'Selasa' THEN 2 WHEN 'Rabu' THEN 3 WHEN 'Kamis' THEN 4 WHEN 'Jumat' THEN 5 WHEN 'Sabtu' THEN 6 WHEN 'Minggu' THEN 7 END")
            ->orderBy('jam_mulai')
            ->get();

        $kelasLabels = $jadwals->pluck('kelas_label')->filter()->unique()->sort()->values();

        // Beban mengajar mingguan per guru (JP) vs target 24 — metrik anti-kelebihan JP.
        $jpMinggu = $jadwals->where('jenis_jadwal', 'mengajar')
            ->groupBy('pegawai_id')
            ->map(fn ($rows) => round($rows->sum(fn ($j) => JpCalculator::weightFromJadwal($j)), 2));

        // Scope unit dropdown — user ber-unit hanya lihat unit sendiri
        $unitsQuery = UnitSekolah::query()->select(['id', 'nama', 'singkatan']);
        if ($unitId) {
            $unitsQuery->where('id', $unitId);
        }
        $units = $unitsQuery->get();
        $mapel = MataPelajaran::all(['id', 'nama', 'unit_sekolah_id']);

        // Get Pegawai for Matrix Rows — HANYA kolom yang dibutuhkan frontend
        $pegawaiQuery = Pegawai::with(['units:id,singkatan'])
            ->select(['id', 'nama_lengkap'])
            ->where('status_aktif', 'aktif');

        if (! $isAdmin) {
            $pegawai = Pegawai::where('user_id', auth()->id())->first();
            if ($pegawai) {
                $pegawaiQuery->where('id', $pegawai->id);
            } else {
                $pegawaiQuery->where('id', -1);
            }
        } elseif ($unitId) {
            $pegawaiQuery->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitId));
        } elseif ($request->filled('unit_sekolah_id')) {
            $pegawaiQuery->whereHas('units', function ($q) use ($request) {
                $q->where('unit_sekolah.id', $request->unit_sekolah_id);
            });
        } elseif ($needsUnitFilter) {
            $pegawaiQuery->where('id', -1);
        }

        if ($search !== '') {
            $pegawaiQuery->where('nama_lengkap', 'like', "%{$search}%");
        }

        // Filter jenis pegawai (Dapodik-style) untuk matrix rows.
        if ($jenis === 'pendidik') {
            $pegawaiQuery->whereHas('jabatans', fn ($q) => $q->where('is_guru', true));
        } elseif ($jenis === 'kependidikan') {
            $pegawaiQuery->whereDoesntHave('jabatans', fn ($q) => $q->where('is_guru', true));
        }

        $pegawais = $pegawaiQuery->orderBy('nama_lengkap')->get();

        // Ringkasan statistik: 1 pass agregasi PHP — TANPA query tambahan
        $totalMenitMengajar = 0;
        $totalMengajar = 0;
        foreach ($jadwals as $j) {
            if ($j->jenis_jadwal !== 'mengajar') {
                continue;
            }
            $totalMengajar++;
            [$h1, $m1] = array_pad(explode(':', (string) $j->jam_mulai), 2, 0);
            [$h2, $m2] = array_pad(explode(':', (string) $j->jam_selesai), 2, 0);
            $totalMenitMengajar += max(0, (int) $h2 * 60 + (int) $m2 - ((int) $h1 * 60 + (int) $m1));
        }

        $stats = [
            'total_jadwal' => $jadwals->count(),
            'total_mengajar' => $totalMengajar,
            'total_jam_menit' => $totalMenitMengajar,
            'total_pegawai' => $pegawais->count(),
            'total_kelas' => $kelasLabels->count(),
        ];

        // Presensi mengajar HARI INI — dipakai badge status live di matriks jadwal
        // (Mengajar / Selesai), di-polling 60 detik oleh frontend.
        // Frontend hanya membaca jadwal_id + jam_masuk — tanpa eager-load ekstra.
        $presensiHariIni = $this->presensiHariIniData($request, $unitId, $needsUnitFilter);

        $pekanUjianByUnit = PekanUjian::query()
            ->when($unitId, fn ($q) => $q->where('unit_sekolah_id', $unitId))
            ->get()
            ->filter(fn (PekanUjian $pekan) => $pekan->statusPada() === 'aktif')
            ->keyBy('unit_sekolah_id')
            ->map(fn (PekanUjian $pekan) => [
                'id' => $pekan->id,
                'nama' => $pekan->nama,
                'tanggal_mulai' => $pekan->tanggal_mulai->toDateString(),
                'tanggal_selesai' => $pekan->tanggal_selesai->toDateString(),
            ])
            ->all();

        return inertia('Jadwal/Index', [
            'jadwals' => $jadwals,
            'pegawais' => $pegawais,
            'units' => $units,
            'mapel' => $mapel,
            'kelasLabels' => $kelasLabels,
            'stats' => $stats,
            'jpMinggu' => $jpMinggu,
            'targetJpMinggu' => JpCalculator::TARGET_JP_MINGGU,
            'presensiHariIni' => $presensiHariIni,
            'filters' => array_merge(
                $request->only(['unit_sekolah_id', 'kelas_label', 'search']),
                ['jenis_filter' => $jenis]
            ),
            'canMutateJadwal' => (bool) $user?->can('manage_jadwal'),
            'needsUnitFilter' => $needsUnitFilter,
            'pekanUjianByUnit' => $pekanUjianByUnit,
        ]);
    }

    private function wantsPresensiHariIniOnly(Request $request): bool
    {
        $partial = $request->header('X-Inertia-Partial-Data');
        if (! $partial || $request->header('X-Inertia-Partial-Component') !== 'Jadwal/Index') {
            return false;
        }

        return array_values(array_filter(array_map('trim', explode(',', $partial)))) === ['presensiHariIni'];
    }

    private function presensiHariIniData(Request $request, ?int $unitId, bool $needsUnitFilter): array
    {
        $query = Presensi::where('tanggal', now()->toDateString())
            ->whereNotNull('jadwal_id')
            ->select(['pegawai_id', 'jadwal_id', 'jam_masuk', 'jam_keluar', 'status']);

        if ($needsUnitFilter) {
            $query->where('id', -1);
        } elseif ($unitId) {
            $query->where('unit_sekolah_id', $unitId);
        } elseif ($request->filled('unit_sekolah_id')) {
            $query->where('unit_sekolah_id', $request->unit_sekolah_id);
        }

        return $query->get()->toArray();
    }

    public function create()
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $units = UnitSekolah::query()->select(['id', 'nama', 'singkatan', 'durasi_jp', 'jam_masuk_kantor', 'jam_pulang_kantor']);
        // Sertakan unit tiap pegawai agar FE bisa filter dropdown per unit terpilih.
        $pegawais = Pegawai::query()->where('status_aktif', 'aktif')->select(['id', 'nama_lengkap'])->with('units:id');

        if ($user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $units->where('id', $user->unit_sekolah_id);
            $pegawais->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $user->unit_sekolah_id));
        }

        $pekanUjians = PekanUjian::query()
            ->select(['id', 'unit_sekolah_id', 'nama', 'tanggal_mulai', 'tanggal_selesai'])
            ->when($user->unit_sekolah_id && ! $user->can('view_all_units'), fn ($q) => $q->where('unit_sekolah_id', $user->unit_sekolah_id))
            ->orderByDesc('tanggal_mulai')
            ->get();

        return inertia('Jadwal/Create', [
            'pegawais' => $pegawais->orderBy('nama_lengkap')->get(),
            'units' => $units->get(),
            'mapel' => MataPelajaran::all(['id', 'nama', 'unit_sekolah_id']),
            'lokalis' => UnitLokasi::where('is_active', true)->get(['id', 'unit_sekolah_id', 'nama']),
            'pekanUjians' => $pekanUjians,
        ]);
    }

    public function store(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $request->merge(['unit_sekolah_id' => $user->unit_sekolah_id]);
        }

        $validated = $request->validate([
            'pegawai_id' => 'required|exists:pegawai,id',
            'unit_sekolah_id' => 'required|exists:unit_sekolah,id',
            'unit_lokasi_id' => 'nullable|exists:unit_lokasi,id',
            'kelas_label' => 'nullable|string|max:255',
            // Mapel WAJIB untuk jadwal mengajar, opsional untuk jenis lain (piket/ekskul/shift).
            'mata_pelajaran_id' => 'nullable|required_if:jenis_jadwal,mengajar|exists:mata_pelajaran,id',
            'hari' => 'required|array|min:1',
            'hari.*' => 'required|in:Senin,Selasa,Rabu,Kamis,Jumat,Sabtu,Minggu|distinct',
            'jam_mulai' => 'required|date_format:H:i',
            'jam_selesai' => 'required|date_format:H:i|after:jam_mulai',
            'jenis_jadwal' => 'required|in:mengajar,piket,ekskul,shift_satpam,shift_kebersihan,pengawas_ujian,lainnya',
            'pekan_ujian_id' => 'nullable|exists:pekan_ujian,id',
            'tahun_ajaran' => 'required|string|max:10',
            'semester' => 'required|integer|in:1,2',
        ]);

        if ($validated['jenis_jadwal'] === 'mengajar') {
            app(MataPelajaranScope::class)->assertAvailable($validated['mata_pelajaran_id'], $validated['unit_sekolah_id']);
        }

        $this->assertPengawasPeriod($validated);

        // Validasi lokasi harus milik unit yang dipilih
        if (! empty($validated['unit_lokasi_id']) && $validated['unit_lokasi_id'] != null) {
            $lokasi = UnitLokasi::where('id', $validated['unit_lokasi_id'])
                ->where('unit_sekolah_id', $validated['unit_sekolah_id'])
                ->first();
            if (! $lokasi) {
                return back()->withErrors(['unit_lokasi_id' => 'Lokasi tidak valid untuk unit ini.'])->withInput();
            }
        }

        // Security: pegawai harus terdaftar di unit jadwal (berlaku semua user,
        // termasuk superadmin — cegah jadwal silang unit).
        if (! $this->pegawaiBelongsToUnit($validated['pegawai_id'], $validated['unit_sekolah_id'])) {
            return back()->withErrors(['pegawai_id' => 'Pegawai tidak terdaftar di unit ini.'])->withInput();
        }

        $unit = UnitSekolah::find($validated['unit_sekolah_id']);
        if ($unit && $unit->jam_masuk_kantor && strtotime($validated['jam_mulai']) < strtotime($unit->jam_masuk_kantor)) {
            return back()->withErrors(['jam_mulai' => "Jam mulai ({$validated['jam_mulai']}) sebelum jam masuk kantor ({$unit->jam_masuk_kantor})."])->withInput();
        }
        if ($unit && $unit->jam_pulang_kantor && strtotime($validated['jam_selesai']) > strtotime($unit->jam_pulang_kantor)) {
            return back()->withErrors(['jam_selesai' => "Jam selesai ({$validated['jam_selesai']}) setelah jam pulang kantor ({$unit->jam_pulang_kantor})."])->withInput();
        }

        $hariList = $validated['hari'];

        return DB::transaction(function () use ($validated, $hariList) {
            foreach ($hariList as $hari) {
                $conflict = Jadwal::where('pegawai_id', $validated['pegawai_id'])
                    ->where('hari', $hari)
                    ->where(function ($query) use ($validated) {
                        $query->where('jam_mulai', '<', $validated['jam_selesai'])
                            ->where('jam_selesai', '>', $validated['jam_mulai']);
                    })
                    ->lockForUpdate()
                    ->with('unitSekolah:id,nama')
                    ->first();

                if ($conflict && $this->bentrokDilarang($validated['jenis_jadwal'], $conflict->jenis_jadwal)) {
                    return back()->withErrors([
                        'conflict' => "Terdeteksi bentrok jadwal! Pegawai ini sudah memiliki jadwal {$conflict->jenis_jadwal} di unit {$conflict->unitSekolah->nama} pada hari {$hari} pukul ".substr($conflict->jam_mulai, 0, 5).' - '.substr($conflict->jam_selesai, 0, 5),
                    ])->withInput();
                }
            }

            if ($validated['jenis_jadwal'] === 'mengajar') {
                $exceeded = $this->exceedsWeeklyHourLimitBatch($validated['pegawai_id'], $validated['unit_sekolah_id'], $validated['jam_mulai'], $validated['jam_selesai'], count($hariList));
                if ($exceeded) {
                    return back()->withErrors(['jam_selesai' => $exceeded])->withInput();
                }
            }

            $pegawaiMapelId = $this->resolvePegawaiMapelId($validated);

            foreach ($hariList as $hari) {
                Jadwal::create(array_merge($validated, [
                    'hari' => $hari,
                    'pegawai_mapel_id' => $pegawaiMapelId,
                ]));
            }

            $this->clearJadwalCache($validated['pegawai_id']);

            $message = count($hariList) > 1
                ? 'Jadwal berhasil ditambahkan untuk '.count($hariList).' hari.'
                : 'Jadwal berhasil ditambahkan.';

            return redirect()->route('jadwal.index')->with('message', $message);
        });
    }

    public function edit(Jadwal $jadwal)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }
        if ($user->unit_sekolah_id && ! $user->can('view_all_units') && $jadwal->unit_sekolah_id !== $user->unit_sekolah_id) {
            abort(403);
        }

        $units = UnitSekolah::query()->select(['id', 'nama', 'singkatan', 'durasi_jp', 'jam_masuk_kantor', 'jam_pulang_kantor']);
        $pegawais = Pegawai::query()->where('status_aktif', 'aktif')->select(['id', 'nama_lengkap'])->with('units:id');

        if ($user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $units->where('id', $user->unit_sekolah_id);
            $pegawais->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $user->unit_sekolah_id));
        }

        $pekanUjians = PekanUjian::query()
            ->select(['id', 'unit_sekolah_id', 'nama', 'tanggal_mulai', 'tanggal_selesai'])
            ->when($user->unit_sekolah_id && ! $user->can('view_all_units'), fn ($q) => $q->where('unit_sekolah_id', $user->unit_sekolah_id))
            ->orderByDesc('tanggal_mulai')
            ->get();

        return inertia('Jadwal/Edit', [
            'jadwal' => $jadwal,
            'pegawais' => $pegawais->orderBy('nama_lengkap')->get(),
            'units' => $units->get(),
            'mapel' => MataPelajaran::all(['id', 'nama', 'unit_sekolah_id']),
            'lokalis' => UnitLokasi::where('is_active', true)->get(['id', 'unit_sekolah_id', 'nama']),
            'pekanUjians' => $pekanUjians,
        ]);
    }

    public function update(Request $request, Jadwal $jadwal)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }
        if ($user->unit_sekolah_id && ! $user->can('view_all_units')) {
            if ($jadwal->unit_sekolah_id !== $user->unit_sekolah_id) {
                abort(403);
            }
            $request->merge(['unit_sekolah_id' => $user->unit_sekolah_id]);
        }

        $validated = $request->validate([
            'pegawai_id' => 'required|exists:pegawai,id',
            'unit_sekolah_id' => 'required|exists:unit_sekolah,id',
            'unit_lokasi_id' => 'nullable|exists:unit_lokasi,id',
            'kelas_label' => 'nullable|string|max:255',
            // Mapel WAJIB untuk jadwal mengajar, opsional untuk jenis lain (piket/ekskul/shift).
            'mata_pelajaran_id' => 'nullable|required_if:jenis_jadwal,mengajar|exists:mata_pelajaran,id',
            'hari' => 'required|in:Senin,Selasa,Rabu,Kamis,Jumat,Sabtu,Minggu',
            'jam_mulai' => 'required|date_format:H:i',
            'jam_selesai' => 'required|date_format:H:i|after:jam_mulai',
            'jenis_jadwal' => 'required|in:mengajar,piket,ekskul,shift_satpam,shift_kebersihan,pengawas_ujian,lainnya',
            'pekan_ujian_id' => 'nullable|exists:pekan_ujian,id',
            'tahun_ajaran' => 'required|string|max:10',
            'semester' => 'required|integer|in:1,2',
        ]);

        if ($validated['jenis_jadwal'] === 'mengajar') {
            app(MataPelajaranScope::class)->assertAvailable($validated['mata_pelajaran_id'], $validated['unit_sekolah_id']);
        }

        $this->assertPengawasPeriod($validated);

        // Validasi lokasi harus milik unit yang dipilih
        if (! empty($validated['unit_lokasi_id']) && $validated['unit_lokasi_id'] != null) {
            $lokasi = UnitLokasi::where('id', $validated['unit_lokasi_id'])
                ->where('unit_sekolah_id', $validated['unit_sekolah_id'])
                ->first();
            if (! $lokasi) {
                return back()->withErrors(['unit_lokasi_id' => 'Lokasi tidak valid untuk unit ini.'])->withInput();
            }
        }

        // Security: sama dengan store — berlaku semua user.
        if (! $this->pegawaiBelongsToUnit($validated['pegawai_id'], $validated['unit_sekolah_id'])) {
            return back()->withErrors(['pegawai_id' => 'Pegawai tidak terdaftar di unit ini.'])->withInput();
        }

        $unit = UnitSekolah::find($validated['unit_sekolah_id']);
        if ($unit && $unit->jam_masuk_kantor && strtotime($validated['jam_mulai']) < strtotime($unit->jam_masuk_kantor)) {
            return back()->withErrors(['jam_mulai' => "Jam mulai ({$validated['jam_mulai']}) sebelum jam masuk kantor ({$unit->jam_masuk_kantor})."])->withInput();
        }
        if ($unit && $unit->jam_pulang_kantor && strtotime($validated['jam_selesai']) > strtotime($unit->jam_pulang_kantor)) {
            return back()->withErrors(['jam_selesai' => "Jam selesai ({$validated['jam_selesai']}) setelah jam pulang kantor ({$unit->jam_pulang_kantor})."])->withInput();
        }

        return DB::transaction(function () use ($validated, $jadwal) {
            $conflict = Jadwal::where('pegawai_id', $validated['pegawai_id'])
                ->where('hari', $validated['hari'])
                ->where('id', '!=', $jadwal->id)
                ->where(function ($query) use ($validated) {
                    $query->where('jam_mulai', '<', $validated['jam_selesai'])
                        ->where('jam_selesai', '>', $validated['jam_mulai']);
                })
                ->lockForUpdate()
                ->with('unitSekolah:id,nama')
                ->first();

            if ($conflict && $this->bentrokDilarang($validated['jenis_jadwal'], $conflict->jenis_jadwal)) {
                return back()->withErrors([
                    'conflict' => "Terdeteksi bentrok jadwal! Pegawai ini sudah memiliki jadwal {$conflict->jenis_jadwal} di unit {$conflict->unitSekolah->nama} pada pukul ".substr($conflict->jam_mulai, 0, 5).' - '.substr($conflict->jam_selesai, 0, 5),
                ])->withInput();
            }

            if ($validated['jenis_jadwal'] === 'mengajar') {
                $exceeded = $this->exceedsWeeklyHourLimit($validated['pegawai_id'], $validated['unit_sekolah_id'], $validated['jam_mulai'], $validated['jam_selesai'], $jadwal->id);
                if ($exceeded) {
                    return back()->withErrors(['jam_selesai' => $exceeded])->withInput();
                }
            }

            $validated['pegawai_mapel_id'] = $this->resolvePegawaiMapelId($validated);

            $pegawaiLamaId = (int) $jadwal->pegawai_id;
            $jadwal->update($validated);

            $this->clearJadwalCache($validated['pegawai_id']);
            if ($pegawaiLamaId !== (int) $validated['pegawai_id']) {
                $this->clearJadwalCache($pegawaiLamaId);
            }

            return redirect()->route('jadwal.index')->with('message', 'Jadwal berhasil diperbarui.');
        });
    }

    public function generate(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        // Generate SELALU membuat jadwal mengajar → mapel wajib (konsisten dgn store/update).
        $validated = $request->validate([
            'tahun_ajaran' => 'required|string|max:10',
            'semester' => 'required|integer|in:1,2',
            'unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
            'mata_pelajaran_id' => 'required|exists:mata_pelajaran,id',
            'waktu_mulai' => 'nullable|date_format:H:i',
            'waktu_selesai' => 'nullable|date_format:H:i',
        ]);

        $unitId = $request->unit_sekolah_id;
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitId = $user->unit_sekolah_id;
        }
        app(MataPelajaranScope::class)->assertAvailable($validated['mata_pelajaran_id'], $unitId);

        // Get pegawais to generate for
        $pegawaiQuery = Pegawai::where('status_aktif', 'aktif');
        if ($unitId) {
            $pegawaiQuery->whereHas('units', function ($q) use ($unitId) {
                $q->where('unit_sekolah.id', $unitId);
            });
        }
        $pegawais = $pegawaiQuery->with('units')->get(['id']);

        // Pre-fetch unit yang dipilih user (1 query, bukan per-pegawai).
        $selectedUnit = $unitId ? UnitSekolah::find($unitId) : null;

        $days = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
        $timeBlocks = [
            ['07:00', '09:00'],
            ['09:30', '11:30'],
            ['13:00', '15:00'],
        ];

        // Filter timeBlocks based on input
        if ($request->waktu_mulai) {
            $timeBlocks = array_filter($timeBlocks, fn ($b) => $b[0] >= $request->waktu_mulai);
        }
        if ($request->waktu_selesai) {
            $timeBlocks = array_filter($timeBlocks, fn ($b) => $b[1] <= $request->waktu_selesai);
        }

        $timeBlocks = array_values($timeBlocks);

        if (empty($timeBlocks)) {
            return back()->withErrors(['waktu' => 'Tidak ada blok waktu yang tersedia dalam rentang waktu yang dipilih.']);
        }

        $mapel = MataPelajaran::findOrFail($request->mata_pelajaran_id);

        [$generatedCount, $skippedNoUnit, $skippedNoMax] = DB::transaction(function () use ($pegawais, $days, $timeBlocks, $mapel, $request) {
            $count = 0;
            $skippedNoUnit = 0;
            $skippedNoMax = 0;

            foreach ($pegawais as $pegawai) {
                // Jangan fallback ke unit id 1 — pegawai tanpa unit harus di-skip,
                // bukan dibuatkan jadwal di unit yang salah.
                $unit = $selectedUnit ?? $pegawai->units->first();
                if (! $unit) {
                    $skippedNoUnit++;

                    continue;
                }
                $maxMinutes = $unit->max_jam_minggu ? $unit->max_jam_minggu * 60 : 0;
                if ($maxMinutes === 0) {
                    $skippedNoMax++;

                    continue;
                }

                // Resolve pegawai_mapel for this pegawai+mapel+unit combo.
                $pegawaiMapel = PegawaiMapel::where('pegawai_id', $pegawai->id)
                    ->where('mata_pelajaran_id', $mapel->id)
                    ->where('unit_sekolah_id', $unit->id)
                    ->lockForUpdate()
                    ->first();

                if (! $pegawaiMapel) {
                    $pegawaiMapel = PegawaiMapel::create([
                        'pegawai_id' => $pegawai->id,
                        'mata_pelajaran_id' => $mapel->id,
                        'unit_sekolah_id' => $unit->id,
                    ]);
                }

                // Hitung existing minutes mingguan
                $existingMinutes = Jadwal::where('pegawai_id', $pegawai->id)
                    ->where('jenis_jadwal', 'mengajar')
                    ->lockForUpdate()
                    ->get()
                    ->sum(fn ($j) => max(0, (intval(substr($j->jam_selesai, 0, 2)) * 60 + intval(substr($j->jam_selesai, 3, 2))) - (intval(substr($j->jam_mulai, 0, 2)) * 60 + intval(substr($j->jam_mulai, 3, 2)))));

                if ($existingMinutes >= $maxMinutes) {
                    continue;
                }

                // Shuffle days dan timeBlocks untuk variasi
                $shuffledDays = $days;
                shuffle($shuffledDays);
                $shuffledBlocks = $timeBlocks;
                shuffle($shuffledBlocks);

                foreach ($shuffledDays as $day) {
                    if ($existingMinutes >= $maxMinutes) {
                        break;
                    }

                    foreach ($shuffledBlocks as $time) {
                        if ($existingMinutes >= $maxMinutes) {
                            break;
                        }

                        $conflict = Jadwal::where('pegawai_id', $pegawai->id)
                            ->where('hari', $day)
                            ->where(function ($query) use ($time) {
                                $query->where('jam_mulai', '<', $time[1])
                                    ->where('jam_selesai', '>', $time[0]);
                            })->lockForUpdate()->exists();

                        if (! $conflict) {
                            Jadwal::create([
                                'pegawai_id' => $pegawai->id,
                                'unit_sekolah_id' => $unit->id,
                                'pegawai_mapel_id' => $pegawaiMapel->id,
                                'hari' => $day,
                                'jam_mulai' => $time[0],
                                'jam_selesai' => $time[1],
                                'jenis_jadwal' => 'mengajar',
                                'tahun_ajaran' => $request->tahun_ajaran,
                                'semester' => $request->semester,
                            ]);
                            $count++;

                            $blockMinutes = (intval(substr($time[1], 0, 2)) * 60 + intval(substr($time[1], 3, 2))) - (intval(substr($time[0], 0, 2)) * 60 + intval(substr($time[0], 3, 2)));
                            $existingMinutes += $blockMinutes;
                        }
                    }
                }
            }

            return [$count, $skippedNoUnit, $skippedNoMax];
        });

        foreach ($pegawais as $p) {
            $this->clearJadwalCache($p->id);
        }

        $message = "Berhasil me-generate $generatedCount jadwal acak untuk guru.";
        if ($skippedNoUnit > 0) {
            $message .= " $skippedNoUnit pegawai di-skip (tidak memiliki unit).";
        }
        if ($skippedNoMax > 0) {
            $message .= " $skippedNoMax pegawai di-skip (max_jam_minggu 0).";
        }

        return redirect()->route('jadwal.index')->with('message', $message);
    }

    public function swap(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $request->validate([
            'jadwal_asal_id' => 'required|exists:jadwal,id',
            'jadwal_tujuan_id' => 'required|exists:jadwal,id|different:jadwal_asal_id',
        ]);

        // [FIX] Seluruh operasi swap dibungkus dalam transaction + lockForUpdate
        return DB::transaction(function () use ($request, $user) {
            $jadwalAsal = Jadwal::lockForUpdate()->findOrFail($request->jadwal_asal_id);
            $jadwalTujuan = Jadwal::lockForUpdate()->findOrFail($request->jadwal_tujuan_id);

            // Security check for admin_unit
            if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
                if ($jadwalAsal->unit_sekolah_id !== $user->unit_sekolah_id || $jadwalTujuan->unit_sekolah_id !== $user->unit_sekolah_id) {
                    abort(403, 'Akses ditolak. Tidak bisa menukar lintas unit tanpa akses Superadmin.');
                }
            }

            // Cek Bentrok untuk Pegawai Asal di Jadwal Tujuan
            $conflictAsal = Jadwal::where('pegawai_id', $jadwalAsal->pegawai_id)
                ->where('hari', $jadwalTujuan->hari)
                ->where('id', '!=', $jadwalAsal->id)
                ->where(function ($query) use ($jadwalTujuan) {
                    $query->where('jam_mulai', '<', $jadwalTujuan->jam_selesai)
                        ->where('jam_selesai', '>', $jadwalTujuan->jam_mulai);
                })->exists();

            if ($conflictAsal) {
                return back()->withErrors(['conflict' => 'Pertukaran gagal! Pegawai Asal memiliki jadwal yang bentrok dengan jadwal tujuan.']);
            }

            // Cek Bentrok untuk Pegawai Tujuan di Jadwal Asal
            $conflictTujuan = Jadwal::where('pegawai_id', $jadwalTujuan->pegawai_id)
                ->where('hari', $jadwalAsal->hari)
                ->where('id', '!=', $jadwalTujuan->id)
                ->where(function ($query) use ($jadwalAsal) {
                    $query->where('jam_mulai', '<', $jadwalAsal->jam_selesai)
                        ->where('jam_selesai', '>', $jadwalAsal->jam_mulai);
                })->exists();

            if ($conflictTujuan) {
                return back()->withErrors(['conflict' => 'Pertukaran gagal! Pegawai Tujuan memiliki jadwal yang bentrok dengan jadwal asal.']);
            }

            // Cek batas jam mengajar
            if ($jadwalAsal->jenis_jadwal === 'mengajar') {
                $exceeded = $this->exceedsWeeklyHourLimit($jadwalTujuan->pegawai_id, $jadwalTujuan->unit_sekolah_id, $jadwalAsal->jam_mulai, $jadwalAsal->jam_selesai, $jadwalTujuan->id);
                if ($exceeded) {
                    return back()->withErrors(['conflict' => 'Pertukaran gagal! '.$exceeded]);
                }
            }
            if ($jadwalTujuan->jenis_jadwal === 'mengajar') {
                $exceeded = $this->exceedsWeeklyHourLimit($jadwalAsal->pegawai_id, $jadwalAsal->unit_sekolah_id, $jadwalTujuan->jam_mulai, $jadwalTujuan->jam_selesai, $jadwalAsal->id);
                if ($exceeded) {
                    return back()->withErrors(['conflict' => 'Pertukaran gagal! '.$exceeded]);
                }
            }

            // Lakukan penukaran (Hanya tukar pegawai_id) — sekarang aman dalam transaction
            $tempPegawaiId = $jadwalAsal->pegawai_id;
            $jadwalAsal->update(['pegawai_id' => $jadwalTujuan->pegawai_id]);
            $jadwalTujuan->update(['pegawai_id' => $tempPegawaiId]);

            $this->clearJadwalCache($jadwalAsal->pegawai_id);
            $this->clearJadwalCache($jadwalTujuan->pegawai_id);

            return redirect()->route('jadwal.index')->with('message', 'Pertukaran jadwal berhasil dilakukan!');
        });
    }

    /**
     * Kandidat tukar jadwal: pegawai aktif + jadwal per unit TANPA filter
     * search/jenis/kelas halaman. Dipakai modal swap (langkah 2 & 3) yang
     * tidak boleh ikut terfilter seperti matriks.
     */
    public function swapCandidates(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $validated = $request->validate([
            'unit_sekolah_id' => 'nullable|integer|exists:unit_sekolah,id',
        ]);

        // admin_unit dipaksa unit sendiri (pola sama dgn index/store/swap).
        $unitId = ($user->unit_sekolah_id && ! $user->can('view_all_units'))
            ? (int) $user->unit_sekolah_id
            : ($validated['unit_sekolah_id'] ?? null);

        $pegawaiQuery = Pegawai::with(['units:id,singkatan'])
            ->select(['id', 'nama_lengkap'])
            ->where('status_aktif', 'aktif');
        $jadwalQuery = Jadwal::with(['pegawaiMapel.mataPelajaran:id,nama'])
            ->orderByRaw("CASE hari WHEN 'Senin' THEN 1 WHEN 'Selasa' THEN 2 WHEN 'Rabu' THEN 3 WHEN 'Kamis' THEN 4 WHEN 'Jumat' THEN 5 WHEN 'Sabtu' THEN 6 WHEN 'Minggu' THEN 7 END")
            ->orderBy('jam_mulai');

        if ($unitId) {
            $pegawaiQuery->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitId));
            $jadwalQuery->where('unit_sekolah_id', $unitId);
        }

        // Map ke array datar: hindari appends berat (foto_url, nik_masked).
        return response()->json([
            'pegawais' => $pegawaiQuery->orderBy('nama_lengkap')->get()->map(fn ($p) => [
                'id' => $p->id,
                'nama_lengkap' => $p->nama_lengkap,
                'unit_ids' => $p->units->pluck('id')->values(),
            ])->values(),
            'jadwals' => $jadwalQuery->get([
                'id', 'pegawai_id', 'unit_sekolah_id', 'hari',
                'jam_mulai', 'jam_selesai', 'jenis_jadwal', 'kelas_label', 'pegawai_mapel_id',
            ])->map(fn ($j) => [
                'id' => $j->id,
                'pegawai_id' => $j->pegawai_id,
                'unit_sekolah_id' => $j->unit_sekolah_id,
                'hari' => $j->hari,
                'jam_mulai' => $j->jam_mulai,
                'jam_selesai' => $j->jam_selesai,
                'jenis_jadwal' => $j->jenis_jadwal,
                'kelas_label' => $j->kelas_label,
                'mapel_nama' => $j->pegawaiMapel?->mataPelajaran?->nama,
            ])->values(),
        ]);
    }

    /**
     * Tukar seharian: semua jadwal pegawai A ↔ B pada hari terpilih (unit sama)
     * dalam satu transaksi atomik. All-or-nothing — satu pasangan gagal, semua batal.
     */
    public function swapHari(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $validated = $request->validate([
            'pegawai_a_id' => 'required|exists:pegawai,id',
            'pegawai_b_id' => 'required|exists:pegawai,id|different:pegawai_a_id',
            'hari' => 'required|array|min:1',
            'hari.*' => 'required|in:Senin,Selasa,Rabu,Kamis,Jumat,Sabtu,Minggu|distinct',
            'unit_sekolah_id' => 'required|exists:unit_sekolah,id',
        ]);

        $unitId = ($user->unit_sekolah_id && ! $user->can('view_all_units'))
            ? (int) $user->unit_sekolah_id
            : (int) $validated['unit_sekolah_id'];
        foreach (['pegawai_a_id', 'pegawai_b_id'] as $key) {
            if (! $this->pegawaiBelongsToUnit($validated[$key], $unitId)) {
                abort(403, 'Pegawai tidak terdaftar di unit ini.');
            }
        }

        return DB::transaction(function () use ($validated, $unitId) {
            $a = (int) $validated['pegawai_a_id'];
            $b = (int) $validated['pegawai_b_id'];

            // Kunci semua row terlibat urut id (anti-deadlock).
            $ids = Jadwal::where(function ($q) use ($a, $b) {
                $q->where('pegawai_id', $a)->orWhere('pegawai_id', $b);
            })->whereIn('hari', $validated['hari'])
                ->where('unit_sekolah_id', $unitId)
                ->pluck('id')->sort()->values();
            $rows = Jadwal::whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get();
            $byPegHari = $rows->groupBy(fn ($j) => $j->pegawai_id.'|'.$j->hari);
            $swapIds = $ids->all();

            $unit = UnitSekolah::find($unitId);
            $total = 0;
            foreach ($validated['hari'] as $hari) {
                $rowsA = $byPegHari->get($a.'|'.$hari, collect());
                $rowsB = $byPegHari->get($b.'|'.$hari, collect());
                if ($rowsA->isEmpty() || $rowsB->isEmpty()) {
                    throw ValidationException::withMessages(['conflict' => "Hari {$hari}: salah satu pihak tidak punya jadwal di unit ini."]);
                }

                // Tiap row pindahan dicek vs row penerima yang TIDAK ikut pindah (unit mana pun, hari sama).
                foreach ([[$rowsA, $b], [$rowsB, $a]] as [$incoming, $recipient]) {
                    $staying = Jadwal::where('pegawai_id', $recipient)
                        ->where('hari', $hari)
                        ->whereNotIn('id', $swapIds)
                        ->get();
                    foreach ($incoming as $r) {
                        $bentrok = $staying->first(fn ($s) => $s->jam_mulai < $r->jam_selesai && $s->jam_selesai > $r->jam_mulai);
                        if ($bentrok) {
                            throw ValidationException::withMessages(['conflict' => "Hari {$hari}: bentrok dengan jadwal {$bentrok->jam_mulai}-{$bentrok->jam_selesai} yang tidak ikut ditukar."]);
                        }
                    }
                }

                // Batas jam mengajar mingguan: existing (di luar set pindah) + incoming.
                if ($unit?->max_jam_minggu) {
                    foreach ([[$a, $rowsA, $rowsB], [$b, $rowsB, $rowsA]] as [$peg, $out, $in]) {
                        $exist = Jadwal::where('pegawai_id', $peg)
                            ->where('jenis_jadwal', 'mengajar')
                            ->whereNotIn('id', $out->pluck('id')->all())
                            ->get()
                            ->sum(fn ($j) => $this->minutesBetween($j->jam_mulai, $j->jam_selesai));
                        $masuk = $in->where('jenis_jadwal', 'mengajar')
                            ->sum(fn ($j) => $this->minutesBetween($j->jam_mulai, $j->jam_selesai));
                        if ($exist + $masuk > $unit->max_jam_minggu * 60) {
                            throw ValidationException::withMessages(['conflict' => "Hari {$hari}: total jam mengajar/minggu penerima melebihi batas {$unit->max_jam_minggu} jam."]);
                        }
                    }
                }

                // Instance update (bukan mass query) supaya updated_at ikut terbarui.
                foreach ($rowsA as $r) {
                    $r->update(['pegawai_id' => $b]);
                }
                foreach ($rowsB as $r) {
                    $r->update(['pegawai_id' => $a]);
                }
                $total += $rowsA->count() + $rowsB->count();
            }

            $this->clearJadwalCache($a);
            $this->clearJadwalCache($b);

            return redirect()->route('jadwal.index')->with('message', "Tukar seharian berhasil ({$total} jadwal).");
        });
    }

    /**
     * Tukar multi-pasangan dalam 1 klik: loop validasi+tukar isi swap() per
     * pasangan dalam transaksi yang sama (all-or-nothing, bernomor).
     */
    public function swapBulk(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $validated = $request->validate([
            'pairs' => 'required|array|min:1|max:20',
            'pairs.*.jadwal_asal_id' => 'required|exists:jadwal,id',
            'pairs.*.jadwal_tujuan_id' => 'required|exists:jadwal,id|different:pairs.*.jadwal_asal_id',
        ]);

        $ids = collect($validated['pairs'])
            ->flatMap(fn ($p) => [$p['jadwal_asal_id'], $p['jadwal_tujuan_id']]);
        if ($ids->unique()->count() !== $ids->count()) {
            return back()->withErrors(['conflict' => 'Satu jadwal hanya boleh muncul di satu pasangan.']);
        }

        return DB::transaction(function () use ($validated, $user, $ids) {
            $rows = Jadwal::whereIn('id', $ids->sort()->values())->orderBy('id')
                ->lockForUpdate()->get()->keyBy('id');
            if ($rows->count() !== $ids->unique()->count()) {
                abort(404);
            }
            if ($user->unit_sekolah_id && ! $user->can('view_all_units')
                && $rows->contains(fn ($j) => $j->unit_sekolah_id !== $user->unit_sekolah_id)) {
                abort(403, 'Akses ditolak. Tidak bisa menukar lintas unit tanpa akses Superadmin.');
            }

            $touched = collect();
            foreach (array_values($validated['pairs']) as $i => $pair) {
                $no = $i + 1;
                $jadwalAsal = $rows[$pair['jadwal_asal_id']];
                $jadwalTujuan = $rows[$pair['jadwal_tujuan_id']];

                if ($jadwalAsal->pegawai_id === $jadwalTujuan->pegawai_id) {
                    throw ValidationException::withMessages(['conflict' => "Pasangan #{$no} gagal! Kedua jadwal milik pegawai yang sama."]);
                }

                // Cek bentrok — query baca state transaksi terkini (hasil pasangan sebelumnya).
                $conflictAsal = Jadwal::where('pegawai_id', $jadwalAsal->pegawai_id)
                    ->where('hari', $jadwalTujuan->hari)
                    ->where('id', '!=', $jadwalAsal->id)
                    ->where(fn ($q) => $q->where('jam_mulai', '<', $jadwalTujuan->jam_selesai)
                        ->where('jam_selesai', '>', $jadwalTujuan->jam_mulai))
                    ->exists();
                if ($conflictAsal) {
                    throw ValidationException::withMessages(['conflict' => "Pasangan #{$no} gagal! Pegawai asal bentrok dengan jadwal tujuan."]);
                }

                $conflictTujuan = Jadwal::where('pegawai_id', $jadwalTujuan->pegawai_id)
                    ->where('hari', $jadwalAsal->hari)
                    ->where('id', '!=', $jadwalTujuan->id)
                    ->where(fn ($q) => $q->where('jam_mulai', '<', $jadwalAsal->jam_selesai)
                        ->where('jam_selesai', '>', $jadwalAsal->jam_mulai))
                    ->exists();
                if ($conflictTujuan) {
                    throw ValidationException::withMessages(['conflict' => "Pasangan #{$no} gagal! Pegawai tujuan bentrok dengan jadwal asal."]);
                }

                if ($jadwalAsal->jenis_jadwal === 'mengajar') {
                    $exceeded = $this->exceedsWeeklyHourLimit($jadwalTujuan->pegawai_id, $jadwalTujuan->unit_sekolah_id, $jadwalAsal->jam_mulai, $jadwalAsal->jam_selesai, $jadwalTujuan->id);
                    if ($exceeded) {
                        throw ValidationException::withMessages(['conflict' => "Pasangan #{$no} gagal! {$exceeded}"]);
                    }
                }
                if ($jadwalTujuan->jenis_jadwal === 'mengajar') {
                    $exceeded = $this->exceedsWeeklyHourLimit($jadwalAsal->pegawai_id, $jadwalAsal->unit_sekolah_id, $jadwalTujuan->jam_mulai, $jadwalTujuan->jam_selesai, $jadwalAsal->id);
                    if ($exceeded) {
                        throw ValidationException::withMessages(['conflict' => "Pasangan #{$no} gagal! {$exceeded}"]);
                    }
                }

                $tempPegawaiId = $jadwalAsal->pegawai_id;
                $jadwalAsal->update(['pegawai_id' => $jadwalTujuan->pegawai_id]);
                $jadwalTujuan->update(['pegawai_id' => $tempPegawaiId]);
                $touched->push($jadwalAsal->pegawai_id, $jadwalTujuan->pegawai_id);
            }

            $touched->unique()->each(fn ($pid) => $this->clearJadwalCache($pid));

            return redirect()->route('jadwal.index')->with('message', count($validated['pairs']).' pasangan jadwal berhasil ditukar!');
        });
    }

    /**
     * Tukar slot waktu: pemilik + mapel + kelas tetap, yang bertukar hanya
     * hari/jam_mulai/jam_selesai antar 2 jadwal. Satu unit wajib; satu
     * pemilik = rearrange valid. Semua gagal → throw (rollback atomik).
     */
    public function swapSlot(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $validated = $request->validate([
            'jadwal_a_id' => 'required|exists:jadwal,id',
            'jadwal_b_id' => 'required|exists:jadwal,id|different:jadwal_a_id',
        ]);

        return DB::transaction(function () use ($validated, $user) {
            $rows = Jadwal::whereIn('id', [$validated['jadwal_a_id'], $validated['jadwal_b_id']])
                ->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            if ($rows->count() !== 2) {
                abort(404);
            }
            $x = $rows[$validated['jadwal_a_id']];
            $y = $rows[$validated['jadwal_b_id']];

            if ($x->unit_sekolah_id !== $y->unit_sekolah_id) {
                throw ValidationException::withMessages(['conflict' => 'Tukar slot hanya bisa dalam satu unit yang sama.']);
            }
            if ($user->unit_sekolah_id && ! $user->can('view_all_units') && $x->unit_sekolah_id !== $user->unit_sekolah_id) {
                abort(403, 'Akses ditolak. Tidak bisa menukar lintas unit tanpa akses Superadmin.');
            }
            if ($x->hari === $y->hari && $x->jam_mulai === $y->jam_mulai && $x->jam_selesai === $y->jam_selesai) {
                throw ValidationException::withMessages(['conflict' => 'Kedua jadwal sudah berada di slot waktu yang sama.']);
            }

            // Bentrok: slot baru masing-masing (= slot lawan) vs jadwal lain miliknya sendiri.
            $conflictX = Jadwal::where('pegawai_id', $x->pegawai_id)
                ->where('hari', $y->hari)
                ->where('id', '!=', $x->id)
                ->where(fn ($q) => $q->where('jam_mulai', '<', $y->jam_selesai)
                    ->where('jam_selesai', '>', $y->jam_mulai))
                ->exists();
            if ($conflictX) {
                throw ValidationException::withMessages(['conflict' => 'Tukar slot gagal! Jadwal milik pegawai A bentrok dengan slot tujuan.']);
            }

            $conflictY = Jadwal::where('pegawai_id', $y->pegawai_id)
                ->where('hari', $x->hari)
                ->where('id', '!=', $y->id)
                ->where(fn ($q) => $q->where('jam_mulai', '<', $x->jam_selesai)
                    ->where('jam_selesai', '>', $x->jam_mulai))
                ->exists();
            if ($conflictY) {
                throw ValidationException::withMessages(['conflict' => 'Tukar slot gagal! Jadwal milik pegawai B bentrok dengan slot tujuan.']);
            }

            // Batas jam mengajar mingguan (durasi slot bisa beda) — per sisi, jenis masing-masing baris.
            if ($x->jenis_jadwal === 'mengajar') {
                $exceeded = $this->exceedsWeeklyHourLimit($x->pegawai_id, $x->unit_sekolah_id, $y->jam_mulai, $y->jam_selesai, $x->id);
                if ($exceeded) {
                    throw ValidationException::withMessages(['conflict' => 'Tukar slot gagal! '.$exceeded]);
                }
            }
            if ($y->jenis_jadwal === 'mengajar') {
                $exceeded = $this->exceedsWeeklyHourLimit($y->pegawai_id, $y->unit_sekolah_id, $x->jam_mulai, $x->jam_selesai, $y->id);
                if ($exceeded) {
                    throw ValidationException::withMessages(['conflict' => 'Tukar slot gagal! '.$exceeded]);
                }
            }

            $slotX = ['hari' => $x->hari, 'jam_mulai' => $x->jam_mulai, 'jam_selesai' => $x->jam_selesai];
            $x->update(['hari' => $y->hari, 'jam_mulai' => $y->jam_mulai, 'jam_selesai' => $y->jam_selesai]);
            $y->update($slotX);

            $this->clearJadwalCache($x->pegawai_id);
            $this->clearJadwalCache($y->pegawai_id);

            return redirect()->route('jadwal.index')->with('message', 'Slot waktu berhasil ditukar!');
        });
    }

    public function destroy(string $id)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $jadwal = Jadwal::findOrFail($id);

        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && $jadwal->unit_sekolah_id !== $user->unit_sekolah_id) {
            abort(403, 'Akses ditolak.');
        }

        // Riwayat tetap lengkap: baris presensi auto (tanpa jam_masuk) yang
        // kehilangan induknya dicap asal jadwalnya sebelum FK nullOnDelete.
        // Baris berisi jam_masuk sudah lengkap (waktu tercatat) — tak disentuh.
        $cap = sprintf(
            '[Jadwal dihapus: %s %s-%s]',
            $jadwal->jenis_jadwal,
            substr((string) $jadwal->jam_mulai, 0, 5),
            substr((string) $jadwal->jam_selesai, 0, 5)
        );
        $orphans = Presensi::where('jadwal_id', $jadwal->id)->whereNull('jam_masuk')->get(['id', 'keterangan']);
        foreach ($orphans as $row) {
            if ($row->keterangan && str_contains($row->keterangan, '[Jadwal dihapus:')) {
                continue;
            }
            $row->keterangan = trim(($row->keterangan ? $row->keterangan.' ' : '').$cap);
            $row->save();
        }

        $jadwal->delete();
        $this->clearJadwalCache($jadwal->pegawai_id);

        return redirect()->route('jadwal.index')->with('message', 'Jadwal berhasil dihapus.');
    }

    /**
     * Pengawas UAS wajib terikat pekan ujian unit yang sama dan punya ruang.
     * Jenis lain tidak boleh membawa pekan_ujian_id agar tidak ikut dorman.
     */
    private function assertPengawasPeriod(array &$validated): void
    {
        if ($validated['jenis_jadwal'] !== 'pengawas_ujian') {
            $validated['pekan_ujian_id'] = null;

            return;
        }

        $pekan = PekanUjian::find($validated['pekan_ujian_id'] ?? null);
        if (! $pekan || $pekan->jenis_kegiatan !== 'uas' || (int) $pekan->unit_sekolah_id !== (int) $validated['unit_sekolah_id']) {
            throw ValidationException::withMessages([
                'pekan_ujian_id' => 'Pekan UAS wajib dipilih dan harus milik unit yang sama.',
            ]);
        }

        if (empty($validated['kelas_label'])) {
            throw ValidationException::withMessages([
                'kelas_label' => 'Ruang pengawas wajib diisi.',
            ]);
        }
    }

    /**
     * Resolve pegawai_mapel_id from validated jadwal data.
     * findOrCreate with lockForUpdate inside transaction for race condition safety.
     * Returns null for non-mengajar types.
     */
    private function resolvePegawaiMapelId(array $validated): ?int
    {
        if ($validated['jenis_jadwal'] !== 'mengajar' || empty($validated['mata_pelajaran_id'])) {
            return null;
        }

        $row = DB::table('pegawai_mapel')
            ->where('pegawai_id', $validated['pegawai_id'])
            ->where('mata_pelajaran_id', $validated['mata_pelajaran_id'])
            ->where('unit_sekolah_id', $validated['unit_sekolah_id'])
            ->first();

        if ($row) {
            return (int) $row->id;
        }

        return (int) DB::table('pegawai_mapel')->insertGetId([
            'pegawai_id' => $validated['pegawai_id'],
            'mata_pelajaran_id' => $validated['mata_pelajaran_id'],
            'unit_sekolah_id' => $validated['unit_sekolah_id'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * Pasangan jenis jadwal yang overlap-nya DILARANG. Piket = tugas jaga
     * yang berjalan berdampingan dengan mengajar, jadi pasangan
     * (piket, mengajar) boleh overlap. Pasangan lain tetap bentrok.
     */
    private function bentrokDilarang(string $jenisA, string $jenisB): bool
    {
        $pasangan = [$jenisA, $jenisB];
        sort($pasangan);

        // Piket berjalan berdampingan dengan mengajar. Pengawas UAS juga
        // dibolehkan overlap karena baris mengajar dorman di periode UAS.
        return ! in_array($pasangan, [
            ['mengajar', 'piket'],
            ['mengajar', 'pengawas_ujian'],
        ], true);
    }

    private function pegawaiBelongsToUnit(int $pegawaiId, int $unitId): bool
    {
        return Pegawai::where('id', $pegawaiId)
            ->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitId))
            ->exists();
    }

    private function minutesBetween(string $jamMulai, string $jamSelesai): int
    {
        [$h1, $m1] = array_pad(explode(':', $jamMulai), 2, 0);
        [$h2, $m2] = array_pad(explode(':', $jamSelesai), 2, 0);

        return max(0, ((int) $h2 * 60 + (int) $m2) - ((int) $h1 * 60 + (int) $m1));
    }

    private function exceedsWeeklyHourLimit(int $pegawaiId, int $unitId, string $jamMulai, string $jamSelesai, ?int $excludeJadwalId = null): ?string
    {
        $unit = UnitSekolah::find($unitId);
        if (! $unit || ! $unit->max_jam_minggu) {
            return null;
        }

        $query = Jadwal::where('pegawai_id', $pegawaiId)
            ->where('jenis_jadwal', 'mengajar');
        if ($excludeJadwalId) {
            $query->where('id', '!=', $excludeJadwalId);
        }

        $existingMinutes = $query->get()->sum(fn ($j) => $this->minutesBetween($j->jam_mulai, $j->jam_selesai));

        $maxMinutes = $unit->max_jam_minggu * 60;

        if (($existingMinutes + $this->minutesBetween($jamMulai, $jamSelesai)) > $maxMinutes) {
            $sisa = $maxMinutes - $existingMinutes;

            return 'Total jam mengajar/minggu melebihi batas '.$unit->max_jam_minggu.' jam. Sisa: '.max(0, $sisa).' menit.';
        }

        return null;
    }

    private function exceedsWeeklyHourLimitBatch(int $pegawaiId, int $unitId, string $jamMulai, string $jamSelesai, int $jumlahHari): ?string
    {
        $unit = UnitSekolah::find($unitId);
        if (! $unit || ! $unit->max_jam_minggu) {
            return null;
        }

        $existingMinutes = Jadwal::where('pegawai_id', $pegawaiId)
            ->where('jenis_jadwal', 'mengajar')
            ->get()
            ->sum(fn ($j) => $this->minutesBetween($j->jam_mulai, $j->jam_selesai));

        $maxMinutes = $unit->max_jam_minggu * 60;
        $proposedMinutes = $this->minutesBetween($jamMulai, $jamSelesai) * $jumlahHari;

        if (($existingMinutes + $proposedMinutes) > $maxMinutes) {
            $sisa = $maxMinutes - $existingMinutes;

            return 'Total jam mengajar/minggu melebihi batas '.$unit->max_jam_minggu.' jam. Sisa: '.max(0, $sisa).' menit.';
        }

        return null;
    }

    private function clearJadwalCache(int $pegawaiId): void
    {
        Cache::forget(Jadwal::CACHE_PREFIX.$pegawaiId);
        Cache::forget(Jadwal::CACHE_PREFIX.$pegawaiId.'.uas-duty-v2');
        foreach (['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] as $hari) {
            Cache::forget(Jadwal::CACHE_PREFIX.$pegawaiId.'.'.$hari);
            Cache::forget(Jadwal::CACHE_PREFIX.$pegawaiId.'.'.$hari.'.uas-duty-v2');
        }
    }

    public function kelasByUnit(Request $request)
    {
        $request->validate(['q' => 'required|string|max:255']);
        $base = rtrim((string) config('keuangan.url'), '/');
        $key = (string) config('keuangan.key');
        if ($base === '' || $key === '' || $key === 'change-me-in-production') {
            return response()->json(['success' => false, 'kelas' => []]);
        }
        try {
            $response = Http::acceptJson()
                ->withHeaders(['x-internal-key' => $key])
                ->connectTimeout(2)
                ->timeout(5)
                ->get($base.'/api/integration/kelas-by-unit', ['unit' => $request->q]);
        } catch (ConnectionException) {
            return response()->json(['success' => false, 'kelas' => []]);
        }

        return response()->json($response->json() ?: ['success' => false, 'kelas' => []]);
    }

    // ──────────────────────────────────────────
    //  PDF Export
    // ──────────────────────────────────────────

    public function exportPdf(Request $request)
    {
        $user = auth()->user();
        $isAdmin = $user && ($user->can('view_jadwal') || $user->can('manage_jadwal'));

        $query = Jadwal::with(['pegawai:id,nama_lengkap', 'unitSekolah:id,nama,singkatan', 'pegawaiMapel.mataPelajaran:id,nama']);

        // Unit cetak = unit efektif user (kepsek: seluruh unitnya).
        $unitId = $this->resolveUnitId($user);
        if ($unitId === null && $request->filled('unit_sekolah_id')) {
            $unitId = (int) $request->unit_sekolah_id;
        }
        $isKepsek = $this->isKepsek($user);

        if ($this->isPimpinanReadOnly($user)) {
            if ($isKepsek) {
                $unitId ? $query->where('unit_sekolah_id', $unitId) : $query->whereRaw('1 = 0');
            } else {
                $this->scopePimpinanBawahan($query, $user);
            }
        } elseif (! $isAdmin) {
            $pegawai = Pegawai::where('user_id', auth()->id())->first();
            $query->where('pegawai_id', $pegawai?->id ?? -1);
        } elseif ($unitId) {
            $query->where('unit_sekolah_id', $unitId);
        }

        if ($request->filled('kelas_label')) {
            $query->where('kelas_label', $request->kelas_label);
        }

        $search = trim((string) $request->input('search', ''));
        if ($search !== '') {
            $query->whereHas('pegawai', fn ($q) => $q->where('nama_lengkap', 'like', "%{$search}%"));
        }

        $jenis = $request->input('jenis_filter');
        if ($jenis === '' || $jenis === null) {
            $jenis = $isKepsek ? 'semua' : 'pendidik';
        }
        if ($jenis === 'pendidik') {
            $query->whereHas('pegawai.jabatans', fn ($q) => $q->where('is_guru', true));
        } elseif ($jenis === 'kependidikan') {
            $query->whereHas('pegawai', fn ($q) => $q->whereDoesntHave('jabatans', fn ($q2) => $q2->where('is_guru', true)));
        }

        $jadwals = $query->orderByRaw("CASE hari WHEN 'Senin' THEN 1 WHEN 'Selasa' THEN 2 WHEN 'Rabu' THEN 3 WHEN 'Kamis' THEN 4 WHEN 'Jumat' THEN 5 WHEN 'Sabtu' THEN 6 WHEN 'Minggu' THEN 7 END")
            ->orderBy('jam_mulai')
            ->get();

        $unitObj = $unitId ? UnitSekolah::find($unitId) : null;
        $unitName = $unitObj?->nama ?? 'Semua Unit';
        $durasiJp = (int) ($unitObj?->durasi_jp ?? 45) ?: 45;

        // Hari mengikuti setelan unit (Sabtu/Minggu bila aktif), fallback Senin-Jumat.
        $DAYS = Pegawai::hariKerjaUnit($unitObj);
        $matrix = [];        // [hari][kelas][jam_mulai] => daftar sel (mapel + guru)
        $kelasSet = [];      // kelas_label yang benar-benar punya jadwal
        $slotMap = [];       // jam_mulai => ['mulai' => .., 'selesai' => ..]
        $piketPerHari = [];
        $guruMapel = [];     // pegawai_id => ['nama' => .., 'mapel' => [nama => true]]

        foreach ($jadwals as $j) {
            $hari = $j->hari;
            if (! in_array($hari, $DAYS, true)) {
                continue;
            }

            $guru = $j->pegawai->nama_lengkap ?? '-';
            $mapel = $j->pegawaiMapel->mataPelajaran->nama ?? null;
            $jamMulai = substr((string) $j->jam_mulai, 0, 5);
            $jamSelesai = substr((string) $j->jam_selesai, 0, 5);

            if ($j->jenis_jadwal === 'piket') {
                $piketPerHari[$hari][] = [
                    'nama' => $guru,
                    'tugas' => $j->kelas_label ?: 'Piket',
                    'jam' => "{$jamMulai}-{$jamSelesai}",
                ];

                continue;
            }

            if ($j->jenis_jadwal === 'mengajar' && $mapel) {
                $guruMapel[$j->pegawai_id]['nama'] = $guru;
                $guruMapel[$j->pegawai_id]['mapel'][$mapel] = true;
            }

            // Kegiatan tanpa kelas (upacara/ekskul) tidak dirender, sesuai kontrak cetak.
            if (! $j->kelas_label) {
                continue;
            }

            $matrix[$hari][$j->kelas_label][$jamMulai][] = [
                'mapel' => $mapel ?? ucfirst(str_replace('_', ' ', (string) $j->jenis_jadwal)),
                'guru' => $guru,
            ];
            $kelasSet[$j->kelas_label] = true;
            $slotMap[$jamMulai] = [
                'mulai' => $jamMulai,
                'selesai' => max($slotMap[$jamMulai]['selesai'] ?? '', $jamSelesai),
            ];
        }

        // Kelas dikelompokkan per token jurusan bila label memuatnya (mis. "X RPL 1").
        $kelasList = collect(array_keys($kelasSet))->sort()->values()->all();
        $gradeTokens = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
        $kelasGroups = [];
        foreach ($kelasList as $kelas) {
            $program = null;
            foreach (preg_split('/[\s\-–]+/u', trim((string) $kelas)) as $token) {
                if (preg_match('/^[A-Z]{2,5}$/', $token) && ! in_array($token, $gradeTokens, true)) {
                    $program = $token;

                    break;
                }
            }
            $kelasGroups[$program ?? 'KELAS'][] = $kelas;
        }
        ksort($kelasGroups);
        $kelasList = collect($kelasGroups)->flatten()->all();

        // Baris JP dari jam mulai nyata + baris istirahat dari celah >= durasi JP unit.
        ksort($slotMap);
        $rowsTimeline = [];
        $jpNo = 0;
        $prevSelesai = null;
        foreach ($slotMap as $slot) {
            if ($prevSelesai !== null) {
                $gap = $this->timeToMinutes($slot['mulai']) - $this->timeToMinutes($prevSelesai);
                if ($gap >= $durasiJp) {
                    $rowsTimeline[] = [
                        'type' => 'istirahat',
                        'mulai' => $prevSelesai,
                        'selesai' => $slot['mulai'],
                    ];
                }
            }

            $jpNo++;
            $rowsTimeline[] = [
                'type' => 'jp',
                'jp' => $jpNo,
                'mulai' => $slot['mulai'],
                'selesai' => $slot['selesai'],
            ];
            $prevSelesai = $slot['selesai'];
        }

        // Daftar guru + mapel: dari jadwal unit, fallback pivot pegawai_mapel.
        $daftarGuru = [];
        foreach ($guruMapel as $row) {
            $daftarGuru[] = ['nama' => $row['nama'], 'mapel' => implode(', ', array_keys($row['mapel']))];
        }

        if ($unitId) {
            $pegawaiUnit = Pegawai::with(['mapels' => fn ($q) => $q->wherePivot('unit_sekolah_id', $unitId)])
                ->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitId))
                ->where('status_aktif', 'aktif')
                ->whereNotIn('id', array_keys($guruMapel));

            if ($jenis === 'pendidik') {
                $pegawaiUnit->whereHas('jabatans', fn ($q) => $q->where('is_guru', true));
            } elseif ($jenis === 'kependidikan') {
                $pegawaiUnit->whereDoesntHave('jabatans', fn ($q) => $q->where('is_guru', true));
            }

            foreach ($pegawaiUnit->get(['id', 'nama_lengkap']) as $pegawai) {
                $namaMapel = $pegawai->mapels->pluck('nama')->unique()->values()->all();
                if ($namaMapel === []) {
                    continue;
                }

                $daftarGuru[] = ['nama' => $pegawai->nama_lengkap, 'mapel' => implode(', ', $namaMapel)];
            }
        }

        usort($daftarGuru, fn ($a, $b) => strcasecmp($a['nama'], $b['nama']));

        $letterhead = app(LaporanPdfService::class)->kopData($unitObj?->id);
        $logoPath = $letterhead['logoPath'];
        $logoWidth = $letterhead['logoWidth'];
        $kop = $letterhead['kop'];

        // Kepala sekolah unit (untuk blok tanda tangan): pegawai berjabatan
        // "Kepala Sekolah" yang terdaftar di unit jadwal.
        $kepalaSekolah = null;
        if ($unitObj) {
            $kepalaSekolah = Pegawai::whereHas('jabatans', fn ($q) => $q->where('jabatan.nama', 'Kepala Sekolah'))
                ->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitObj->id))
                ->where('status_aktif', 'aktif')
                ->first(['id', 'nama_lengkap', 'nuptk']);
        }

        $tahunAjaran = $jadwals->first()?->tahun_ajaran ?? date('Y').'/'.(date('Y') + 1);
        $semester = $jadwals->first()?->semester ?? 1;

        $pdf = Pdf::loadView('exports.pdf-jadwal', compact(
            'matrix', 'kelasList', 'kelasGroups', 'DAYS', 'rowsTimeline', 'piketPerHari', 'daftarGuru',
            'logoPath', 'logoWidth', 'kop', 'unitName', 'tahunAjaran', 'semester', 'kepalaSekolah'
        ))->setPaper('a4', 'landscape');

        $safeName = preg_replace('#[/\\\\]#', '-', "Jadwal_Pelajaran_{$unitName}_{$tahunAjaran}_S{$semester}");

        return $pdf->download("{$safeName}.pdf");
    }

    // ──────────────────────────────────────────
    //  Import Jadwal from JSON
    // ──────────────────────────────────────────

    public function importPdf(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $request->validate([
            'file' => 'required|file|mimes:pdf|max:20480',
            'unit_sekolah_id' => 'required|exists:unit_sekolah,id',
            'delete_existing' => 'nullable|boolean',
        ]);

        $unitId = (int) $request->unit_sekolah_id;
        if ($user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitId = $user->unit_sekolah_id;
        }

        // Simpan PDF ke temp lalu jalankan extraction via Python.
        $pdfPath = $request->file('file')->storeAs('temp', 'jadwal_import_'.time().'.pdf');
        $fullPdfPath = Storage::path($pdfPath);
        $scriptPath = base_path('scripts/extract_jadwal.py');

        if (! file_exists($scriptPath)) {
            Storage::delete($pdfPath);

            return back()->withErrors(['file' => 'Script ekstraksi tidak ditemukan.']);
        }

        // Coba python3 (Linux), fallback python (Windows).
        $cmd = sprintf('python3 %s %s', escapeshellarg($scriptPath), escapeshellarg($fullPdfPath));
        $output = shell_exec($cmd);
        if ($output === null || $output === '') {
            $cmd = sprintf('python %s %s', escapeshellarg($scriptPath), escapeshellarg($fullPdfPath));
            $output = shell_exec($cmd);
        }
        Storage::delete($pdfPath);

        if ($output === null || $output === '') {
            return back()->withErrors(['file' => 'Gagal menjalankan script ekstraksi. Pastikan Python terinstal di server.']);
        }

        $data = json_decode($output, true);
        if (! $data || ! isset($data['jadwal'])) {
            return back()->withErrors(['file' => 'PDF tidak dapat diproses. Pastikan format PDF sesuai jadwal pelajaran.']);
        }

        $tahunAjaran = $data['tahun_ajaran'] ?? '2026/2027';
        $semester = $data['semester'] ?? 1;
        $entries = $data['jadwal'];

        $pegawaiByName = Pegawai::select('id', 'nama_lengkap')->get()->keyBy('nama_lengkap');
        $mapelByNama = app(MataPelajaranScope::class)->availableForUnit($unitId)
            ->select('id', 'nama', 'unit_sekolah_id')->orderByRaw('unit_sekolah_id IS NOT NULL')
            ->get()->keyBy('nama');
        $pmlPairs = PegawaiMapel::select('id', 'pegawai_id', 'mata_pelajaran_id')
            ->where('unit_sekolah_id', $unitId)
            ->get()->keyBy(fn ($r) => "{$r->pegawai_id}_{$r->mata_pelajaran_id}");

        if ($request->boolean('delete_existing')) {
            Jadwal::where('unit_sekolah_id', $unitId)
                ->where('tahun_ajaran', $tahunAjaran)
                ->where('semester', $semester)
                ->delete();
        }

        $created = 0;
        $skipped = 0;
        $failures = [];

        DB::transaction(function () use ($entries, $unitId, $tahunAjaran, $semester, $pegawaiByName, $mapelByNama, $pmlPairs, &$created, &$skipped, &$failures) {
            foreach ($entries as $idx => $entry) {
                $row = $idx + 2;

                $pegawaiId = $this->resolvePegawaiIdForImport($entry['guru'] ?? '', $pegawaiByName);
                if (! $pegawaiId) {
                    $failures[] = "Baris {$row}: Pegawai tidak ditemukan untuk '{$entry['guru']}'";

                    continue;
                }

                $mapel = $mapelByNama[$entry['mapel'] ?? ''] ?? null;
                if (! $mapel) {
                    $failures[] = "Baris {$row}: Mapel tidak ditemukan untuk '{$entry['mapel']}'";

                    continue;
                }

                $pmlKey = "{$pegawaiId}_{$mapel->id}";
                $pml = $pmlPairs[$pmlKey] ?? null;
                if (! $pml) {
                    $pml = PegawaiMapel::create([
                        'pegawai_id' => $pegawaiId,
                        'mata_pelajaran_id' => $mapel->id,
                        'unit_sekolah_id' => $unitId,
                    ]);
                    $pmlPairs[$pmlKey] = $pml;
                }

                $exists = Jadwal::where('pegawai_id', $pegawaiId)
                    ->where('kelas_label', $entry['kelas'] ?? '')
                    ->where('hari', $entry['hari'] ?? '')
                    ->where('jam_mulai', $this->normalizeTime($entry['jam_mulai'] ?? ''))
                    ->where('tahun_ajaran', $tahunAjaran)
                    ->where('semester', $semester)
                    ->exists();

                if ($exists) {
                    $skipped++;

                    continue;
                }

                Jadwal::create([
                    'pegawai_id' => $pegawaiId,
                    'unit_sekolah_id' => $unitId,
                    'kelas_label' => $entry['kelas'] ?? null,
                    'pegawai_mapel_id' => $pml->id,
                    'hari' => $entry['hari'] ?? '',
                    'jam_mulai' => $this->normalizeTime($entry['jam_mulai'] ?? ''),
                    'jam_selesai' => $this->normalizeTime($entry['jam_selesai'] ?? ''),
                    'jenis_jadwal' => 'mengajar',
                    'tahun_ajaran' => $tahunAjaran,
                    'semester' => $semester,
                ]);
                $created++;
            }
        });

        $affectedPegawai = Jadwal::where('unit_sekolah_id', $unitId)
            ->where('tahun_ajaran', $tahunAjaran)
            ->where('semester', $semester)
            ->pluck('pegawai_id')
            ->unique();
        foreach ($affectedPegawai as $pid) {
            $this->clearJadwalCache($pid);
        }

        $message = "Import selesai: {$created} jadwal dibuat, {$skipped} duplikat dilewati";
        if (count($failures) > 0) {
            $message .= ', '.count($failures).' gagal';
        }

        if (! empty($failures)) {
            if (! empty($failures)) {
                \Log::warning('Jadwal import failures', array_slice($failures, 0, 10));
                \Log::warning('Jadwal import sample entry', $entries[0] ?? []);
            }

            return back()->with('message', $message)->with('import_failures', array_slice($failures, 0, 50));
        }

        return back()->with('message', $message);
    }

    /**
     * Template Excel import jadwal (dropdown hari, jenis, guru per-unit,
     * mapel semua). Param unit opsional menentukan daftar guru & durasi JP.
     */
    public function downloadTemplate(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $unitId = $request->filled('unit_sekolah_id') ? (int) $request->unit_sekolah_id : null;

        // Admin unit dipaksa unit sendiri.
        if ($user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitId = $user->unit_sekolah_id;
        }

        $export = JadwalTemplateExport::build($unitId);

        $response = Excel::download($export, 'template_import_jadwal.xlsx');
        $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

        return $response;
    }

    /**
     * Import jadwal massal via Excel (semua unit — jalur umum karena tiap
     * unit beda format file asli). Baris gagal dilaporkan, bukan abort.
     */
    public function importExcel(Request $request)
    {
        $user = auth()->user();
        if (! $user || ! $user->can('manage_jadwal')) {
            abort(403);
        }

        $request->validate([
            'file' => 'required|mimes:xlsx,xls,csv|max:5120',
            'unit_sekolah_id' => 'required|exists:unit_sekolah,id',
            'tahun_ajaran' => 'nullable|string|max:10',
            'semester' => 'nullable|integer|in:1,2',
            'delete_existing' => 'nullable|boolean',
        ]);

        $unitId = (int) $request->unit_sekolah_id;
        if ($user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitId = $user->unit_sekolah_id;
        }

        $tahunAjaran = $request->input('tahun_ajaran') ?: null;
        $semester = $request->input('semester') ?: null;

        if ($request->boolean('delete_existing')) {
            Jadwal::where('unit_sekolah_id', $unitId)
                ->when($tahunAjaran, fn ($q) => $q->where('tahun_ajaran', $tahunAjaran))
                ->when($semester, fn ($q) => $q->where('semester', $semester))
                ->delete();
        }

        try {
            $import = new JadwalImport($unitId, $tahunAjaran, $semester);
            Excel::import($import, $request->file('file'));
        } catch (ValidationException $e) {
            $msg = $e->errors()['import'][0] ?? 'Import gagal.';
            $this->clearJadwalCacheForUnit($unitId);

            return back()->with('message', $msg);
        }

        $this->clearJadwalCacheForUnit($unitId);

        return back()->with('message', "Import selesai: {$import->getCreated()} jadwal dibuat, {$import->getSkipped()} duplikat dilewati.");
    }

    // ──────────────────────────────────────────
    //  Private helpers
    // ──────────────────────────────────────────

    private function clearJadwalCacheForUnit(int $unitId): void
    {
        Jadwal::where('unit_sekolah_id', $unitId)
            ->pluck('pegawai_id')->unique()
            ->each(fn ($pid) => $this->clearJadwalCache($pid));
    }

    /**
     * Unit efektif user: unit_sekolah_id, fallback unit primer pegawai.
     * NULL = user lintas unit (view_all_units).
     */
    private function resolveUnitId(?User $user): ?int
    {
        if (! $user || $user->can('view_all_units')) {
            return null;
        }

        return $user->unit_sekolah_id ?? $user->pegawai?->units->first()?->id;
    }

    private function timeToMinutes(string $time): int
    {
        return (int) substr($time, 0, 2) * 60 + (int) substr($time, 3, 2);
    }

    private function normalizeTime(string $time): string
    {
        $parts = explode(':', $time);
        if (count($parts) === 2) {
            return $time.':00';
        }

        return $time;
    }

    private function resolvePegawaiIdForImport(string $name, $pegawaiByName): ?int
    {
        if (isset($pegawaiByName[$name])) {
            return $pegawaiByName[$name]->id;
        }

        foreach ($pegawaiByName as $p) {
            if (stripos($p->nama_lengkap, $name) !== false || stripos($name, $p->nama_lengkap) !== false) {
                return $p->id;
            }
        }

        $clean = preg_replace('/,?\s*(S\.Pd\.?|S\.Kom\.?|S\.Ag\.?|S\.Si\.?|SE\.?|ST\.?|M\.Pd\.?|M\.Kom\.?|M\.MPd\.?|A\.Md\.Kom\.?|S\.S\.?|S\.A\.?.*)$/iu', '', trim($name));
        $clean = trim($clean);
        if ($clean !== '' && $clean !== $name) {
            foreach ($pegawaiByName as $p) {
                if (stripos($p->nama_lengkap, $clean) !== false) {
                    return $p->id;
                }
            }
        }

        return null;
    }

    private function resolveYayasanLogoPath(): ?string
    {
        $rel = config('kcd.yayasan_logo');
        if (! $rel) {
            return null;
        }

        $public = public_path($rel);
        if (file_exists($public)) {
            return $public;
        }

        $disk = config('filesystems.image_disk', 'public');
        $root = config("filesystems.disks.$disk.root");
        $path = rtrim($root, '/').'/'.ltrim($rel, '/');

        return file_exists($path) ? $path : null;
    }
}
