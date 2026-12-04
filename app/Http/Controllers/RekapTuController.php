<?php

namespace App\Http\Controllers;

use App\Exports\RekapTuExport;
use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Http\Requests\RekapTuRequest;
use App\Models\Pegawai;
use App\Models\UnitSekolah;
use App\Services\LaporanPdfService;
use App\Services\RekapTuService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Maatwebsite\Excel\Facades\Excel;

class RekapTuController extends Controller
{
    use ScopesPimpinan;

    public function index(Request $request)
    {
        $user = $request->user();
        abort_unless($user?->can('view_presensi'), 403);
        $units = UnitSekolah::query()->select('id', 'nama')
            ->when(! $user->can('view_all_units'), fn ($q) => $q->whereIn('id', $user->unit_sekolah_id
                ? [$user->unit_sekolah_id] : ($user->pegawai?->units->pluck('id')->all() ?? [])))
            ->orderBy('nama')->get();
        $pegawai = Pegawai::query()->select('id', 'nama_lengkap')->where('status_aktif', 'aktif')
            ->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $units->pluck('id')))
            ->when($this->isPimpinanReadOnly($user) && ! $this->isKepsek($user), fn ($q) => $q->where('atasan_langsung_id', $user->pegawai?->id))
            ->with('units:id,nama')->orderBy('nama_lengkap')->get()
            ->map(fn ($person) => ['id' => $person->id, 'nama' => $person->nama_lengkap, 'unit_ids' => $person->units->pluck('id')]);

        return Inertia::render('Laporan/RekapTu', [
            'units' => $units, 'pegawai' => $pegawai,
            'defaults' => ['unit_sekolah_id' => $units->first()?->id,
                'start_date' => Carbon::today()->startOfMonth()->toDateString(),
                'end_date' => Carbon::today()->toDateString()],
        ]);
    }

    public function preview(RekapTuRequest $request, RekapTuService $service)
    {
        $data = $request->validated();
        $this->authorizeUnit($request, (int) $data['unit_sekolah_id'], $data['pegawai_id'] ?? null);
        $page = (int) ($data['page'] ?? 1);
        $result = $service->build((int) $data['unit_sekolah_id'], $data['start_date'], $data['end_date'], isset($data['pegawai_id']) ? (int) $data['pegawai_id'] : null, $page, $this->allowedEmployeeIds($request));

        if (! ($data['include_details'] ?? false)) {
            foreach ($result['employees'] as &$employee) {
                unset($employee['detail'], $employee['pelajaran'], $employee['tanggal_kehadiran'], $employee['laporan_piket']);
            }
            unset($employee);
        }

        return response()->json(['total' => $result['total'], 'page' => $page, 'per_page' => 25,
            'employees' => $result['employees']]);
    }

    public function excel(RekapTuRequest $request, RekapTuService $service)
    {
        $data = $request->validated();
        $this->authorizeUnit($request, (int) $data['unit_sekolah_id'], $data['pegawai_id'] ?? null);
        $employees = $service->build((int) $data['unit_sekolah_id'], $data['start_date'], $data['end_date'], isset($data['pegawai_id']) ? (int) $data['pegawai_id'] : null, null, $this->allowedEmployeeIds($request))['employees'];

        return Excel::download(new RekapTuExport($employees, [
            'unit' => UnitSekolah::findOrFail($data['unit_sekolah_id'])->nama,
            'start_date' => $data['start_date'], 'end_date' => $data['end_date'],
            'kop' => app(LaporanPdfService::class)->kopData((int) $data['unit_sekolah_id'])['kop'],
        ]), 'Rekap_Kerja_Pegawai_'.$data['start_date'].'_'.$data['end_date'].'.xlsx');
    }

    private function authorizeUnit(Request $request, int $unitId, ?int $pegawaiId): void
    {
        $user = $request->user();
        if (! $user->can('view_all_units')) {
            $allowed = $user->unit_sekolah_id ? [(int) $user->unit_sekolah_id] : ($user->pegawai?->units->pluck('id')->all() ?? []);
            abort_unless(in_array($unitId, $allowed, true), 403);
        }
        if ($pegawaiId) {
            abort_unless(Pegawai::query()->whereKey($pegawaiId)
                ->where('status_aktif', 'aktif')->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitId))->exists(), 403);
            if ($this->isPimpinanReadOnly($user) && ! $this->isKepsek($user)) {
                abort_unless(Pegawai::query()->whereKey($pegawaiId)->where('atasan_langsung_id', $user->pegawai?->id)->exists(), 403);
            }
        }
    }

    private function allowedEmployeeIds(Request $request): ?array
    {
        $user = $request->user();
        if ($this->isPimpinanReadOnly($user) && ! $this->isKepsek($user)) {
            return Pegawai::query()->where('atasan_langsung_id', $user->pegawai?->id)->pluck('id')->all();
        }

        return null;
    }
}
