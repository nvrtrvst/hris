<?php

namespace App\Http\Controllers;

use App\Models\EducationLevel;
use App\Models\UnitEducationRate;
use App\Models\UnitSekolah;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class EducationReferenceController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        $unitIds = $this->unitScope($user);
        $units = UnitSekolah::query()
            ->when($unitIds !== null, fn ($query) => $query->whereIn('id', $unitIds))
            ->orderBy('nama')
            ->get(['id', 'nama', 'singkatan']);

        $validated = $request->validate(['unit' => ['nullable', 'integer', 'min:1']]);
        $selectedUnitId = isset($validated['unit']) ? (int) $validated['unit'] : $units->first()?->id;
        if ($selectedUnitId) {
            abort_unless($units->contains('id', $selectedUnitId), 404);
        }

        return inertia('Payroll/EducationReference', [
            'levels' => EducationLevel::orderBy('urutan')->get(['id', 'kode', 'nama', 'poin', 'urutan']),
            'units' => $units,
            'rates' => $selectedUnitId
                ? UnitEducationRate::where('unit_sekolah_id', $selectedUnitId)
                    ->orderByDesc('berlaku_mulai')
                    ->get(['id', 'unit_sekolah_id', 'tarif_per_poin', 'berlaku_mulai', 'created_at'])
                : collect(),
            'selectedUnitId' => $selectedUnitId ? (int) $selectedUnitId : null,
            'today' => now()->toDateString(),
            'currentPeriodStart' => now()->startOfMonth()->toDateString(),
            'canManagePoints' => $user->can('view_all_units'),
        ]);
    }

    public function updateLevel(Request $request, EducationLevel $educationLevel)
    {
        abort_unless($request->user()?->can('view_all_units'), 403, 'Hanya pengelola pusat yang dapat mengubah poin global.');
        $validated = $request->validate(['poin' => ['nullable', 'integer', 'min:0', 'max:100']]);
        $educationLevel->update($validated);

        return back()->with('message', 'Poin pendidikan diperbarui.');
    }

    public function storeRate(Request $request)
    {
        $user = $request->user();
        $validated = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'tarif_per_poin' => ['required', 'integer', 'min:0', 'max:9999999999999'],
            'berlaku_mulai' => ['required', 'date_format:Y-m-d', Rule::unique('unit_education_rates', 'berlaku_mulai')->where('unit_sekolah_id', $request->input('unit_sekolah_id'))],
        ]);
        $this->assertUnitAccess($user, (int) $validated['unit_sekolah_id']);
        UnitEducationRate::create($validated);

        return redirect()->route('education-reference.index', ['unit' => $validated['unit_sekolah_id']])
            ->with('message', 'Tarif unit ditambahkan. Riwayat tarif sebelumnya tetap tersimpan.');
    }

    public function updateRate(Request $request, UnitEducationRate $unitEducationRate)
    {
        $user = $request->user();
        $this->assertUnitAccess($user, (int) $unitEducationRate->unit_sekolah_id);
        $validated = $request->validate([
            'tarif_per_poin' => ['required', 'integer', 'min:0', 'max:9999999999999'],
            'berlaku_mulai' => [
                'required',
                'date_format:Y-m-d',
                Rule::unique('unit_education_rates', 'berlaku_mulai')
                    ->where('unit_sekolah_id', $unitEducationRate->unit_sekolah_id)
                    ->ignore($unitEducationRate->id),
            ],
        ]);
        $unitEducationRate->update($validated);

        return redirect()->route('education-reference.index', ['unit' => $unitEducationRate->unit_sekolah_id])
            ->with('message', 'Tarif diperbarui. Perubahan akan dipakai saat draf payroll dihitung ulang.');
    }

    private function unitScope(User $user): ?array
    {
        if ($user->can('view_all_units')) {
            return null;
        }

        if ($user->isPayrollOperator()) {
            return array_map('intval', $user->payrollUnitIds());
        }

        return $user->unit_sekolah_id ? [(int) $user->unit_sekolah_id] : [];
    }

    private function assertUnitAccess(User $user, int $unitId): void
    {
        $scope = $this->unitScope($user);
        abort_unless($scope === null || in_array($unitId, $scope, true), 403, 'Tidak berhak mengubah tarif unit ini.');
    }
}
