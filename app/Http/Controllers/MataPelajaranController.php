<?php

namespace App\Http\Controllers;

use App\Models\MataPelajaran;
use App\Models\PegawaiMapel;
use App\Models\UnitSekolah;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class MataPelajaranController extends Controller
{
    public function index(Request $request)
    {
        $units = UnitSekolah::query()->orderBy('nama')->get(['id', 'nama', 'singkatan']);
        $unitCounts = MataPelajaran::query()
            ->select('unit_sekolah_id', DB::raw('COUNT(*) as total'))
            ->groupBy('unit_sekolah_id')
            ->get()
            ->mapWithKeys(fn ($row) => [$row->unit_sekolah_id ?? 'umum' => (int) $row->total]);
        $globalCount = $unitCounts->get('umum', 0);
        foreach ($units as $unit) {
            $unitCounts->put($unit->id, $globalCount + $unitCounts->get($unit->id, 0));
        }
        $selectedUnitId = $request->input('unit_sekolah_id');
        if ($selectedUnitId === 'umum') {
            $mapelQuery = MataPelajaran::whereNull('unit_sekolah_id');
        } elseif ($selectedUnitId) {
            $mapelQuery = MataPelajaran::where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhere('unit_sekolah_id', $selectedUnitId));
        } else {
            $mapelQuery = MataPelajaran::query();
        }
        $mapels = $mapelQuery
            ->with('unitSekolah:id,nama,singkatan')
            ->withCount(['pegawais', 'jadwals as all_jadwals_count'])
            ->orderBy('nama')
            ->get();

        $penugasan = PegawaiMapel::with([
            'pegawai:id,nama_lengkap,nuptk',
            'unitSekolah:id,nama',
        ])
            ->whereIn('mata_pelajaran_id', $mapels->pluck('id'))
            ->when(is_numeric($selectedUnitId), fn ($q) => $q->where('unit_sekolah_id', $selectedUnitId))
            ->get()
            ->groupBy('mata_pelajaran_id');

        $scheduleCounts = DB::table('jadwal')
            ->join('pegawai_mapel', 'pegawai_mapel.id', '=', 'jadwal.pegawai_mapel_id')
            ->whereIn('pegawai_mapel.mata_pelajaran_id', $mapels->pluck('id'))
            ->when(is_numeric($selectedUnitId), fn ($q) => $q->where('jadwal.unit_sekolah_id', $selectedUnitId))
            ->select('pegawai_mapel.mata_pelajaran_id', DB::raw('COUNT(*) as total'))
            ->groupBy('pegawai_mapel.mata_pelajaran_id')
            ->pluck('total', 'mata_pelajaran_id');

        $mapels->each(function (MataPelajaran $mapel) use ($penugasan, $scheduleCounts) {
            $mapel->setAttribute('jadwals_count', (int) $scheduleCounts->get($mapel->id, 0));
            $mapel->setAttribute('guru', $penugasan->get($mapel->id, collect())
                ->groupBy('pegawai_id')
                ->map(function ($rows) {
                    $pegawai = $rows->first()->pegawai;

                    return [
                        'id' => $pegawai?->id,
                        'nama' => $pegawai?->nama_lengkap ?? '-',
                        'nuptk' => $pegawai?->nuptk,
                        'units' => $rows->pluck('unitSekolah.nama')->filter()->unique()->sort()->values()->all(),
                    ];
                })
                ->filter(fn ($guru) => $guru['id'] !== null)
                ->sortBy(fn ($guru) => mb_strtolower($guru['nama']))
                ->values()
                ->all());
        });

        $stats = [
            'total_mapel' => $mapels->count(),
            'total_penugasan_guru' => $mapels->sum(fn (MataPelajaran $mapel) => count($mapel->guru)),
            'total_jadwal' => $mapels->sum('jadwals_count'),
        ];

        return inertia('MataPelajaran/Index', [
            'mapels' => $mapels,
            'units' => $units,
            'unitCounts' => $unitCounts,
            'selectedUnitId' => $selectedUnitId,
            'stats' => $stats,
        ]);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'unit_sekolah_id' => ['nullable', Rule::exists('unit_sekolah', 'id')],
            'nama' => [
                'required',
                'string',
                'max:255',
                // Case-insensitive — cegah duplikat "matematika" vs "Matematika".
                function (string $attribute, mixed $value, \Closure $fail) use ($request) {
                    $duplicates = MataPelajaran::whereRaw('LOWER(TRIM(nama)) = ?', [mb_strtolower(trim((string) $value))]);
                    $request->filled('unit_sekolah_id')
                        ? $duplicates->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhere('unit_sekolah_id', $request->unit_sekolah_id))
                        : $duplicates;
                    if ($duplicates->exists()) {
                        $fail('Nama mapel sudah tersedia untuk cakupan ini. Pilih mapel yang ada atau gunakan nama berbeda.');
                    }
                },
            ],
        ]);

        MataPelajaran::create($validated);

        return redirect()->back()->with('message', 'Mata pelajaran berhasil ditambah.');
    }

    public function update(Request $request, MataPelajaran $mata_pelajaran)
    {
        $validated = $request->validate([
            'unit_sekolah_id' => ['nullable', Rule::exists('unit_sekolah', 'id')],
            'nama' => [
                'required',
                'string',
                'max:255',
                function (string $attribute, mixed $value, \Closure $fail) use ($mata_pelajaran, $request) {
                    $exists = MataPelajaran::whereRaw('LOWER(TRIM(nama)) = ?', [mb_strtolower(trim((string) $value))])
                        ->where('id', '!=', $mata_pelajaran->id);
                    if ($request->filled('unit_sekolah_id')) {
                        $exists->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhere('unit_sekolah_id', $request->unit_sekolah_id));
                    }
                    $exists = $exists->exists();
                    if ($exists) {
                        $fail('Mata pelajaran "'.trim((string) $value).'" sudah ada (penulisan berbeda dianggap sama).');
                    }
                },
            ],
        ]);

        if ((string) $mata_pelajaran->unit_sekolah_id !== (string) ($validated['unit_sekolah_id'] ?? '')) {
            if ($mata_pelajaran->pegawais()->exists() || $mata_pelajaran->jadwals()->exists()) {
                return back()->withErrors(['unit_sekolah_id' => 'Cakupan tidak bisa diubah karena mapel sudah dipakai guru atau jadwal.']);
            }
        }

        $mata_pelajaran->update($validated);

        return redirect()->back()->with('message', 'Mata pelajaran berhasil diperbarui.');
    }

    public function destroy(MataPelajaran $mata_pelajaran)
    {
        $guruCount = $mata_pelajaran->pegawais()->count();
        if ($guruCount > 0) {
            return redirect()->back()
                ->with('error', "Mata pelajaran tidak bisa dihapus karena masih diampu oleh {$guruCount} guru.");
        }

        $jadwalCount = $mata_pelajaran->jadwals()->count();
        if ($jadwalCount > 0) {
            return redirect()->back()
                ->with('error', "Mata pelajaran tidak bisa dihapus karena masih dipakai {$jadwalCount} jadwal.");
        }

        $mata_pelajaran->delete();

        return redirect()->back()->with('message', 'Mata pelajaran dihapus.');
    }
}
