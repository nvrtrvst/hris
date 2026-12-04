<?php

namespace App\Http\Controllers;

use App\Constants\PegawaiConstants;
use App\Exceptions\PdfTooLargeException;
use App\Exports\PegawaiExport;
use App\Exports\PegawaiTemplateExport;
use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Imports\PegawaiImport;
use App\Models\Jabatan;
use App\Models\KomponenGaji;
use App\Models\MataPelajaran;
use App\Models\Pegawai;
use App\Models\PegawaiMapel;
use App\Models\StatusKepegawaian;
use App\Models\UnitLokasi;
use App\Models\UnitSekolah;
use App\Models\User;
use App\Services\LaporanPdfService;
use App\Services\MataPelajaranScope;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Maatwebsite\Excel\Facades\Excel;

class PegawaiController extends Controller
{
    use ScopesPimpinan;

    public function downloadTemplate()
    {
        $response = Excel::download(new PegawaiTemplateExport, 'template_pegawai.xlsx');

        // Mencegah browser memakai file template lama dari cache — dropdown baru
        // tidak akan terlihat kalau yang terunduh masih versi lama.
        $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

        return $response;
    }

    public function import(Request $request)
    {
        $this->authorizePegawaiMutation();

        $user = auth()->user();
        Log::info('Import start', ['user_id' => $user?->id, 'is_superadmin' => $user?->can('view_all_units'), 'has_file' => $request->hasFile('file'), 'unit_id' => $request->unit_sekolah_id]);

        $rules = [
            'file' => 'required|mimes:xlsx,xls,csv|max:5120',
            'default_password' => ['nullable', 'string', 'min:8'],
        ];

        if ($user && ! $user->can('view_all_units')) {
            $rules['unit_sekolah_id'] = 'required|exists:unit_sekolah,id';
        }

        $request->validate($rules);
        $unitId = ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) ? $user->unit_sekolah_id : $request->unit_sekolah_id;

        if (! $unitId && (! $user || ! $user->can('view_all_units'))) {
            throw ValidationException::withMessages(['unit_sekolah_id' => 'Pilih unit sekolah di form, atau isi kolom Unit Sekolah di template.']);
        }

        try {
            DB::transaction(function () use ($request, $unitId, $user) {
                $allowOverride = $user && $user->can('view_all_units');
                Excel::import(new PegawaiImport($unitId, $allowOverride, $request->input('default_password')), $request->file('file'));
            });

            return back()->with('message', 'Data pegawai berhasil diimport.');
        } catch (ValidationException $e) {
            $errors = $e->errors();
            Log::warning('Import validation error', ['errors' => array_map(fn ($msgs) => is_array($msgs) ? implode(', ', $msgs) : $msgs, $errors)]);

            // Import now throws pre-grouped error message in 'import' key
            $message = $errors['import'] ?? null;
            if (! $message) {
                // Fallback: group manually for edge cases
                $grouped = collect($errors)
                    ->map(fn ($msgs, $key) => [
                        'row' => (int) explode('.', $key)[0] + 2,
                        'msg' => is_array($msgs) ? reset($msgs) : $msgs,
                    ])
                    ->groupBy('msg')
                    ->map(fn ($items, $msg) => '• '.$msg.' (baris '.collect($items)->pluck('row')->unique()->implode(', ').')')
                    ->values()
                    ->implode("\n");
                $message = "Gagal import. Periksa file Anda:\n".$grouped;
            }

            return back()->withErrors(['import' => $message]);
        } catch (\Throwable $e) {
            Log::error('Import error: '.$e->getMessage(), ['trace' => $e->getTraceAsString()]);

            return back()->with('error', 'Terjadi kesalahan sistem. Silakan coba lagi nanti atau hubungi administrator.');
        }
    }

    /**
     * Query pegawai dengan semua filter index (search, unit, mapel, jabatan, jenis).
     * Dipakai index() dan export() agar hasil export selalu sama dengan yang terlihat.
     */
    private function pegawaiQuery(Request $request, array $with = ['units:id,nama', 'jabatans:id,nama', 'mapels:id,nama', 'statusRef:kode,label,is_tetap', 'lokasis:id,nama,unit_sekolah_id'], bool $applyUnitFilter = true, bool $applyFilters = true)
    {
        // Sentinel: '' = belum memilih unit, 'all' = sengaja memilih "Semua Unit".
        $unitFilter = $request->input('unit_sekolah_id');
        $semuaUnit = $unitFilter === 'all';

        $request->validate([
            'unit_sekolah_id' => $semuaUnit ? ['nullable', 'string'] : ['nullable', 'exists:unit_sekolah,id'],
            'mata_pelajaran_id' => 'nullable|exists:mata_pelajaran,id',
            'jabatan_id' => 'nullable|exists:jabatan,id',
            'jenis_filter' => 'nullable|in:pendidik,kependidikan',
        ]);

        $query = Pegawai::with($with);

        $user = auth()->user();
        if ($user && $this->isPimpinanReadOnly($user)) {
            // Role pimpinan: HANYA bawahan langsung (aturan kontrak & pengawasan).
            $userPegawaiId = $user->pegawai?->id;
            if (! $userPegawaiId) {
                $query->whereRaw('1 = 0');
            } else {
                $query->where('atasan_langsung_id', $userPegawaiId);
            }
        } elseif ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $query->whereHas('units', function ($q) use ($user) {
                $q->where('unit_sekolah.id', $user->unit_sekolah_id);
            });
        } elseif ($applyFilters && $applyUnitFilter && ! $semuaUnit && $request->filled('unit_sekolah_id')) {
            $query->whereHas('units', function ($q) use ($request) {
                $q->where('unit_sekolah.id', $request->unit_sekolah_id);
            });
        }

        if ($applyFilters && $request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('nama_lengkap', 'like', '%'.$search.'%')
                    // ?? '' utk hindari where('nik_hash', null) yang jadi IS NULL di Laravel
                    ->orWhere('nik_hash', Pegawai::nikHash($search) ?? '');
            });
        }

        if ($applyFilters && $request->filled('mata_pelajaran_id')) {
            $query->whereHas('mapels', function ($q) use ($request) {
                $q->where('mata_pelajaran.id', $request->mata_pelajaran_id);
            });
        }

        if ($applyFilters && $request->filled('jabatan_id')) {
            $query->whereHas('jabatans', function ($q) use ($request) {
                $q->where('jabatan.id', $request->jabatan_id);
            });
        }

        // Filter jenis pegawai (Dapodik-style): pendidik = punya jabatan guru,
        // kependidikan = tidak punya jabatan guru sama sekali
        if ($applyFilters && $request->jenis_filter === 'pendidik') {
            $query->whereHas('jabatans', fn ($q) => $q->where('is_guru', true));
        } elseif ($applyFilters && $request->jenis_filter === 'kependidikan') {
            $query->whereDoesntHave('jabatans', fn ($q) => $q->where('is_guru', true));
        }

        $query->orderBy('nama_lengkap', 'asc');

        return $query;
    }

    /**
     * Export data pegawai. Default mengikuti filter index; scope=all mengabaikan
     * filter tampilan, tetapi tetap dalam batas akses user.
     */
    public function export(Request $request)
    {
        [$pegawais, $columns, $withNik] = $this->exportPayload($request);

        return Excel::download(
            new PegawaiExport(
                $pegawais,
                $columns,
                $withNik,
                app(LaporanPdfService::class)->kopData()['kop'],
                'Cakupan: '.(($request->input('scope') ?? 'filtered') === 'all' ? 'Semua pegawai dalam akses pengguna' : 'Sesuai filter aktif'),
            ),
            'data_pegawai_'.now()->format('Ymd_His').'.xlsx'
        );
    }

    public function exportPdf(Request $request)
    {
        [$pegawais, $columns, $withNik, $scope] = $this->exportPayload($request);

        if ($pegawais->count() > LaporanPdfService::MAX_ROWS) {
            abort(422, 'Data terlalu banyak untuk PDF. Gunakan cakupan lebih sempit atau export ke Excel.');
        }

        $export = new PegawaiExport($pegawais, $columns, $withNik);
        $scopeLabel = $scope === 'all' ? 'Semua pegawai dalam akses pengguna' : 'Sesuai filter aktif';

        try {
            $result = app(LaporanPdfService::class)->generatePegawai(
                $export->headings(),
                $export->collection()->all(),
                $scopeLabel,
                'data_pegawai_'.now()->format('Ymd_His').'.pdf',
            );
        } catch (PdfTooLargeException $e) {
            abort(422, $e->getMessage());
        } catch (\Throwable $e) {
            Log::error('PDF pegawai gagal', [
                'message' => $e->getMessage(),
                'file' => $e->getFile().':'.$e->getLine(),
            ]);
            abort(500, 'Gagal membuat PDF.');
        }

        return response($result['content'], 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="'.$result['filename'].'"',
            'Content-Length' => strlen($result['content']),
        ]);
    }

    private function exportPayload(Request $request): array
    {
        Gate::authorize('view_pegawai');

        $validated = $request->validate([
            'scope' => 'nullable|in:filtered,all',
            'columns' => 'nullable|array|min:1',
            'columns.*' => 'string',
        ]);

        $user = auth()->user();
        $withNik = (bool) $user?->can('view_sensitive_data');
        $availableKeys = array_column(PegawaiExport::availableColumns($withNik), 'key');
        $requested = $validated['columns'] ?? PegawaiExport::defaultColumnsFor($withNik);

        $invalid = array_values(array_diff($requested, PegawaiExport::allColumnKeys()));
        if ($invalid !== []) {
            throw ValidationException::withMessages(['columns' => 'Kolom tidak dikenal: '.implode(', ', $invalid).'.']);
        }

        // UI hanya menyembunyikan kolom sensitif; otorisasi tetap di server.
        $forbidden = array_values(array_diff($requested, $availableKeys));
        if ($forbidden !== []) {
            abort(403, 'Kolom sensitif tidak diizinkan.');
        }

        $columns = array_values(array_unique($requested));
        $scope = $validated['scope'] ?? 'filtered';
        // scope=all mengabaikan filter tampilan, bukan batas akses user.
        $query = $this->pegawaiQuery(
            $request,
            ['units:id,nama', 'jabatans:id,nama', 'mapels:id,nama', 'lokasis:id,nama,unit_sekolah_id', 'atasanLangsung:id,nama_lengkap', 'user:id,email,username', 'statusRef:kode,label,is_tetap'],
            applyFilters: $scope !== 'all',
        );

        $pegawais = $query->get();
        $sensitiveColumns = array_values(array_intersect($columns, PegawaiExport::sensitiveColumnKeys()));

        if ($withNik || $sensitiveColumns !== []) {
            Log::warning('Sensitive data export', [
                'user_id' => $user?->id,
                'rows' => $pegawais->count(),
                'columns' => $columns,
                'sensitive_columns' => $sensitiveColumns,
            ]);
        }

        return [$pegawais, $columns, $withNik, $scope];
    }

    /**
     * Display a listing of the resource.
     */
    public function index(Request $request)
    {
        $query = $this->pegawaiQuery($request, ['units:id,nama', 'jabatans:id,nama', 'mapels:id,nama', 'user:id,email,username', 'statusRef:kode,label,is_tetap', 'lokasis:id,nama,unit_sekolah_id']);
        $user = auth()->user();
        $isPimpinan = $this->isPimpinanReadOnly($user);

        // Stats ringkasan mengikuti filter aktif agar kartu "Data saat ini"
        // konsisten dengan daftar pegawai yang sedang ditampilkan.
        $statsQuery = $this->pegawaiQuery($request, []);
        $agg = (clone $statsQuery)->selectRaw("COUNT(*) as total, SUM(CASE WHEN status_aktif = 'aktif' THEN 1 ELSE 0 END) as aktif")->first();
        $kontrakEnd = now()->addDays(30)->format('Y-m-d');
        $kontrakBerakhir = (clone $statsQuery)
            ->whereIn('status_kepegawaian', StatusKepegawaian::activeKodes())
            ->whereNotIn('status_kepegawaian', StatusKepegawaian::activeTetapKodes())
            ->whereNotNull('tanggal_akhir_kontrak')
            ->where('tanggal_akhir_kontrak', '<=', $kontrakEnd)
            ->count();

        $stats = [
            'total' => (int) ($agg->total ?? 0),
            'aktif' => (int) ($agg->aktif ?? 0),
            'nonaktif' => (int) ($agg->total ?? 0) - (int) ($agg->aktif ?? 0),
            'kontrak_berakhir' => (int) $kontrakBerakhir,
        ];

        // Superadmin: jangan langsung membuka seluruh pegawai yayasan — minta pilih
        // unit dulu. Filter lain (cari/jabatan/mapel/jenis) dianggap niat eksplisit,
        // jadi daftar tetap tampil walau unit belum dipilih.
        $perluPilihUnit = ! $isPimpinan
            && (bool) $user?->can('view_all_units')
            && ! $request->filled('unit_sekolah_id')
            && ! $request->filled('search')
            && ! $request->filled('jabatan_id')
            && ! $request->filled('mata_pelajaran_id')
            && ! $request->filled('jenis_filter');

        if ($perluPilihUnit) {
            $query->whereRaw('1 = 0');
        }

        $pegawais = $query->paginate(10)->withQueryString();

        // Pimpinan: filter opsi jabatan hanya jabatan yang dimiliki bawahan langsung.
        if ($isPimpinan) {
            $userPegawaiId = $user->pegawai?->id;
            $bawahanJabatanIds = $userPegawaiId
                ? Pegawai::where('atasan_langsung_id', $userPegawaiId)
                    ->where('status_aktif', 'aktif')
                    ->join('pegawai_unit', 'pegawai.id', '=', 'pegawai_unit.pegawai_id')
                    ->distinct()
                    ->pluck('pegawai_unit.jabatan_id')
                : collect();
            $jabatans = Jabatan::select('id', 'nama')->whereIn('id', $bawahanJabatanIds)->orderBy('nama')->get();
        } elseif ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            // Admin unit: jabatan & unit yang dipakai di unit ini saja
            $jabatans = Jabatan::select('id', 'nama')
                ->whereHas('pegawai', fn ($q) => $q->where('pegawai_unit.unit_sekolah_id', $user->unit_sekolah_id))
                ->orderBy('nama')->get();
        } else {
            $jabatans = Jabatan::select('id', 'nama')->orderBy('nama')->get();
        }

        $unitSekolahs = UnitSekolah::select('id', 'nama')->orderBy('nama')->get();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitSekolahs->where('id', $user->unit_sekolah_id);
        }
        $mataPelajarans = MataPelajaran::select('id', 'nama')->orderBy('nama')->get();
        $canViewSensitive = (bool) $user?->can('view_sensitive_data');

        return inertia('Pegawai/Index', [
            'pegawais' => $pegawais,
            'stats' => $stats,
            'filters' => $request->only(['search', 'unit_sekolah_id', 'mata_pelajaran_id', 'jabatan_id', 'jenis_filter']),
            'userRole' => $user->roles->first()?->name ?? 'pegawai',
            'userUnitId' => $user->unit_sekolah_id,
            'isPimpinan' => $isPimpinan,
            'perluPilihUnit' => $perluPilihUnit,
            'unitSekolahs' => $unitSekolahs,
            'mataPelajarans' => $mataPelajarans,
            'jabatans' => $jabatans,
            'exportColumns' => PegawaiExport::availableColumns($canViewSensitive),
            'defaultExportColumns' => PegawaiExport::defaultColumnsFor($canViewSensitive),
        ]);
    }

    public function create()
    {
        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitSekolahs = UnitSekolah::select('id', 'nama')->where('id', $user->unit_sekolah_id)->get();
        } else {
            $unitSekolahs = UnitSekolah::select('id', 'nama')->orderBy('nama')->get();
        }
        // Jabatan = data referensi global, selalu tampilkan semua saat create
        $jabatans = Jabatan::select('id', 'nama', 'hierarchy_level')->orderBy('nama')->get();

        return inertia('Pegawai/Create', [
            'unitSekolahs' => $unitSekolahs,
            'jabatans' => $jabatans,
            'statusKepegawaian' => StatusKepegawaian::activeOptions(),
            'pendidikanTerakhir' => PegawaiConstants::PENDIDIKAN_TERAKHIR,
        ]);
    }

    public function store(Request $request)
    {
        $this->authorizePegawaiMutation();

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $request->merge(['unit_sekolah_id' => $user->unit_sekolah_id]);
        }

        $validated = $request->validate([
            'nama_lengkap' => 'required|string|max:255',
            'email' => 'required|email|unique:users,email',
            'password' => 'nullable|string|min:8',
            'no_hp' => 'required|string|max:20',
            'unit_sekolah_id' => 'required|exists:unit_sekolah,id',
            'jabatan_id' => 'required|exists:jabatan,id',
            'role' => 'required|in:pegawai,admin_unit,pimpinan',
            'status_kepegawaian' => 'required|in:'.implode(',', StatusKepegawaian::activeKodes()),
            'atasan_langsung_id' => 'nullable|integer|exists:pegawai,id',
        ]);

        // Admin unit: atasan wajib pegawai di unitnya sendiri (anti-bypass).
        $authUser = auth()->user();
        if ($authUser && $authUser->unit_sekolah_id && ! $authUser->can('view_all_units') && ! empty($validated['atasan_langsung_id'])) {
            $atasan = Pegawai::find($validated['atasan_langsung_id']);
            if (! $atasan || ! $atasan->units->pluck('id')->contains($authUser->unit_sekolah_id)) {
                throw ValidationException::withMessages(['atasan_langsung_id' => 'Atasan harus pegawai di unit Anda.']);
            }
        }

        $isAutoGenerated = ! $request->filled('password');
        $password = $isAutoGenerated ? \Str::random(12) : $request->password;

        $user = User::create([
            'name' => $request->nama_lengkap,
            'email' => $request->email,
            'username' => $request->email,
            'password' => Hash::make($password),
            'unit_sekolah_id' => $request->unit_sekolah_id,
            'force_password_change' => $isAutoGenerated,
        ]);

        $user->syncRoles($validated['role']);

        // Auto-upgrade ke role pimpinan bila jabatan bersifat supervisor
        // dan admin tidak sengaja memilih role default `pegawai`.
        if ($validated['role'] === 'pegawai') {
            $jabatan = Jabatan::find($validated['jabatan_id']);
            if ($jabatan && $jabatan->is_supervisor) {
                $user->syncRoles('pimpinan');
            }
        }

        $pegawai = Pegawai::create([
            'user_id' => $user->id,
            'nama_lengkap' => $request->nama_lengkap,
            'no_hp' => $request->no_hp,
            'status_kepegawaian' => $request->status_kepegawaian,
            'atasan_langsung_id' => $validated['atasan_langsung_id'] ?? null,
        ]);
        $pegawai->units()->attach($request->unit_sekolah_id, ['jabatan_id' => $request->jabatan_id, 'is_primary' => true]);

        // Auto-assign atasan langsung berdasarkan jabatan
        $pegawai->load('units');
        $pegawai->autoAssignAtasan();

        $flash = $isAutoGenerated
            ? ['message' => 'Data Pegawai berhasil ditambahkan. Password: '.$password, 'generated_password' => $password]
            : ['message' => 'Data Pegawai berhasil ditambahkan.'];

        return redirect()->route('pegawai.index')->with($flash);
    }

    public function show(string $id)
    {
        // Eager-load dipersempit (kolom yang dipakai Show.jsx saja) + riwayat
        // dibatasi 30 terbaru agar payload ringan dan timeline tidak membengkak
        // seiring bertambahnya perubahan data.
        $pegawai = Pegawai::with([
            'user' => fn ($q) => $q->select('id', 'email', 'username'),
            'createdBy' => fn ($q) => $q->select('id', 'name'),
            'units' => fn ($q) => $q->select('unit_sekolah.id', 'unit_sekolah.nama'),
            'jabatans' => fn ($q) => $q->select('jabatan.id', 'jabatan.nama'),
            'lokasis' => fn ($q) => $q->select('unit_lokasi.id', 'unit_lokasi.nama', 'unit_lokasi.unit_sekolah_id'),
            'mapels' => fn ($q) => $q->select('mata_pelajaran.id', 'mata_pelajaran.nama'),
            'dokumen' => fn ($q) => $q->select('id', 'pegawai_id', 'nama_dokumen', 'jenis', 'created_at'),
            'riwayat' => fn ($q) => $q->latest('id')->limit(30),
            'atasanLangsung' => fn ($q) => $q->select('id', 'nama_lengkap', 'foto'),
            'statusRef',
        ])->findOrFail($id);

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }
        if ($user && $this->isPimpinanReadOnly($user) && $pegawai->atasan_langsung_id !== $user->pegawai?->id) {
            abort(403, 'Akses ditolak. Pimpinan hanya dapat melihat bawahannya.');
        }

        // Show.jsx menampilkan sisa_cuti — eager-load + append eksplisit (P2).
        // Select kolom yang dipakai accessor saja (bukan seluruh baris izin).
        $pegawai->loadCutiInfo(fn ($q) => $q->select(['id', 'pegawai_id', 'jenis_izin', 'status', 'tanggal_mulai', 'tanggal_selesai']));
        $pegawai->append(['nik_masked', 'is_tetap']);

        // Visibilitas kontrak: superadmin, atasan langsung, atau dirinya sendiri.
        // (aturan: "yang tahu kontrak hanya atasan, superadmin, dan dirinya".)
        $userPegawaiId = $user?->pegawai?->id;
        $canViewKontrak = $user
            && ($user->can('view_all_units') || $user->can('manage_users')
                || $pegawai->id === $userPegawaiId
                || $pegawai->atasan_langsung_id === $userPegawaiId);

        return inertia('Pegawai/Show', [
            'pegawai' => $pegawai,
            'canViewKontrak' => (bool) $canViewKontrak,
        ]);
    }

    public function edit(string $id)
    {
        $pegawai = Pegawai::with(['user', 'units', 'jabatans', 'mapels', 'statusRef', 'lokasis'])->findOrFail($id);

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $unitSekolahs = UnitSekolah::select('id', 'nama')->where('id', $user->unit_sekolah_id)->get();
            $jabatans = Jabatan::select('id', 'nama', 'hierarchy_level')
                ->whereHas('pegawai', fn ($q) => $q->where('pegawai_unit.unit_sekolah_id', $user->unit_sekolah_id))
                ->orderBy('nama')->get();
        } else {
            $unitSekolahs = UnitSekolah::select('id', 'nama')->orderBy('nama')->get();
            $jabatans = Jabatan::select('id', 'nama', 'hierarchy_level')->orderBy('nama')->get();
        }
        $mapels = MataPelajaran::select('id', 'nama', 'unit_sekolah_id')->orderBy('nama')->get();

        // Ambil semua lokasi dari unit-unit yang di-assign pegawai ini
        // Sort by nama asc: "Kampus 1" selalu di atas = "(Titik Utama)"
        $unitIds = $pegawai->units->pluck('id')->toArray();
        $lokalis = UnitLokasi::where('is_active', true)
            ->whereIn('unit_sekolah_id', $unitIds)
            ->orderBy('nama')
            ->get(['id', 'unit_sekolah_id', 'nama']);

        // Kandidat atasan langsung: hanya pegawai dengan jabatan hierarchy LEBIH TINGGI.
        // Ambil hierarchy_level pegawai yg sedang diedit
        $pegawaiHierarchy = $jabatans->firstWhere('id', $pegawai->jabatans->first()?->pivot->jabatan_id)?->hierarchy_level ?? 99;
        $atasanQuery = Pegawai::query()
            ->with(['units' => fn ($q) => $q->withPivot('jabatan_id', 'is_primary'), 'jabatans'])
            ->where('status_aktif', 'aktif')
            ->whereHas('jabatans', function ($q) use ($pegawaiHierarchy) {
                $q->where('jabatan.hierarchy_level', '<', $pegawaiHierarchy);
            });
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units')) {
            $atasanQuery->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $user->unit_sekolah_id));
        }
        $atasanCandidates = $atasanQuery->where('id', '!=', $pegawai->id)->get()
            ->map(function (Pegawai $p) use ($jabatans) {
                // N+1 fix: use pre-fetched $jabatans instead of jabatanPrimer() which calls DB per row.
                $primaryUnit = $p->units->first(fn ($u) => ! empty($u->pivot->is_primary)) ?? $p->units->first();
                $jabatanId = $primaryUnit?->pivot?->jabatan_id;
                $jabatanNama = $jabatanId ? ($jabatans->firstWhere('id', $jabatanId)?->nama ?? '') : '';

                return [
                    'id' => $p->id,
                    'nama_lengkap' => $p->nama_lengkap,
                    'jabatan' => $jabatanNama,
                    'unit' => $primaryUnit?->nama ?? '',
                ];
            })->values();

        // Expose plaintext NIK hanya untuk user dengan permission view_sensitive_data.
        // Default model $hidden = ['nik'] agar tidak bocor via Index/Show. Edit butuh
        // plaintext agar field tidak kosong dan user tidak dipaksa retype.
        if ($user && $user->can('view_sensitive_data')) {
            $pegawai->nik_plain = $pegawai->getNikPlaintext();
        }

        return inertia('Pegawai/Edit', [
            'pegawai' => $pegawai,
            'unitSekolahs' => $unitSekolahs,
            'jabatans' => $jabatans,
            'mapels' => $mapels,
            'lokalis' => $lokalis,
            'pegawai_lokasis' => $pegawai->lokasis->pluck('id')->toArray(),
            'lokasi_pilihan' => $this->resolveLokasiPilihan($pegawai),
            'atasanCandidates' => $atasanCandidates,
            'statusKepegawaian' => StatusKepegawaian::activeOptions(),
            'pendidikanTerakhir' => PegawaiConstants::PENDIDIKAN_TERAKHIR,
        ]);
    }

    public function update(Request $request, string $id)
    {
        $this->authorizePegawaiMutation();

        $pegawai = Pegawai::findOrFail($id);

        if (! $pegawai->user_id) {
            throw ValidationException::withMessages(['email' => 'Pegawai belum memiliki akun login. Buat akun melalui menu Manajemen User.']);
        }

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        $canViewSensitive = $user && $user->can('view_sensitive_data');

        $validated = $request->validate([
            'nik' => $canViewSensitive
                ? 'required|string|size:16|unique:pegawai,nik,'.$pegawai->id
                : 'nullable|string|size:16|unique:pegawai,nik,'.$pegawai->id,
            'nuptk' => 'nullable|string|max:50|unique:pegawai,nuptk,'.$pegawai->id,
            'nama_lengkap' => 'required|string|max:255',
            'email' => ['required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($pegawai->user_id)],
            'tempat_lahir' => 'required|string|max:255',
            'tanggal_lahir' => 'required|date',
            'jenis_kelamin' => 'required|in:L,P',
            'agama' => 'nullable|string|max:255',
            'status_pernikahan' => 'nullable|string|max:255',
            'alamat' => 'required|string',
            'no_hp' => 'required|string|max:20',
            'status_kepegawaian' => 'required|in:'.implode(',', StatusKepegawaian::activeKodes()),
            'jatah_cuti_tahunan' => 'nullable|integer|min:0',
            'status_aktif' => 'required|in:aktif,cuti,nonaktif,resign',
            'tmt_mengajar' => 'nullable|date',
            'pendidikan_terakhir' => 'required|string|max:255',
            'foto' => 'nullable|image|mimes:jpeg,png,jpg|max:2048',
            'units' => 'nullable|array',
            'units.*.unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
            'units.*.jabatan_id' => 'nullable|exists:jabatan,id',
            'units.*.is_primary' => 'nullable|boolean',
            'mapels' => 'nullable|array',
            'mapels.*.mata_pelajaran_id' => 'nullable|exists:mata_pelajaran,id',
            'mapels.*.unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
            'lokasi_pilihan' => 'required|string|in:primary,secondary,both',
            'atasan_langsung_id' => 'nullable|integer|exists:pegawai,id',
            'jumlah_tanggungan' => 'nullable|integer|min:0',
            'no_hp_darurat' => 'nullable|string|max:20',
            'tanggal_akhir_kontrak' => 'nullable|date|after_or_equal:tmt_mengajar',
            'pendidikan_jurusan' => 'nullable|string|max:255',
            'pendidikan_tahun_lulus' => 'nullable|integer|min:1950|max:2100',
            'pendidikan_asal_sekolah' => 'nullable|string|max:255',
            'sk_nomor' => 'nullable|string|max:100',
            'sk_tanggal' => 'nullable|date',
            'nama_bank' => 'nullable|string|max:255',
            'no_rekening' => 'nullable|string|max:50',
            'role' => 'nullable|in:pegawai,admin_unit,pimpinan',
        ]);

        $mapelScope = app(MataPelajaranScope::class);
        foreach ($request->input('mapels', []) as $index => $assignment) {
            if (! empty($assignment['mata_pelajaran_id']) && ! empty($assignment['unit_sekolah_id'])) {
                try {
                    $mapelScope->assertAvailable($assignment['mata_pelajaran_id'], $assignment['unit_sekolah_id']);
                } catch (ValidationException $exception) {
                    throw ValidationException::withMessages(["mapels.{$index}.mata_pelajaran_id" => 'Mapel tidak tersedia untuk unit pilihan.']);
                }
            }
        }

        // Admin unit: atasan wajib pegawai di unitnya sendiri (anti-bypass).
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! empty($validated['atasan_langsung_id'])) {
            $atasan = Pegawai::find($validated['atasan_langsung_id']);
            if (! $atasan || ! $atasan->units->pluck('id')->contains($user->unit_sekolah_id)) {
                throw ValidationException::withMessages(['atasan_langsung_id' => 'Atasan harus pegawai di unit Anda.']);
            }
        }

        if (! $canViewSensitive || empty($validated['nik'])) {
            $validated['nik'] = $pegawai->nik;
        }

        $dataToUpdate = collect($validated)->except(['email', 'foto'])->toArray();

        $fotoLama = $pegawai->foto;
        $fotoBaru = null;

        // Disk untuk foto pegawai HARUS ikut config, bukan hardcode — reader
        // (PresensiPhotoController) membaca filesystems.presensi_disk. Produksi
        // bisa mengarahkan ke s3/MinIO; mismatch = foto 404 walau upload sukses.
        $fotoDisk = config('filesystems.presensi_disk', 'presensi');

        if ($request->hasFile('foto')) {
            // Store file baru DULU, baru hapus yang lama setelah update sukses —
            // kalau update gagal, foto lama tidak hilang & tidak ada file menggantung.
            $path = $request->file('foto')->store('pegawai_fotos', $fotoDisk);
            $fotoBaru = $path;
            $dataToUpdate['foto'] = $path;
        } elseif ($request->boolean('hapus_foto')) {
            $dataToUpdate['foto'] = null;
        }

        try {
            $pegawai->update($dataToUpdate);
        } catch (\Throwable $e) {
            if ($fotoBaru) {
                Storage::disk($fotoDisk)->delete($fotoBaru);
            }
            throw $e;
        }

        if ($fotoLama && ($fotoBaru || $request->boolean('hapus_foto'))) {
            Storage::disk($fotoDisk)->delete($fotoLama);
        }

        // Sinkronisasi penugasan unit + jabatan. Satu unit boleh punya
        // banyak jabatan (rangkap: Guru + Wakasek di unit sama).
        $groups = []; // unitId => ['jabatan_ids' => [...], 'is_primary' => bool]
        foreach ($request->input('units', []) as $u) {
            if (empty($u['unit_sekolah_id']) || empty($u['jabatan_id'])) {
                continue;
            }
            $uid = (int) $u['unit_sekolah_id'];
            $groups[$uid]['jabatan_ids'][] = (int) $u['jabatan_id'];
            $groups[$uid]['is_primary'] = ! empty($groups[$uid]['is_primary']) || ! empty($u['is_primary']);
            $groups[$uid]['jabatan_ids'] = array_values(array_unique($groups[$uid]['jabatan_ids']));
        }
        $desired = []; // "uid:jid" => is_primary
        foreach ($groups as $uid => $g) {
            foreach ($g['jabatan_ids'] as $jid) {
                $desired[$uid.':'.$jid] = $g['is_primary'];
            }
        }
        DB::transaction(function () use ($pegawai, $desired) {
            $have = DB::table('pegawai_unit')->where('pegawai_id', $pegawai->id)
                ->get(['unit_sekolah_id', 'jabatan_id'])
                ->map(fn ($r) => $r->unit_sekolah_id.':'.$r->jabatan_id)->all();
            foreach (array_diff($have, array_keys($desired)) as $gone) {
                [$du, $dj] = explode(':', $gone);
                DB::table('pegawai_unit')->where('pegawai_id', $pegawai->id)
                    ->where('unit_sekolah_id', $du)->where('jabatan_id', $dj)->delete();
            }

            $now = now();
            $rows = [];
            foreach ($desired as $key => $primary) {
                [$uid, $jid] = explode(':', $key);
                $rows[] = [
                    'pegawai_id' => $pegawai->id,
                    'unit_sekolah_id' => $uid,
                    'jabatan_id' => $jid,
                    'is_primary' => $primary,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }

            if ($rows !== []) {
                DB::table('pegawai_unit')->upsert(
                    $rows,
                    ['pegawai_id', 'unit_sekolah_id', 'jabatan_id'],
                    ['is_primary', 'updated_at'],
                );
            }
        });

        // Auto-assign atasan jika belum di-set manual
        $pegawai->load('units');
        $pegawai->autoAssignAtasan();

        // Sync User.unit_sekolah_id ke unit primari pegawai
        if ($pegawai->user_id && ! empty($groups)) {
            $primaryUnitId = null;
            foreach ($groups as $unitId => $attrs) {
                if (! empty($attrs['is_primary'])) {
                    $primaryUnitId = $unitId;
                    break;
                }
            }
            if (! $primaryUnitId) {
                $primaryUnitId = array_key_first($groups);
            }
            User::where('id', $pegawai->user_id)->update(['unit_sekolah_id' => $primaryUnitId]);
        }

        // Sinkronisasi mata pelajaran (guru)
        $syncMapels = [];
        foreach ($request->input('mapels', []) as $m) {
            if (empty($m['mata_pelajaran_id']) || empty($m['unit_sekolah_id'])) {
                continue;
            }
            $syncMapels[$m['mata_pelajaran_id'].'_'.$m['unit_sekolah_id']] = [
                'mata_pelajaran_id' => $m['mata_pelajaran_id'],
                'unit_sekolah_id' => $m['unit_sekolah_id'],
            ];
        }
        $existingMapels = PegawaiMapel::where('pegawai_id', $pegawai->id)->get();
        foreach ($existingMapels as $existing) {
            $key = $existing->mata_pelajaran_id.'_'.$existing->unit_sekolah_id;
            if (! isset($syncMapels[$key])) {
                $existing->delete();
            } else {
                unset($syncMapels[$key]);
            }
        }
        foreach ($syncMapels as $assignment) {
            PegawaiMapel::create(['pegawai_id' => $pegawai->id] + $assignment);
        }

        // Sinkronisasi lokasi yang diizinkan
        $pilihan = $validated['lokasi_pilihan'] ?? 'primary';
        $usePrimary = in_array($pilihan, ['primary', 'both']);
        $pegawai->update(['use_primary_location' => $usePrimary]);

        if ($pilihan === 'both') {
            $allLokasiIds = UnitLokasi::where('is_active', true)
                ->whereIn('unit_sekolah_id', $pegawai->units->pluck('id'))
                ->pluck('id')
                ->toArray();
            $pegawai->lokasis()->sync($allLokasiIds);
        } elseif ($pilihan === 'secondary') {
            $secondaryIds = UnitLokasi::where('is_active', true)
                ->whereIn('unit_sekolah_id', $pegawai->units->pluck('id'))
                ->pluck('id')
                ->toArray();
            $pegawai->lokasis()->sync($secondaryIds);
        } else {
            $pegawai->lokasis()->detach();
        }

        if ($pegawai->user_id) {
            $userAcc = User::find($pegawai->user_id);
            if ($userAcc) {
                $userAcc->update([
                    'name' => $validated['nama_lengkap'],
                    'email' => $validated['email'],
                    'username' => ! empty($validated['nuptk'] ?? null) ? $validated['nuptk'] : $validated['nik'],
                ]);

                if (! empty($validated['role'])) {
                    $userAcc->syncRoles($validated['role']);
                }

                // Auto-upgrade ke pimpinan bila jabatan is_supervisor
                if (($validated['role'] ?? '') === 'pegawai' && ! empty($syncUnits)) {
                    $jabatanIds = array_column($syncUnits, 'jabatan_id');
                    $isSupervisor = Jabatan::whereIn('id', $jabatanIds)
                        ->where('is_supervisor', true)
                        ->exists();
                    if ($isSupervisor) {
                        $userAcc->syncRoles('pimpinan');
                    }
                }
            }
        }

        return redirect()->route('pegawai.show', $pegawai->id)->with('message', 'Data Pegawai berhasil diperbarui.');
    }

    /**
     * Blokir mutasi pegawai untuk role pimpinan (read-only).
     */
    private function authorizePegawaiMutation(): void
    {
        $user = auth()->user();
        if ($this->isPimpinanReadOnly($user)) {
            abort(403, 'Role pimpinan hanya dapat melihat data (read-only).');
        }
    }

    public function destroy(Request $request, string $id)
    {
        $pegawai = Pegawai::findOrFail($id);

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        $request->validate([
            'alasan_nonaktif' => 'required|string|max:255',
        ]);

        if ($pegawai->foto) {
            Storage::disk('presensi')->delete($pegawai->foto);
        }

        $pegawai->update([
            'status_aktif' => 'nonaktif',
            'alasan_nonaktif' => $request->alasan_nonaktif,
        ]);

        $pegawai->delete();

        return redirect()->route('pegawai.index')->with('message', 'Data Pegawai berhasil dinonaktifkan.');
    }

    /**
     * Menampilkan profil keuangan khusus (Tab Keuangan)
     */
    public function keuangan($id)
    {
        $pegawai = Pegawai::with('komponenGaji')->findOrFail($id);

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        $komponens = KomponenGaji::where('is_active', true)->get();

        return inertia('Pegawai/Keuangan', [
            'pegawai' => $pegawai,
            'komponens' => $komponens,
        ]);
    }

    /**
     * Menyimpan profil keuangan khusus
     */
    public function updateKeuangan(Request $request, $id)
    {
        $this->authorizePegawaiMutation();

        $pegawai = Pegawai::findOrFail($id);

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        $request->validate([
            'komponens' => 'nullable|array',
        ]);

        $syncData = [];
        if ($request->has('komponens')) {
            foreach ($request->komponens as $komponenId => $nominal) {
                if ($nominal !== null && $nominal !== '') {
                    $syncData[$komponenId] = ['nominal' => preg_replace('/[^0-9]/', '', $nominal)];
                }
            }
        }

        $pegawai->komponenGaji()->sync($syncData);

        return redirect()->back()->with('message', 'Profil Keuangan Pegawai berhasil diperbarui.');
    }

    /**
     * Tampilkan NIK plaintext (khusus HR/admin).
     * Gate `view_sensitive_data` ensures only role dengan permission ini yang bisa akses.
     * ponytail: pakai Log::warning untuk audit trail sederhana,
     * upgrade ke dedicated AuditLog model kalau compliance butuh.
     */
    public function nikAsli(Pegawai $pegawai)
    {
        Gate::authorize('view_sensitive_data');

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        Log::warning('Sensitive data access', [
            'user_id' => $user?->id,
            'pegawai_id' => $pegawai->id,
            'field' => 'nik',
        ]);

        return response()->json(['nik' => $pegawai->getNikPlaintext()]);
    }

    /**
     * Tampilkan username plaintext (akun mobile login).
     * Gate view_sensitive_data — pola sama dengan nikAsli.
     */
    public function usernameAsli(Pegawai $pegawai)
    {
        Gate::authorize('view_sensitive_data');

        $user = auth()->user();
        if ($user && $user->unit_sekolah_id && ! $user->can('view_all_units') && ! $pegawai->units->pluck('id')->contains($user->unit_sekolah_id)) {
            abort(403, 'Akses ditolak.');
        }

        Log::warning('Sensitive data access', [
            'user_id' => $user?->id,
            'pegawai_id' => $pegawai->id,
            'field' => 'username',
        ]);

        $plaintext = $pegawai->user?->getUsernamePlaintext();

        return response()->json(['username' => $plaintext]);
    }

    private function resolveLokasiPilihan(Pegawai $pegawai): string
    {
        $hasPrimary = $pegawai->use_primary_location;
        $hasSecondary = $pegawai->lokasis->isNotEmpty();

        if ($hasPrimary && $hasSecondary) {
            return 'both';
        }
        if ($hasSecondary) {
            return 'secondary';
        }

        return 'primary';
    }
}
