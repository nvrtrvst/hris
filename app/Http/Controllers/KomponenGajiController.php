<?php

namespace App\Http\Controllers;

use App\Models\Jabatan;
use App\Models\KomponenGaji;
use App\Models\Pegawai;
use App\Models\StatusKepegawaian;
use App\Models\UnitSekolah;
use App\Services\MataPelajaranScope;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class KomponenGajiController extends Controller
{
    public function index()
    {
        $komponens = KomponenGaji::orderBy('urutan', 'asc')->get();
        $units = UnitSekolah::orderBy('nama')->get();
        $jabatans = Jabatan::orderBy('nama')->get(['id', 'nama']);
        $jabatanMappings = DB::table('komponen_jabatan')->get(['komponen_gaji_id', 'jabatan_id', 'nominal'])
            ->groupBy('komponen_gaji_id');
        $statusGroups = StatusKepegawaian::query()
            ->where('is_active', true)
            ->get(['kode', 'label', 'is_tetap', 'is_guru'])
            ->groupBy(fn ($status) => match (true) {
                (bool) $status->is_tetap => 'tetap',
                (bool) $status->is_guru => 'guru',
                default => 'non_guru',
            });
        $cakupanStatus = [
            'tetap' => $statusGroups->get('tetap', collect())->pluck('kode')->values(),
            'honorer' => StatusKepegawaian::where('is_active', true)->where('is_tetap', false)->pluck('kode')->values(),
            'guru' => $statusGroups->get('guru', collect())->pluck('kode')->values(),
            'non_guru' => $statusGroups->get('non_guru', collect())->pluck('kode')->values(),
        ];
        $jumlahPegawaiPerUnit = Pegawai::query()
            ->where('status_aktif', 'aktif')
            ->join('pegawai_unit', 'pegawai_unit.pegawai_id', '=', 'pegawai.id')
            ->select('pegawai_unit.unit_sekolah_id', DB::raw('count(distinct pegawai.id) as total'))
            ->groupBy('pegawai_unit.unit_sekolah_id')
            ->pluck('total', 'pegawai_unit.unit_sekolah_id');

        return inertia('Payroll/Komponen', [
            'komponens' => $komponens,
            'units' => $units,
            'jabatans' => $jabatans,
            'jabatanMappings' => $jabatanMappings,
            'cakupanStatus' => $cakupanStatus,
            'jumlahPegawaiPerUnit' => $jumlahPegawaiPerUnit,
        ]);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'nama' => 'required|string|max:255',
            'kode' => 'nullable|string|max:50',
            'tipe' => 'required|in:pendapatan,potongan',
            'jenis' => 'required|in:fixed,persentase,dinamis_kehadiran,dinamis_jam_mengajar,dinamis_masa_bakti,dinamis_lembur,dinamis_jabatan,dinamis_piket,dinamis_ekskul,dinamis_pengawasan,dinamis_pendidikan,lookup_reference',
            'payroll_reference_type_id' => [
                'nullable',
                'exists:payroll_reference_types,id',
                Rule::requiredIf(fn () => $request->input('jenis') === 'lookup_reference'),
            ],
            'mata_pelajaran_id' => [
                'nullable',
                'exists:mata_pelajaran,id',
                Rule::requiredIf(fn () => $request->input('jenis') === 'dinamis_ekskul'),
            ],
            'applies_to_status_kepegawaian' => 'nullable|in:tetap,honorer,guru,non_guru',
            'syarat_bayar_jam_mengajar' => 'nullable|in:semua_jadwal,hanya_hadir,hadir_harian,hadir_harian_pagi',
            'persentase_base' => 'nullable|in:taxable,gaji_pokok,total_pendapatan',
            'nilai_default' => 'nullable|numeric|min:0|max:9999999999999',
            'unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
            'is_taxable' => 'boolean',
            'is_active' => 'boolean',
            'urutan' => 'nullable|integer',
            'tampil_di_matrix' => 'boolean',
            'jabatan_nominals' => 'nullable|array',
            'jabatan_nominals.*.jabatan_id' => 'required|exists:jabatan,id',
            'jabatan_nominals.*.nominal' => 'required|numeric|min:0',
        ]);

        if (($validated['kode'] ?? null) === 'tunjangan_pendidikan' || $validated['jenis'] === 'dinamis_pendidikan') {
            if (($validated['kode'] ?? null) !== 'tunjangan_pendidikan' || $validated['jenis'] !== 'dinamis_pendidikan') {
                return back()->withErrors(['jenis' => 'Komponen Tunjangan Pendidikan harus memakai perhitungan Poin Pendidikan dan kode tunjangan_pendidikan.'])->withInput();
            }
            if (! empty($validated['unit_sekolah_id']) || ! empty($validated['applies_to_status_kepegawaian'])) {
                return back()->withErrors(['unit_sekolah_id' => 'Cakupan unit dan status Tunjangan Pendidikan diatur oleh master pendidikan dan unit utama pegawai.'])->withInput();
            }
        }

        if (($validated['jenis'] ?? null) === 'dinamis_ekskul') {
            app(MataPelajaranScope::class)->assertAvailable($validated['mata_pelajaran_id'], $validated['unit_sekolah_id'] ?? null);
        }

        if (($validated['jenis'] ?? null) !== 'lookup_reference') {
            $validated['payroll_reference_type_id'] = null;
        }
        if (($validated['jenis'] ?? null) !== 'dinamis_ekskul') {
            $validated['mata_pelajaran_id'] = null;
        }

        $validated['is_taxable'] = $request->has('is_taxable') ? $request->is_taxable : true;
        $validated['is_active'] = $request->has('is_active') ? $request->is_active : true;
        $validated['tampil_di_matrix'] = $request->has('tampil_di_matrix') ? $request->tampil_di_matrix : true;
        if ($validated['jenis'] === 'dinamis_pendidikan') {
            $validated['tampil_di_matrix'] = false;
        }
        if (! isset($validated['urutan'])) {
            $validated['urutan'] = 99;
        }

        $touchedMapping = $request->exists('jabatan_nominals');
        $jabatanNominals = $validated['jabatan_nominals'] ?? [];
        unset($validated['jabatan_nominals']);

        $komponen = KomponenGaji::create($validated);
        $this->syncJabatanNominals($komponen->id, $validated['jenis'] ?? null, $jabatanNominals, $touchedMapping);

        return redirect()->route('komponen-gaji.index')->with('message', 'Komponen Gaji berhasil ditambah.');
    }

    public function update(Request $request, $id)
    {
        $komponen = KomponenGaji::findOrFail($id);
        $validated = $request->validate([
            'nama' => 'required|string|max:255',
            'kode' => 'nullable|string|max:50',
            'tipe' => 'required|in:pendapatan,potongan',
            'jenis' => 'required|in:fixed,persentase,dinamis_kehadiran,dinamis_jam_mengajar,dinamis_masa_bakti,dinamis_lembur,dinamis_jabatan,dinamis_piket,dinamis_ekskul,dinamis_pengawasan,dinamis_pendidikan,lookup_reference',
            'payroll_reference_type_id' => [
                'nullable',
                'exists:payroll_reference_types,id',
                Rule::requiredIf(fn () => $request->input('jenis') === 'lookup_reference'),
            ],
            'mata_pelajaran_id' => [
                'nullable',
                'exists:mata_pelajaran,id',
                Rule::requiredIf(fn () => $request->input('jenis') === 'dinamis_ekskul'),
            ],
            'applies_to_status_kepegawaian' => 'nullable|in:tetap,honorer,guru,non_guru',
            'syarat_bayar_jam_mengajar' => 'nullable|in:semua_jadwal,hanya_hadir,hadir_harian,hadir_harian_pagi',
            'persentase_base' => 'nullable|in:taxable,gaji_pokok,total_pendapatan',
            'nilai_default' => 'nullable|numeric|min:0|max:9999999999999',
            'unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
            'is_taxable' => 'boolean',
            'is_active' => 'boolean',
            'urutan' => 'nullable|integer',
            'tampil_di_matrix' => 'boolean',
            'jabatan_nominals' => 'nullable|array',
            'jabatan_nominals.*.jabatan_id' => 'required|exists:jabatan,id',
            'jabatan_nominals.*.nominal' => 'required|numeric|min:0',
        ]);

        if ($komponen->kode === 'tunjangan_pendidikan' || ($validated['kode'] ?? null) === 'tunjangan_pendidikan' || $validated['jenis'] === 'dinamis_pendidikan') {
            if (($validated['kode'] ?? null) !== 'tunjangan_pendidikan' || $validated['jenis'] !== 'dinamis_pendidikan') {
                return back()->withErrors(['jenis' => 'Komponen Tunjangan Pendidikan harus memakai perhitungan Poin Pendidikan dan kode tunjangan_pendidikan.'])->withInput();
            }
            if (! empty($validated['unit_sekolah_id']) || ! empty($validated['applies_to_status_kepegawaian'])) {
                return back()->withErrors(['unit_sekolah_id' => 'Cakupan unit dan status Tunjangan Pendidikan diatur oleh master pendidikan dan unit utama pegawai.'])->withInput();
            }
        }

        if (($validated['jenis'] ?? null) === 'dinamis_ekskul') {
            app(MataPelajaranScope::class)->assertAvailable($validated['mata_pelajaran_id'], $validated['unit_sekolah_id'] ?? null);
        }

        if (($validated['jenis'] ?? null) !== 'lookup_reference') {
            $validated['payroll_reference_type_id'] = null;
        }
        if (($validated['jenis'] ?? null) !== 'dinamis_ekskul') {
            $validated['mata_pelajaran_id'] = null;
        }

        if (! isset($validated['tampil_di_matrix'])) {
            $validated['tampil_di_matrix'] = false;
        }
        if ($validated['jenis'] === 'dinamis_pendidikan') {
            $validated['tampil_di_matrix'] = false;
        }
        if (! isset($validated['urutan'])) {
            $validated['urutan'] = 99;
        }

        $touchedMapping = $request->exists('jabatan_nominals');
        $jabatanNominals = $validated['jabatan_nominals'] ?? [];
        unset($validated['jabatan_nominals']);

        $komponen->update($validated);
        $this->syncJabatanNominals($komponen->id, $validated['jenis'] ?? null, $jabatanNominals, $touchedMapping);

        return redirect()->route('komponen-gaji.index')->with('message', 'Komponen Gaji berhasil diupdate.');
    }

    public function destroy($id)
    {
        KomponenGaji::destroy($id);

        return redirect()->route('komponen-gaji.index')->with('message', 'Komponen Gaji dihapus.');
    }

    /**
     * Sinkronisasi nominal per jabatan (khusus jenis dinamis_jabatan).
     * Key tak dikirim = jangan sentuh. Jenis lain: mapping lama dibersihkan.
     */
    private function syncJabatanNominals(int $komponenId, ?string $jenis, $rows, bool $touched): void
    {
        if (! $touched) {
            return;
        }
        if ($jenis !== 'dinamis_jabatan' || empty($rows)) {
            DB::table('komponen_jabatan')->where('komponen_gaji_id', $komponenId)->delete();

            return;
        }

        $keep = [];
        foreach ($rows as $row) {
            if (empty($row['jabatan_id'])) {
                continue;
            }
            $jid = (int) $row['jabatan_id'];
            $keep[] = $jid;
            DB::table('komponen_jabatan')->updateOrInsert(
                ['komponen_gaji_id' => $komponenId, 'jabatan_id' => $jid],
                ['nominal' => $row['nominal'] ?? 0, 'updated_at' => now(), 'created_at' => now()]
            );
        }
        DB::table('komponen_jabatan')->where('komponen_gaji_id', $komponenId)
            ->whereNotIn('jabatan_id', $keep ?: [-1])->delete();
    }
}
