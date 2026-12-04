<?php

namespace App\Http\Controllers;

use App\Models\Pegawai;
use App\Models\Penggajian;
use App\Models\PresensiPayrollReview;
use App\Models\UnitSekolah;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class PresensiPayrollReviewController extends Controller
{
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
        $scopeUnitIds = $unitId ? [$unitId] : $units->pluck('id')->all();
        $employees = $scopeUnitIds ? Pegawai::query()->where('status_aktif', 'aktif')
            ->whereHas('units', fn ($query) => $query->whereIn('unit_sekolah.id', $scopeUnitIds))
            ->with(['jabatans:id,nama,is_guru', 'units:id'])
            ->orderBy('nama_lengkap')->get(['id', 'nama_lengkap', 'status_kepegawaian']) : collect();

        $reviews = $scopeUnitIds ? PresensiPayrollReview::query()->with('penyetuju:id,name')->whereIn('unit_sekolah_id', $scopeUnitIds)->where('periode_bulan', $period)->get()->keyBy(fn ($review) => $review->unit_sekolah_id.':'.$review->pegawai_id) : collect();
        $days = $this->periodDays($period);
        $weeks = collect($days)->groupBy(fn ($day) => $day['minggu']);

        return inertia('Payroll/AttendanceReview', [
            'units' => $units,
            'unitId' => $unitId,
            'canPickAll' => $this->canViewAllUnits($user),
            'period' => $period,
            'weeks' => $weeks->map(fn ($week, $number) => ['number' => (int) $number, 'days' => $week->values()])->values(),
            'employees' => $employees->map(function ($employee) use ($reviews, $unitId) {
                $reviewUnit = $unitId ? $employee->units->firstWhere('id', $unitId) : ($employee->units->first(fn ($unit) => (bool) $unit->pivot->is_primary) ?? $employee->units->first());
                $reviewUnitId = $reviewUnit?->id;
                $review = $reviewUnitId ? $reviews->get($reviewUnitId.':'.$employee->id) : null;

                return [
                    'id' => $employee->id,
                    'reviewUnitId' => $reviewUnitId,
                    'name' => $employee->nama_lengkap,
                    'group' => $employee->jabatans->contains('is_guru', true) ? 'Guru' : 'TU',
                    'daily' => $review?->persentase_harian ?? [],
                    'weekly' => $review?->persentase_mingguan ?? [],
                    'monthly' => $review?->persentase_bulanan,
                    'status' => $review?->status ?? 'belum_diperiksa',
                    'approvedAt' => $review?->disetujui_pada?->toIso8601String(),
                    'approver' => $review?->penyetuju?->name,
                    'sourceNote' => $review?->catatan_sumber ?? '',
                ];
            })->values(),
        ]);
    }

    public function store(Request $request)
    {
        abort_unless($this->canManagePayroll($request->user()), 403, 'Anda tidak memiliki akses untuk memeriksa presensi payroll.');
        $data = $request->validate([
            'unit_sekolah_id' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'periode_bulan' => ['required', 'date_format:Y-m'],
            'pegawai_id' => ['required', 'integer', 'exists:pegawai,id'],
            'harian' => ['present', 'array'],
            'harian.*' => ['nullable', 'numeric', 'between:0,100'],
            'mingguan' => ['present', 'array'],
            'mingguan.*' => ['nullable', 'numeric', 'between:0,100'],
            'catatan_sumber' => ['nullable', 'string', 'max:500'],
            'alasan_perubahan' => ['nullable', 'string', 'max:500'],
            'setujui' => ['required', 'boolean'],
        ]);
        $user = $request->user();
        $allowedUnitIds = $this->canViewAllUnits($user) ? UnitSekolah::query()->pluck('id')->all() : ($user->isPayrollOperator() ? $user->payrollUnitIds() : [$user->unit_sekolah_id]);
        abort_unless(in_array((int) $data['unit_sekolah_id'], array_map('intval', $allowedUnitIds), true), 403, 'Unit tersebut tidak termasuk dalam akses Anda.');
        abort_unless(Pegawai::query()->whereKey($data['pegawai_id'])->where('status_aktif', 'aktif')->whereHas('units', fn ($query) => $query->where('unit_sekolah.id', $data['unit_sekolah_id']))->exists(), 422, 'Pegawai tidak aktif atau tidak terdaftar pada unit yang dipilih.');

        $validDates = collect($this->periodDays($data['periode_bulan']))->pluck('date')->flip();
        if (collect(array_keys($data['harian']))->contains(fn ($date) => ! $validDates->has($date))) {
            return back()->withErrors(['harian' => 'Tanggal PH harus hari kerja dalam bulan yang dipilih.']);
        }
        $weekCount = collect($this->periodDays($data['periode_bulan']))->max('minggu');
        if (collect(array_keys($data['mingguan']))->contains(fn ($week) => ! ctype_digit((string) $week) || (int) $week < 1 || (int) $week > $weekCount)) {
            return back()->withErrors(['mingguan' => 'Minggu yang diisi tidak sesuai dengan periode.']);
        }

        $weekly = collect($data['mingguan'])->filter(fn ($value) => $value !== null && $value !== '')->map(fn ($value) => round((float) $value, 2))->values();
        if ($data['setujui'] && $weekly->isEmpty()) {
            return back()->withErrors(['mingguan' => 'Isi persentase minggu pada lembar presensi yang sudah diperiksa sebelum menyetujui.']);
        }
        $monthly = $weekly->isEmpty() ? null : round($weekly->avg(), 2);

        DB::transaction(function () use ($data, $user, $weekly, $monthly) {
            $review = PresensiPayrollReview::query()->where('unit_sekolah_id', $data['unit_sekolah_id'])
                ->where('pegawai_id', $data['pegawai_id'])->where('periode_bulan', $data['periode_bulan'])->lockForUpdate()->first();
            $daily = collect($data['harian'])->map(fn ($value) => $value === null || $value === '' ? null : round((float) $value, 2))->all();
            $newValues = ['persentase_harian' => $daily, 'persentase_mingguan' => $weekly->all(), 'persentase_bulanan' => $monthly, 'catatan_sumber' => trim((string) ($data['catatan_sumber'] ?? '')) ?: null];
            $history = $review?->riwayat_perubahan ?? [];
            $changedAfterApproval = $review && $review->status === 'disetujui'
                && ($review->persentase_harian !== $daily
                    || $review->persentase_mingguan !== $weekly->all()
                    || (float) $review->persentase_bulanan !== (float) $monthly
                    || ! $data['setujui']);
            if ($changedAfterApproval) {
                if (trim((string) ($data['alasan_perubahan'] ?? '')) === '') {
                    throw ValidationException::withMessages(['alasan_perubahan' => 'Isi alasan perubahan karena data ini sudah disetujui.']);
                }
                if (Penggajian::query()->where('pegawai_id', $data['pegawai_id'])->where('periode_bulan', Carbon::createFromFormat('Y-m', $data['periode_bulan'])->format('m-Y'))->exists()) {
                    throw ValidationException::withMessages(['alasan_perubahan' => 'Presensi tidak bisa diubah karena worksheet gaji periode ini sudah dibuat. Hapus draf gaji pegawai ini terlebih dahulu, lalu ulangi pemeriksaan.']);
                }
                $history[] = ['oleh' => $user->id, 'pada' => now()->toIso8601String(), 'alasan' => trim($data['alasan_perubahan']), 'sebelum' => ['harian' => $review->persentase_harian, 'mingguan' => $review->persentase_mingguan, 'bulanan' => $review->persentase_bulanan], 'sesudah' => ['harian' => $daily, 'mingguan' => $weekly->all(), 'bulanan' => $monthly, 'status' => $data['setujui'] ? 'disetujui' : 'draf']];
            }
            PresensiPayrollReview::query()->updateOrCreate(
                ['unit_sekolah_id' => $data['unit_sekolah_id'], 'pegawai_id' => $data['pegawai_id'], 'periode_bulan' => $data['periode_bulan']],
                $newValues + ['status' => $data['setujui'] ? 'disetujui' : 'draft', 'disetujui_oleh' => $data['setujui'] ? $user->id : null, 'disetujui_pada' => $data['setujui'] ? now() : null, 'riwayat_perubahan' => $history]
            );
        });

        return back()->with('message', $data['setujui'] ? 'Presensi pegawai disetujui. Persentase bulanan dihitung dari rata-rata minggu yang terisi.' : 'Perubahan presensi tersimpan sebagai draf.');
    }

    private function periodDays(string $period): array
    {
        $start = Carbon::createFromFormat('Y-m', $period)->startOfMonth();
        $end = $start->copy()->endOfMonth();
        $days = [];
        for ($date = $start->copy(); $date->lte($end); $date->addDay()) {
            if ($date->isWeekend()) {
                continue;
            }
            $offset = (int) $start->dayOfWeekIso;
            $weekNumber = max(1, (int) floor(($date->day + $offset - 2) / 7));
            $days[] = ['date' => $date->toDateString(), 'label' => $date->locale('id')->translatedFormat('D, j M'), 'minggu' => $weekNumber];
        }

        return $days;
    }

    private function canManagePayroll($user): bool
    {
        return $user && ($user->can('manage_payroll') || $user->hasRole('superadmin') || $user->isPayrollOperator());
    }

    private function canViewAllUnits($user): bool
    {
        return $user && ($user->can('view_all_units') || $user->hasRole('superadmin'));
    }
}
