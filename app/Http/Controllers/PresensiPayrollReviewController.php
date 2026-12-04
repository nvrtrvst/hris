<?php

namespace App\Http\Controllers;

use App\Exports\PayrollAttendanceReviewExport;
use App\Models\Pegawai;
use App\Models\Penggajian;
use App\Models\PresensiPayrollReview;
use App\Models\UnitSekolah;
use App\Services\LaporanPdfService;
use App\Services\PresensiPayrollReviewDataService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Maatwebsite\Excel\Facades\Excel;

class PresensiPayrollReviewController extends Controller
{
    public function bulkData(Request $request, PresensiPayrollReviewDataService $service)
    {
        $data = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'periode_bulan' => ['required', 'date_format:Y-m'],
        ]);
        $unit = $this->authorizedUnit($request, (int) $data['unit_sekolah_id']);

        return response()->json([
            'unit' => $unit->nama,
            'periode' => $data['periode_bulan'],
            'employees' => $service->forUnit($unit, $data['periode_bulan']),
        ]);
    }

    public function download(Request $request, PresensiPayrollReviewDataService $service)
    {
        $data = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'periode_bulan' => ['required', 'date_format:Y-m'],
        ]);
        $unit = $this->authorizedUnit($request, (int) $data['unit_sekolah_id']);
        $employees = $service->forUnit($unit, $data['periode_bulan']);
        $filename = 'Rekap_Presensi_Payroll_'.Str::slug($unit->singkatan ?: $unit->nama).'_'.$data['periode_bulan'].'.xlsx';

        $kop = app(LaporanPdfService::class)->kopData($unit->id)['kop'];
        $meta = 'Unit: '.$unit->nama.' | Periode: '.Carbon::createFromFormat('Y-m', $data['periode_bulan'])->locale('id')->translatedFormat('F Y');

        return Excel::download(new PayrollAttendanceReviewExport($employees, $kop, $meta), $filename);
    }

    public function approveBatch(Request $request, PresensiPayrollReviewDataService $service)
    {
        $data = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'periode_bulan' => ['required', 'date_format:Y-m'],
            'pegawai_ids' => ['required', 'array', 'min:1', 'max:500'],
            'pegawai_ids.*' => ['required', 'integer', 'distinct', 'exists:pegawai,id'],
            'alasan_perubahan' => ['nullable', 'string', 'max:500'],
        ]);
        $unit = $this->authorizedUnit($request, (int) $data['unit_sekolah_id']);
        $employees = Pegawai::query()->where('status_aktif', 'aktif')->whereIn('id', $data['pegawai_ids'])
            ->whereHas('units', fn ($query) => $query->where('unit_sekolah.id', $unit->id))
            ->with(['jabatans', 'units'])->get()->keyBy('id');
        if ($employees->count() !== count($data['pegawai_ids'])) {
            throw ValidationException::withMessages(['pegawai_ids' => 'Sebagian pegawai sudah tidak aktif atau bukan anggota unit ini. Muat ulang rekap.']);
        }

        $calculated = [];
        foreach ($employees as $employee) {
            $row = $service->forEmployee($employee, $unit, $data['periode_bulan']);
            if ($row['monthly'] === null) {
                throw ValidationException::withMessages(['pegawai_ids' => "Data presensi {$employee->nama_lengkap} belum cukup untuk disetujui. Periksa catatan presensi pegawai tersebut terlebih dahulu."]);
            }
            $calculated[$employee->id] = [
                'daily' => collect($row['daily'])->map(fn ($value) => round((float) $value, 2))->all(),
                'weekly' => collect($row['weekly'])->map(fn ($value) => round((float) $value, 2))->all(),
                'monthly' => round((float) $row['monthly'], 2),
                'source' => $row['source'],
            ];
        }

        $user = $request->user();
        $reason = trim((string) ($data['alasan_perubahan'] ?? ''));
        DB::transaction(function () use ($data, $calculated, $employees, $unit, $user, $reason) {
            foreach ($calculated as $pegawaiId => $values) {
                $review = PresensiPayrollReview::query()->where('unit_sekolah_id', $unit->id)
                    ->where('pegawai_id', $pegawaiId)->where('periode_bulan', $data['periode_bulan'])
                    ->lockForUpdate()->first();
                $changed = $review && $review->status === 'disetujui' && (
                    $this->normalize($review->persentase_harian ?? []) !== $this->normalize($values['daily'])
                    || $this->normalize($review->persentase_mingguan ?? []) !== $this->normalize($values['weekly'])
                    || (float) $review->persentase_bulanan !== $values['monthly']
                );
                if ($changed && $reason === '') {
                    throw ValidationException::withMessages(['alasan_perubahan' => 'Data presensi yang sudah disetujui berubah. Isi satu alasan untuk perubahan pada pegawai terpilih.']);
                }
                if ($changed && Penggajian::query()->where('pegawai_id', $pegawaiId)->where('periode_bulan', Carbon::createFromFormat('Y-m', $data['periode_bulan'])->format('m-Y'))->exists()) {
                    $name = $employees->get($pegawaiId)->nama_lengkap;
                    throw ValidationException::withMessages(['alasan_perubahan' => "Presensi {$name} tidak bisa diubah karena worksheet gajinya sudah dibuat. Hapus draf gaji pegawai tersebut terlebih dahulu."]);
                }
                $history = $review?->riwayat_perubahan ?? [];
                if ($changed) {
                    $history[] = ['oleh' => $user->id, 'pada' => now()->toIso8601String(), 'alasan' => $reason,
                        'sebelum' => ['harian' => $review->persentase_harian, 'mingguan' => $review->persentase_mingguan, 'bulanan' => $review->persentase_bulanan],
                        'sesudah' => ['harian' => $values['daily'], 'mingguan' => $values['weekly'], 'bulanan' => $values['monthly'], 'status' => 'disetujui']];
                }
                PresensiPayrollReview::query()->updateOrCreate(
                    ['unit_sekolah_id' => $unit->id, 'pegawai_id' => $pegawaiId, 'periode_bulan' => $data['periode_bulan']],
                    ['persentase_harian' => $values['daily'], 'persentase_mingguan' => $values['weekly'], 'persentase_bulanan' => $values['monthly'],
                        'catatan_sumber' => $values['source'], 'status' => 'disetujui', 'disetujui_oleh' => $user->id,
                        'disetujui_pada' => now(), 'riwayat_perubahan' => $history]
                );
            }
        });

        return back()->with('message', count($calculated).' pegawai disetujui. Angka dihitung ulang dari data presensi terbaru.');
    }

    public function index(Request $request)
    {
        $user = $request->user();
        abort_unless($this->canManagePayroll($user), 403, 'Anda tidak memiliki akses untuk memeriksa presensi payroll.');

        $units = $this->canViewAllUnits($user)
            ? UnitSekolah::query()->orderBy('nama')->get(['id', 'nama', 'singkatan'])
            : UnitSekolah::query()->whereIn('id', $user->isPayrollOperator() ? $user->payrollUnitIds() : [$user->unit_sekolah_id])->orderBy('nama')->get(['id', 'nama', 'singkatan']);
        $request->validate([
            'unit' => ['nullable', 'integer', 'exists:unit_sekolah,id'],
            'bulan' => ['nullable', 'date_format:Y-m'],
        ]);

        $unitId = $request->filled('unit') ? $request->integer('unit') : null;
        if ($unitId && ! $units->contains('id', $unitId)) {
            abort(403, 'Unit tersebut tidak termasuk dalam akses Anda.');
        }
        $period = $request->input('bulan', now()->format('Y-m'));

        return inertia('Payroll/AttendanceReview', [
            'units' => $units,
            'unitId' => $unitId,
            'period' => $period,
        ]);
    }

    public function data(Request $request, Pegawai $pegawai, PresensiPayrollReviewDataService $service)
    {
        $user = $request->user();
        abort_unless($this->canManagePayroll($user), 403, 'Anda tidak memiliki akses untuk memeriksa presensi payroll.');
        $data = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'periode_bulan' => ['required', 'date_format:Y-m'],
        ]);
        $allowedUnitIds = $this->canViewAllUnits($user) ? UnitSekolah::query()->pluck('id')->all() : ($user->isPayrollOperator() ? $user->payrollUnitIds() : [$user->unit_sekolah_id]);
        abort_unless(in_array((int) $data['unit_sekolah_id'], array_map('intval', $allowedUnitIds), true), 403, 'Unit tersebut tidak termasuk dalam akses Anda.');
        abort_unless($pegawai->status_aktif === 'aktif' && $pegawai->units()->where('unit_sekolah.id', $data['unit_sekolah_id'])->exists(), 404, 'Pegawai tidak aktif atau tidak terdaftar pada unit yang dipilih.');

        $unit = UnitSekolah::query()->findOrFail($data['unit_sekolah_id']);

        return response()->json($service->forEmployee($pegawai, $unit, $data['periode_bulan']));
    }

    public function store(Request $request, PresensiPayrollReviewDataService $service)
    {
        abort_unless($this->canManagePayroll($request->user()), 403, 'Anda tidak memiliki akses untuk memeriksa presensi payroll.');
        $data = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'periode_bulan' => ['required', 'date_format:Y-m'],
            'pegawai_id' => ['required', 'integer', 'exists:pegawai,id'],
            'harian' => ['prohibited'],
            'mingguan' => ['prohibited'],
            'alasan_perubahan' => ['nullable', 'string', 'max:500'],
            'setujui' => ['required', 'boolean'],
        ]);
        $user = $request->user();
        $allowedUnitIds = $this->canViewAllUnits($user) ? UnitSekolah::query()->pluck('id')->all() : ($user->isPayrollOperator() ? $user->payrollUnitIds() : [$user->unit_sekolah_id]);
        abort_unless(in_array((int) $data['unit_sekolah_id'], array_map('intval', $allowedUnitIds), true), 403, 'Unit tersebut tidak termasuk dalam akses Anda.');
        abort_unless(Pegawai::query()->whereKey($data['pegawai_id'])->where('status_aktif', 'aktif')->whereHas('units', fn ($query) => $query->where('unit_sekolah.id', $data['unit_sekolah_id']))->exists(), 422, 'Pegawai tidak aktif atau tidak terdaftar pada unit yang dipilih.');

        $pegawai = Pegawai::query()->with(['jabatans', 'units'])->findOrFail($data['pegawai_id']);
        $unit = UnitSekolah::query()->findOrFail($data['unit_sekolah_id']);
        $calculated = $service->forEmployee($pegawai, $unit, $data['periode_bulan']);
        if ($data['setujui'] && $calculated['monthly'] === null) {
            return back()->withErrors(['attendance_review' => 'Belum ada data presensi yang bisa diperiksa untuk pegawai dan bulan ini. Periksa unit, jadwal, dan data presensinya.']);
        }
        $daily = collect($calculated['daily'])->map(fn ($value) => round((float) $value, 2))->all();
        $weekly = collect($calculated['weekly'])->map(fn ($value) => round((float) $value, 2))->all();
        $monthly = $calculated['monthly'] === null ? null : round((float) $calculated['monthly'], 2);

        DB::transaction(function () use ($data, $user, $daily, $weekly, $monthly, $calculated) {
            $review = PresensiPayrollReview::query()->where('unit_sekolah_id', $data['unit_sekolah_id'])
                ->where('pegawai_id', $data['pegawai_id'])->where('periode_bulan', $data['periode_bulan'])->lockForUpdate()->first();
            $newValues = ['persentase_harian' => $daily, 'persentase_mingguan' => $weekly, 'persentase_bulanan' => $monthly, 'catatan_sumber' => $calculated['source']];
            $history = $review?->riwayat_perubahan ?? [];
            $changedAfterApproval = $review && $review->status === 'disetujui'
                && ($review->persentase_harian !== $daily
                    || $review->persentase_mingguan !== $weekly
                    || (float) $review->persentase_bulanan !== (float) $monthly
                    || ! $data['setujui']);
            if ($changedAfterApproval) {
                if (trim((string) ($data['alasan_perubahan'] ?? '')) === '') {
                    throw ValidationException::withMessages(['alasan_perubahan' => 'Isi alasan perubahan karena data ini sudah disetujui.']);
                }
                if (Penggajian::query()->where('pegawai_id', $data['pegawai_id'])->where('periode_bulan', Carbon::createFromFormat('Y-m', $data['periode_bulan'])->format('m-Y'))->exists()) {
                    throw ValidationException::withMessages(['alasan_perubahan' => 'Presensi tidak bisa diubah karena worksheet gaji periode ini sudah dibuat. Hapus draf gaji pegawai ini terlebih dahulu, lalu ulangi pemeriksaan.']);
                }
                $history[] = ['oleh' => $user->id, 'pada' => now()->toIso8601String(), 'alasan' => trim($data['alasan_perubahan']), 'sebelum' => ['harian' => $review->persentase_harian, 'mingguan' => $review->persentase_mingguan, 'bulanan' => $review->persentase_bulanan], 'sesudah' => ['harian' => $daily, 'mingguan' => $weekly, 'bulanan' => $monthly, 'status' => $data['setujui'] ? 'disetujui' : 'draf']];
            }
            PresensiPayrollReview::query()->updateOrCreate(
                ['unit_sekolah_id' => $data['unit_sekolah_id'], 'pegawai_id' => $data['pegawai_id'], 'periode_bulan' => $data['periode_bulan']],
                $newValues + ['status' => $data['setujui'] ? 'disetujui' : 'draft', 'disetujui_oleh' => $data['setujui'] ? $user->id : null, 'disetujui_pada' => $data['setujui'] ? now() : null, 'riwayat_perubahan' => $history]
            );
        });

        return back()->with('message', $data['setujui'] ? 'Presensi disetujui. Angka diambil ulang dari catatan presensi terbaru.' : 'Pemeriksaan tersimpan sebagai draf.');
    }

    private function canManagePayroll($user): bool
    {
        return $user && ($user->can('manage_payroll') || $user->hasRole('superadmin') || $user->isPayrollOperator());
    }

    private function canViewAllUnits($user): bool
    {
        return $user && ($user->can('view_all_units') || $user->hasRole('superadmin'));
    }

    private function authorizedUnit(Request $request, int $unitId): UnitSekolah
    {
        $user = $request->user();
        abort_unless($this->canManagePayroll($user), 403, 'Anda tidak memiliki akses untuk memeriksa presensi payroll.');
        $allowedUnitIds = $this->canViewAllUnits($user)
            ? UnitSekolah::query()->pluck('id')->all()
            : ($user->isPayrollOperator() ? $user->payrollUnitIds() : [$user->unit_sekolah_id]);
        abort_unless(in_array($unitId, array_map('intval', $allowedUnitIds), true), 403, 'Unit tersebut tidak termasuk dalam akses Anda.');

        return UnitSekolah::query()->findOrFail($unitId);
    }

    private function normalize(array $values): array
    {
        ksort($values);

        return array_map(fn ($value) => $value === null ? null : round((float) $value, 2), $values);
    }
}
