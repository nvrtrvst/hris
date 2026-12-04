<?php

namespace App\Http\Controllers;

use App\Helpers\DownloadFilename;
use App\Http\Controllers\Concerns\ScopesPimpinan;
use App\Http\Requests\PresensiGuruReportRequest;
use App\Models\AuditLog;
use App\Models\Jadwal;
use App\Models\Pegawai;
use App\Models\PiketTugasOverride;
use App\Models\UnitSekolah;
use App\Services\LaporanPdfService;
use App\Services\PresensiGuruReportService;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Inertia\Inertia;

class LaporanPresensiGuruController extends Controller
{
    use ScopesPimpinan;

    public function index(Request $request)
    {
        $user = $request->user();
        abort_unless($user?->can('view_presensi'), 403);

        $units = $this->units($user);
        $unitIds = $units->pluck('id')->all();

        $gurus = $this->gurus($user, $unitIds)->map(fn (Pegawai $pegawai) => [
            'id' => $pegawai->id,
            'nama' => $pegawai->nama_lengkap,
            'unit_ids' => $pegawai->units->pluck('id')->values()->all(),
            'unit_label' => $pegawai->units->pluck('nama')->implode(', '),
        ])->values();

        $years = Jadwal::whereIn('unit_sekolah_id', $unitIds)
            ->where('jenis_jadwal', 'mengajar')
            ->distinct()
            ->orderByDesc('tahun_ajaran')
            ->pluck('tahun_ajaran')
            ->filter()
            ->values();

        $now = Carbon::now();
        $defaultYear = $years->first() ?? ($now->month >= 7
            ? $now->year.'/'.($now->year + 1)
            : ($now->year - 1).'/'.$now->year);

        return Inertia::render('Laporan/PresensiGuru', [
            'units' => $units,
            'gurus' => $gurus,
            'years' => $years,
            'defaults' => [
                'unit_sekolah_id' => $units->first()?->id,
                'pegawai_id' => $gurus->first()['id'] ?? null,
                'periode' => $now->format('Y-m'),
                'tahun_ajaran' => $defaultYear,
                'semester' => $now->month >= 7 ? 1 : 2,
            ],
        ]);
    }

    public function preview(PresensiGuruReportRequest $request, PresensiGuruReportService $service)
    {
        $pegawai = $this->authorizedPegawai($request);

        return response()->json($service->build(
            $pegawai,
            UnitSekolah::findOrFail($request->validated('unit_sekolah_id')),
            $request->validated('periode'),
            $request->validated('tahun_ajaran'),
            (int) $request->validated('semester'),
        ));
    }

    public function pdf(PresensiGuruReportRequest $request, PresensiGuruReportService $service)
    {
        $pegawai = $this->authorizedPegawai($request);
        $unit = UnitSekolah::findOrFail($request->validated('unit_sekolah_id'));
        $data = $service->build(
            $pegawai,
            $unit,
            $request->validated('periode'),
            $request->validated('tahun_ajaran'),
            (int) $request->validated('semester'),
        );

        $kopData = app(LaporanPdfService::class)->kopData($unit->id);
        $data['kop'] = $kopData['kop'];
        $data['logoPath'] = $kopData['logoPath'];

        return Pdf::loadView('exports.pdf-presensi-guru', $data)
            ->setPaper('A4', 'landscape')
            ->download(DownloadFilename::person('Presensi_Pegawai', $pegawai, $request->validated('periode'), 'pdf'));
    }

    public function updateTugas(Request $request)
    {
        $user = $request->user();
        abort_unless($user?->can('manage_tugas_piket'), 403);

        $validated = $request->validate([
            'unit_sekolah_id' => 'required|integer|exists:unit_sekolah,id',
            'pegawai_id' => 'required|integer|exists:pegawai,id',
            'tanggal' => 'required|date',
            'ada_amanat' => 'required|boolean',
            'tersampaikan' => 'nullable|boolean',
            'catatan' => 'nullable|string|max:500',
        ]);

        $unit = UnitSekolah::findOrFail($validated['unit_sekolah_id']);
        $pegawai = Pegawai::with('units')->findOrFail($validated['pegawai_id']);

        abort_unless($pegawai->units->contains('id', $unit->id), 403, 'Pegawai tidak berada di unit ini.');

        if ($user->unit_sekolah_id && ! $user->can('view_all_units')
            && (int) $user->unit_sekolah_id !== (int) $unit->id) {
            abort(403, 'Unit tidak sesuai dengan akses Anda.');
        }

        if ($this->isPimpinanReadOnly($user) && ! $this->isKepsek($user)
            && (int) $pegawai->atasan_langsung_id !== (int) $user->pegawai?->id) {
            abort(403, 'Pegawai bukan bawahan langsung Anda.');
        }

        $override = PiketTugasOverride::firstOrNew([
            'pegawai_id' => $pegawai->id,
            'tanggal' => $validated['tanggal'],
        ]);
        $old = $override->exists ? $override->only(['ada_amanat', 'tersampaikan', 'catatan']) : null;

        $override->fill([
            'unit_sekolah_id' => $unit->id,
            'ada_amanat' => (bool) $validated['ada_amanat'],
            'tersampaikan' => (bool) $validated['ada_amanat'] && (bool) ($validated['tersampaikan'] ?? false),
            'catatan' => $validated['catatan'] ?? null,
            'created_by' => $override->created_by ?? $user->id,
            'updated_by' => $user->id,
        ]);
        $override->save();

        AuditLog::log($override, 'ubah_tugas_piket', $old, $override->only(['ada_amanat', 'tersampaikan', 'catatan']));

        return back()->with('message', 'Tugas piket berhasil diperbarui.');
    }

    private function units($user)
    {
        if ($user->can('view_all_units')) {
            return UnitSekolah::orderBy('nama')->get(['id', 'nama']);
        }

        if ($user->unit_sekolah_id) {
            return UnitSekolah::whereKey($user->unit_sekolah_id)->get(['id', 'nama']);
        }

        return UnitSekolah::whereIn('id', $user->pegawai?->units->pluck('id') ?? [])->get(['id', 'nama']);
    }

    private function gurus($user, array $unitIds)
    {
        $query = Pegawai::query()
            ->where('status_aktif', 'aktif')
            ->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $unitIds))
            ->with(['units:id,nama', 'jabatans:id,nama'])
            ->orderBy('nama_lengkap');

        if ($this->isPimpinanReadOnly($user) && ! $this->isKepsek($user)) {
            $query->where('atasan_langsung_id', $user->pegawai?->id);
        }

        return $query->get(['id', 'nama_lengkap']);
    }

    private function authorizedPegawai(PresensiGuruReportRequest $request): Pegawai
    {
        $user = $request->user();
        $unitId = (int) $request->validated('unit_sekolah_id');
        $pegawai = Pegawai::with('units')->findOrFail($request->validated('pegawai_id'));

        if (! $pegawai->units->contains('id', $unitId)) {
            abort(403, 'Pegawai tidak berada di unit yang dipilih.');
        }

        if ($user->can('view_all_units')) {
            return $pegawai;
        }

        if ($user->unit_sekolah_id && (int) $user->unit_sekolah_id !== $unitId) {
            abort(403, 'Unit tidak sesuai dengan akses Anda.');
        }

        if ($this->isPimpinanReadOnly($user) && ! $this->isKepsek($user)
            && (int) $pegawai->atasan_langsung_id !== (int) $user->pegawai?->id) {
            abort(403, 'Pegawai bukan bawahan langsung Anda.');
        }

        return $pegawai;
    }
}
