<?php

namespace App\Http\Requests;

use Carbon\Carbon;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Validator;

class LaporanGenerateRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        $user = Auth::user();

        if (! $user) {
            return false;
        }

        $type = $this->input('type');

        if ($this->routeIs('laporan.penggajian', 'laporan.lemburan') || in_array($type, ['penggajian', 'lemburan'], true)) {
            return $user->can('view_payroll') || $user->isPayrollOperator();
        }

        return $user->can('view_presensi') || $user->can('view_dashboard');
    }

    /**
     * Get the validation rules that apply to the request.
     */
    public function rules(): array
    {
        return [
            'type' => 'required|in:presensi,penggajian,lemburan,rekap_mengajar,rekap_kehadiran,rekap_kehadiran_harian,detail_harian,mengajar_harian',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
            'unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
            'jenis_filter' => 'nullable|in:pendidik,kependidikan',
            'tipe_filter' => 'nullable|in:kantor,mengajar',
            'status_filter' => 'nullable|in:hadir,telat,sakit,izin,cuti,alpa',
            'jadwal_filter' => 'nullable|in:mengajar,piket,ekskul,shift_satpam,shift_kebersihan,pengawas_ujian,lainnya',
            'lembur_status' => 'nullable|in:semua,pending,disetujui,ditolak',
            'search' => 'nullable|string|max:100',
        ];
    }

    /**
     * Get custom messages for validator errors.
     */
    public function messages(): array
    {
        return [
            'type.in' => 'Tipe laporan harus salah satu dari: presensi, penggajian, lemburan, rekap_mengajar, rekap_kehadiran, rekap_kehadiran_harian, detail_harian, mengajar_harian',
            'start_date.required' => 'Tanggal awal harus diisi',
            'end_date.required' => 'Tanggal akhir harus diisi',
            'end_date.after_or_equal' => 'Tanggal akhir harus sama atau setelah tanggal awal',
            'unit_sekolah_id.exists' => 'Unit sekolah tidak ditemukan',
            'jenis_filter.in' => 'Jenis pegawai harus salah satu dari: pendidik, kependidikan',
            'tipe_filter.in' => 'Tipe presensi harus salah satu dari: kantor, mengajar',
            'status_filter.in' => 'Status harus salah satu dari: hadir, telat, sakit, izin, cuti, alpa',
            'jadwal_filter.in' => 'Jenis jadwal harus salah satu dari: mengajar, piket, ekskul, shift_satpam, shift_kebersihan, pengawas_ujian, lainnya',
            'lembur_status.in' => 'Status lembur harus salah satu dari: semua, pending, disetujui, ditolak',
            'search.max' => 'Kata kunci pencarian maksimal 100 karakter',
        ];
    }

    /**
     * Rekap Kehadiran Harian (matriks) maksimal 31 hari per generate —
     * kolom per tanggal, lebar Excel/PDF & memori DOMPDF terbatas.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            if (! in_array($this->input('type'), ['rekap_kehadiran_harian', 'detail_harian', 'mengajar_harian'])) {
                return;
            }
            if (! $this->filled('start_date') || ! $this->filled('end_date')) {
                return;
            }

            $start = Carbon::parse($this->input('start_date'));
            $end = Carbon::parse($this->input('end_date'));
            if (abs($end->diffInDays($start)) > 30) {
                $validator->errors()->add('end_date', 'Laporan ini maksimal 31 hari per generate. Pecah periode menjadi beberapa generate.');
            }
        });
    }
}
