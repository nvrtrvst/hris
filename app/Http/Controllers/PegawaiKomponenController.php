<?php

namespace App\Http\Controllers;

use App\Exports\PegawaiKomponenExport;
use App\Imports\PegawaiKomponenImport;
use App\Models\KomponenGaji;
use App\Models\Pegawai;
use App\Models\SkalaMasaBakti;
use App\Models\UnitSekolah;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Maatwebsite\Excel\Facades\Excel;

class PegawaiKomponenController extends Controller
{
    public function index(Request $request, $komponenId)
    {
        $komponen = $this->componentForCurrentUser($komponenId);
        $pegawais = $this->employeesQuery()->where('status_aktif', 'aktif')
            ->with(['komponenGaji' => fn ($q) => $q->where('komponen_gaji_id', $komponen->id), 'units'])
            ->orderBy('nama_lengkap')->get()
            ->map(function ($pegawai) {
                $pivot = $pegawai->komponenGaji->first();

                return [
                    'id' => $pegawai->id,
                    'nik_masked' => $pegawai->nik_masked,
                    'nama_lengkap' => $pegawai->nama_lengkap,
                    'unit' => $pegawai->units->first()->nama ?? '-',
                    'nominal' => $pivot?->pivot?->nominal,
                    'is_applicable' => $pivot ? (bool) $pivot->pivot->is_applicable : true,
                ];
            });

        return Inertia::render('Payroll/PegawaiKomponen', ['komponen' => $komponen, 'pegawais' => $pegawais]);
    }

    public function updateBatch(Request $request, $komponenId)
    {
        $komponen = $this->componentForCurrentUser($komponenId);
        $validated = $request->validate([
            'pegawai_data' => ['required', 'array', 'min:1', 'max:1000'],
            'pegawai_data.*.id' => ['required', 'integer', 'distinct', 'exists:pegawai,id'],
            'pegawai_data.*.nominal' => ['nullable', 'numeric', 'min:0', 'max:9999999999999'],
            'pegawai_data.*.is_applicable' => ['sometimes', 'boolean'],
        ]);

        $employees = $this->employeesQuery()->whereIn('id', collect($validated['pegawai_data'])->pluck('id'))->get()->keyBy('id');
        abort_if($employees->count() !== count($validated['pegawai_data']), 403, 'Sebagian pegawai di luar unit yang dapat dikelola.');

        DB::transaction(function () use ($validated, $komponen) {
            $timestamp = now();
            $upserts = [];
            $defaultIds = [];
            foreach ($validated['pegawai_data'] as $data) {
                $isApplicable = $data['is_applicable'] ?? true;
                if (! $isApplicable || ($data['nominal'] !== null && $data['nominal'] !== '')) {
                    $upserts[] = [
                        'pegawai_id' => $data['id'],
                        'komponen_gaji_id' => $komponen->id,
                        'nominal' => $data['nominal'] === '' ? null : $data['nominal'],
                        'is_applicable' => $isApplicable,
                        'created_at' => $timestamp,
                        'updated_at' => $timestamp,
                    ];
                } else {
                    $defaultIds[] = $data['id'];
                }
            }
            if ($upserts) {
                foreach (array_chunk($upserts, 150) as $chunk) {
                    DB::table('pegawai_komponen_gaji')->upsert(
                        $chunk,
                        ['pegawai_id', 'komponen_gaji_id'],
                        ['nominal', 'is_applicable', 'updated_at'],
                    );
                }
            }
            if ($defaultIds) {
                DB::table('pegawai_komponen_gaji')->where('komponen_gaji_id', $komponen->id)->whereIn('pegawai_id', $defaultIds)->where('is_applicable', true)->delete();
            }
        });

        return back()->with('message', 'Penerapan dan nominal pegawai berhasil disimpan.');
    }

    public function downloadTemplate($komponenId)
    {
        $komponen = $this->componentForCurrentUser($komponenId);
        $filename = 'Template_Nominal_'.str_replace(' ', '_', $komponen->nama).'.xlsx';

        return Excel::download(new PegawaiKomponenExport($komponen->id, $this->unitScope()), $filename);
    }

    public function import(Request $request, $komponenId)
    {
        $komponen = $this->componentForCurrentUser($komponenId);
        $validated = $request->validate(['file' => ['required', 'file', 'mimes:csv,txt,xls,xlsx', 'max:10240']]);

        try {
            DB::transaction(fn () => Excel::import(
                new PegawaiKomponenImport($komponen->id, $this->unitScope()),
                $validated['file'],
            ));
        } catch (\RuntimeException $exception) {
            return back()->withErrors(['file' => $exception->getMessage()]);
        }

        return back()->with('message', 'Data nominal berhasil di-import dari Excel.');
    }

    public function matrix(Request $request)
    {
        $user = $request->user();
        $unitIds = $this->unitScope();
        $pegawais = $this->employeesQuery()
            ->select(['pegawai.id', 'nama_lengkap', 'nuptk', 'status_aktif', 'tmt_mengajar'])
            ->where('status_aktif', 'aktif')
            ->with(['komponenGaji', 'units'])
            ->orderBy('nama_lengkap')
            ->get();
        $komponensQuery = KomponenGaji::where('is_active', true)->where('tampil_di_matrix', true)->orderBy('urutan');
        if ($unitIds !== null) {
            $komponensQuery->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $unitIds));
        }
        $komponens = $komponensQuery->get();
        $skalas = SkalaMasaBakti::orderByDesc('masa_kerja_tahun')->get();
        $masaBaktiIds = $komponens->where('jenis', 'dinamis_masa_bakti')->pluck('id')->all();

        $pegawais = $pegawais->map(function ($pegawai) use ($skalas, $masaBaktiIds) {
            $nominal = 0;
            if ($pegawai->tmt_mengajar && $masaBaktiIds) {
                $years = Carbon::parse($pegawai->tmt_mengajar)->diffInYears(now());
                $nominal = $skalas->first(fn ($skala) => $skala->masa_kerja_tahun <= $years)?->nominal_gaji ?? 0;
            }
            $pegawai->setAttribute('dynamic_defaults', array_fill_keys($masaBaktiIds, $nominal));

            return $pegawai;
        });

        $units = $unitIds === null ? UnitSekolah::orderBy('nama')->get() : UnitSekolah::whereIn('id', $unitIds)->orderBy('nama')->get();

        return Inertia::render('Payroll/Matrix', [
            'pegawais' => $pegawais,
            'komponens' => $komponens,
            'unitSekolahs' => $units,
            'canPickAll' => $user->can('view_all_units'),
        ]);
    }

    public function updateMatrix(Request $request)
    {
        $validated = $request->validate([
            'pegawai_data' => ['required', 'array', 'min:1', 'max:1000'],
            'pegawai_data.*.pegawai_id' => ['required', 'integer', 'distinct', 'exists:pegawai,id'],
            'pegawai_data.*.komponens' => ['required', 'array', 'max:200'],
            'pegawai_data.*.komponens.*' => [
                'nullable', 'string', 'regex:/^(?:\d+|\d{1,3}(?:,\d{3})+)$/', 'max:17',
                function ($attribute, $value, $fail) {
                    if ($value !== null && strlen(str_replace(',', '', $value)) > 13) {
                        $fail('Nominal tidak boleh melebihi 13 digit.');
                    }
                },
            ],
        ]);

        $pegawaiIds = collect($validated['pegawai_data'])->pluck('pegawai_id');
        $employees = $this->employeesQuery()->whereIn('id', $pegawaiIds)->get()->keyBy('id');
        abort_if($employees->count() !== $pegawaiIds->count(), 403, 'Sebagian pegawai di luar unit yang dapat dikelola.');

        $submittedComponentIds = collect($validated['pegawai_data'])->flatMap(fn ($row) => array_keys($row['komponens']))->unique();
        $componentsQuery = KomponenGaji::where('is_active', true)->where('tampil_di_matrix', true)->whereIn('id', $submittedComponentIds);
        $unitIds = $this->unitScope();
        if ($unitIds !== null) {
            $componentsQuery->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $unitIds));
        }
        $allowedComponentIds = $componentsQuery->pluck('id')->map(fn ($id) => (string) $id)->all();
        abort_if(count($allowedComponentIds) !== $submittedComponentIds->count(), 403, 'Sebagian komponen tidak dapat dikelola.');

        DB::transaction(function () use ($validated, $pegawaiIds, $allowedComponentIds) {
            DB::table('pegawai_komponen_gaji')
                ->whereIn('pegawai_id', $pegawaiIds)
                ->whereIn('komponen_gaji_id', $allowedComponentIds)
                ->where('is_applicable', true)
                ->delete();

            $timestamp = now();
            $upserts = [];
            foreach ($validated['pegawai_data'] as $data) {
                foreach ($data['komponens'] as $componentId => $nominal) {
                    if ($nominal === null || $nominal === '') {
                        continue;
                    }
                    $upserts[] = [
                        'pegawai_id' => $data['pegawai_id'],
                        'komponen_gaji_id' => $componentId,
                        'nominal' => str_replace(',', '', $nominal),
                        'created_at' => $timestamp,
                        'updated_at' => $timestamp,
                    ];
                }
            }
            foreach (array_chunk($upserts, 150) as $chunk) {
                DB::table('pegawai_komponen_gaji')->upsert(
                    $chunk,
                    ['pegawai_id', 'komponen_gaji_id'],
                    ['nominal', 'updated_at'],
                );
            }
        });

        return back()->with('message', 'Perubahan matriks gaji berhasil disimpan.');
    }

    private function componentForCurrentUser($id): KomponenGaji
    {
        $query = KomponenGaji::query();
        $unitIds = $this->unitScope();
        if ($unitIds !== null) {
            $query->where(fn ($q) => $q->whereNull('unit_sekolah_id')->orWhereIn('unit_sekolah_id', $unitIds));
        }

        $komponen = $query->findOrFail($id);
        abort_if($komponen->jenis === 'dinamis_pendidikan', 404, 'Nilai Tunjangan Pendidikan dikelola dari Referensi Pendidikan.');

        return $komponen;
    }

    /** Null means all units; an empty list means no unit access. */
    private function unitScope(): ?array
    {
        $user = request()->user();
        abort_unless($user && $user->can('manage_payroll'), 403);
        if ($user->can('view_all_units')) {
            return null;
        }

        $ids = $user->isPayrollOperator() ? $user->payrollUnitIds() : ($user->unit_sekolah_id ? [$user->unit_sekolah_id] : []);

        return array_values(array_unique(array_map('intval', $ids)));
    }

    private function employeesQuery()
    {
        $query = Pegawai::query();
        $unitIds = $this->unitScope();
        if ($unitIds !== null) {
            $query->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $unitIds));
        }

        return $query;
    }
}
