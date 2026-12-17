<?php

namespace App\Http\Controllers;

use App\Exports\PayrollPreparationExport;
use App\Exports\PayrollPreparationWorksheetExport;
use App\Http\Requests\StorePayrollPreparationRequest;
use App\Models\EducationLevel;
use App\Models\Jadwal;
use App\Models\PayrollPreparation;
use App\Models\Pegawai;
use App\Models\Presensi;
use App\Models\UnitEducationRate;
use App\Models\UnitSekolah;
use App\Services\PayrollPreparationCalculator;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Maatwebsite\Excel\Facades\Excel;

class PayrollPreparationController extends Controller
{
    public function index(Request $request)
    {
        $filters = $request->validate([
            'unit' => ['nullable', 'integer', 'min:1'],
            'period' => ['nullable', 'date_format:Y-m'],
            'pegawai' => ['nullable', 'integer', 'min:1'],
            'tahun_ajaran' => ['nullable', 'string', 'max:10'],
            'semester' => ['nullable', 'integer', 'in:1,2'],
        ]);
        $user = $request->user();
        $scope = $user->can('view_all_units') ? null : ($user->isPayrollOperator() ? array_map('intval', $user->payrollUnitIds()) : array_filter([(int) $user->unit_sekolah_id]));
        $units = UnitSekolah::query()->when($scope !== null, fn ($q) => $q->whereIn('id', $scope))->orderBy('nama')->get(['id', 'nama', 'durasi_jp']);
        $unitId = (int) ($filters['unit'] ?? $units->first()?->id);
        abort_unless($units->contains('id', $unitId), 403, 'Unit tidak tersedia untuk akun ini.');
        $period = $filters['period'] ?? now()->format('Y-m');
        $employees = Pegawai::forUnit($unitId)->where('status_aktif', 'aktif')->orderBy('nama_lengkap')->get(['id', 'nama_lengkap', 'pendidikan_terakhir']);
        $employee = isset($filters['pegawai']) ? $employees->firstWhere('id', (int) $filters['pegawai']) : null;
        abort_if(isset($filters['pegawai']) && ! $employee, 404);
        $sources = $employee ? $this->sources($unitId, $employee, $period, $filters) : null;
        $latestIds = PayrollPreparation::where('unit_sekolah_id', $unitId)->whereDate('period', $period.'-01')
            ->selectRaw('MAX(id)')->groupBy('pegawai_id');
        $worksheet = PayrollPreparation::whereIn('id', $latestIds)->orderBy('pegawai_id')->get();
        $identities = Pegawai::whereIn('id', $worksheet->pluck('pegawai_id'))
            ->with(['jabatans' => fn ($q) => $q->wherePivot('unit_sekolah_id', $unitId)])
            ->get(['id', 'status_kepegawaian'])->keyBy('id');
        $worksheet->each(function ($row) use ($identities) {
            $person = $identities->get($row->pegawai_id);
            $row->setAttribute('job', $person?->jabatans->pluck('nama')->unique()->implode(', ') ?: 'Jabatan belum diisi');
            $row->setAttribute('category', $person?->status_kepegawaian ?: 'Belum diisi');
        });

        return inertia('Payroll/Preparation', [
            'units' => $units, 'employees' => $employees,
            'filters' => array_merge($filters, ['unit' => $unitId, 'period' => $period]),
            'sources' => $sources,
            'worksheet' => $worksheet,
            'preparations' => PayrollPreparation::where('unit_sekolah_id', $unitId)->whereDate('period', $period.'-01')->latest('id')->paginate(20)->withQueryString(),
        ]);
    }

    public function store(StorePayrollPreparationRequest $request, PayrollPreparationCalculator $calculator)
    {
        $input = $request->validated();
        $unitId = (int) $input['unit'];
        $this->assertUnit($request, $unitId);
        $employee = Pegawai::forUnit($unitId)->where('status_aktif', 'aktif')->find($input['pegawai']);
        if (! $employee) {
            throw ValidationException::withMessages(['pegawai' => 'Pegawai tidak aktif atau tidak terdaftar pada unit ini. Pilih kembali unit dan pegawai.']);
        }
        $sources = $this->sources($unitId, $employee, $input['period'], $input);
        if ($sources['education_points'] === null || $sources['point_rate'] === null) {
            throw ValidationException::withMessages(['pegawai' => $employee->nama_lengkap.': lengkapi pendidikan di profil serta poin dan tarif di Penggajian → Pendidikan.']);
        }
        if ($input['scheme'] === 'guru' && ($sources['weekly_workload'] === null || bccomp($sources['weekly_workload'], '0', 4) <= 0)) {
            $reason = $sources['schedule_issue'] ?: ($sources['jp_minutes'] <= 0
                ? 'Durasi satu JP belum diatur. Lengkapi durasi JP pada pengaturan unit sekolah.'
                : 'Jadwal mengajar belum ditemukan untuk tahun ajaran dan semester ini. Pilih periode jadwal yang sesuai atau lengkapi jadwal pegawai.');
            throw ValidationException::withMessages(['tahun_ajaran' => $employee->nama_lengkap.': '.$reason]);
        }
        $input['workload'] = $input['scheme'] === 'guru' ? $sources['weekly_workload'] : $input['workload'];
        $input = array_merge($input, array_intersect_key($sources, array_flip(['education_points', 'point_rate', 'transport_dates'])));
        PayrollPreparation::create([
            'unit_sekolah_id' => $unitId, 'pegawai_id' => $employee->id,
            'period' => $input['period'].'-01', 'scheme' => $input['scheme'], 'created_by' => $request->user()->id,
            'snapshot' => ['version' => 1, 'employee_name' => $employee->nama_lengkap, 'unit_name' => UnitSekolah::findOrFail($unitId)->nama, 'attendance_source' => 'manual', 'input' => $input, 'sources' => $sources, 'result' => $calculator->calculate($input)],
        ]);

        return back()->with('message', 'Simulasi tersimpan. Payroll aktif tidak berubah. Versi sebelumnya tetap tersedia.');
    }

    public function destroy(Request $request, PayrollPreparation $preparation)
    {
        $this->assertUnit($request, (int) $preparation->unit_sekolah_id);
        $preparation->delete();

        return back()->with('message', 'Simulasi dihapus.');
    }

    public function export(Request $request, PayrollPreparation $preparation)
    {
        $this->assertUnit($request, (int) $preparation->unit_sekolah_id);

        return Excel::download(new PayrollPreparationExport($preparation->snapshot), 'Simulasi_Payroll_'.$preparation->id.'.xlsx');
    }

    public function exportWorksheet(Request $request)
    {
        $input = $request->validate(['unit' => ['required', 'integer', 'exists:unit_sekolah,id'], 'period' => ['required', 'date_format:Y-m']]);
        $this->assertUnit($request, (int) $input['unit']);
        $ids = PayrollPreparation::where('unit_sekolah_id', $input['unit'])->whereDate('period', $input['period'].'-01')->selectRaw('MAX(id)')->groupBy('pegawai_id');
        $rows = PayrollPreparation::whereIn('id', $ids)->orderBy('pegawai_id')->get();

        return Excel::download(new PayrollPreparationWorksheetExport($rows, $input['period']), 'Simulasi_Payroll_Gabungan_'.$input['period'].'.xlsx');
    }

    private function assertUnit(Request $request, int $unitId): void
    {
        $user = $request->user();
        $ids = $user->isPayrollOperator() ? array_map('intval', $user->payrollUnitIds()) : [(int) $user->unit_sekolah_id];
        abort_unless($user->can('view_all_units') || in_array($unitId, $ids, true), 403, 'Tidak berhak mengelola unit ini.');
    }

    private function sources(int $unitId, Pegawai $employee, string $period, array $filters): array
    {
        $start = Carbon::createFromFormat('!Y-m', $period);
        $end = $start->copy()->endOfMonth();
        $level = EducationLevel::where('kode', EducationLevel::canonicalCode($employee->pendidikan_terakhir))->first();
        $rate = UnitEducationRate::where('unit_sekolah_id', $unitId)->whereDate('berlaku_mulai', '<=', $start)->orderByDesc('berlaku_mulai')->first();
        $dates = Presensi::where('unit_sekolah_id', $unitId)->where('pegawai_id', $employee->id)
            ->whereBetween('tanggal', [$start->toDateString(), min($end->toDateString(), now()->toDateString())])
            ->whereIn('status', ['hadir', 'telat'])->whereNotNull('jam_masuk')
            ->where(fn ($q) => $q->where('is_lembur', false)->orWhereNull('is_lembur')->orWhere('lembur_status', 'disetujui'))
            ->select('tanggal')->distinct()->orderBy('tanggal')->pluck('tanggal')->map(fn ($date) => substr((string) $date, 0, 10))->values()->all();
        $schedules = collect();
        if (! empty($filters['tahun_ajaran']) && ! empty($filters['semester'])) {
            $schedules = Jadwal::where('pegawai_id', $employee->id)->where('unit_sekolah_id', $unitId)
                ->with('pegawaiMapel.mataPelajaran')
                ->where('jenis_jadwal', 'mengajar')->where('tahun_ajaran', $filters['tahun_ajaran'])->where('semester', $filters['semester'])
                ->orderBy('hari')->orderBy('jam_mulai')->get(['id', 'pegawai_mapel_id', 'hari', 'jam_mulai', 'jam_selesai', 'kelas_label']);
        }
        $duration = (int) UnitSekolah::findOrFail($unitId)->durasi_jp;
        $seconds = 0;
        $scheduleIssue = null;
        $lastEndByDay = [];
        foreach ($schedules as $schedule) {
            $startTime = Carbon::parse($schedule->jam_mulai);
            $endTime = Carbon::parse($schedule->jam_selesai);
            if ($endTime->lessThanOrEqualTo($startTime) || (isset($lastEndByDay[$schedule->hari]) && $startTime->lessThan($lastEndByDay[$schedule->hari]))) {
                $scheduleIssue = 'Ada jadwal tumpang tindih atau jam selesai tidak valid. Perbaiki jadwal sebelum menghitung honor guru.';
            }
            $lastEndByDay[$schedule->hari] = $endTime;
            $seconds += max(0, $startTime->diffInSeconds($endTime, false));
        }

        return [
            'education' => $employee->pendidikan_terakhir, 'education_points' => $level?->poin,
            'point_rate' => $rate?->tarif_per_poin, 'rate_effective_date' => $rate?->berlaku_mulai?->toDateString(),
            'transport_dates' => $dates, 'transport_cutoff' => min($end->toDateString(), now()->toDateString()),
            'weekly_workload' => $duration > 0 && $scheduleIssue === null ? bcdiv((string) $seconds, (string) ($duration * 60), 4) : null,
            'schedule_issue' => $scheduleIssue,
            'jp_minutes' => $duration, 'schedules' => $schedules->toArray(),
        ];
    }
}
