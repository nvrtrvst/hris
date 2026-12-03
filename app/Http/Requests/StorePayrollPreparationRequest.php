<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StorePayrollPreparationRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('manage_payroll') ?? false;
    }

    public function rules(): array
    {
        $rules = [
            'unit' => ['required', 'integer', 'exists:unit_sekolah,id'],
            'pegawai' => ['required', 'integer', 'exists:pegawai,id'],
            'period' => ['required', 'date_format:Y-m'],
            'scheme' => ['required', Rule::in(['tu', 'guru'])],
            'tahun_ajaran' => ['required_if:scheme,guru', 'nullable', 'string', 'max:10'],
            'semester' => ['required_if:scheme,guru', 'nullable', 'integer', Rule::in([1, 2])],
            'workload' => ['required_if:scheme,tu', 'nullable', 'numeric', 'min:0', 'max:1000', 'decimal:0,4'],
            'attendance_percent' => ['required', 'numeric', 'between:0,100', 'decimal:0,4'],
            'tenure_points' => ['required', 'integer', 'between:0,100'],
            'notes' => ['required', 'string', 'min:10', 'max:2000'],
            'deduction_reason' => ['nullable', Rule::requiredIf(fn () => is_numeric($this->other_deduction) && (float) $this->other_deduction > 0), 'string', 'max:500'],
        ];
        foreach (['honor_rate', 'transport_rate', 'position_allowance', 'operational_allowance', 'education_allowance', 'homeroom_allowance', 'other_deduction'] as $field) {
            $rules[$field] = ['required', 'numeric', 'between:0,999999999', 'decimal:0,2'];
        }

        return $rules;
    }

    public function attributes(): array
    {
        return [
            'unit' => 'unit sekolah', 'pegawai' => 'pegawai', 'period' => 'bulan gaji',
            'scheme' => 'skema TU/Guru', 'tahun_ajaran' => 'tahun ajaran', 'semester' => 'semester',
            'workload' => 'beban kerja TU', 'attendance_percent' => 'persentase kehadiran',
            'tenure_points' => 'poin masa bakti', 'notes' => 'dasar penetapan',
            'honor_rate' => 'tarif honor', 'transport_rate' => 'tarif transport',
            'position_allowance' => 'tunjangan jabatan', 'operational_allowance' => 'tunjangan operasional',
            'education_allowance' => 'tunjangan pendidikan tambahan', 'homeroom_allowance' => 'tunjangan wali kelas',
            'other_deduction' => 'potongan lain', 'deduction_reason' => 'alasan potongan',
        ];
    }

    public function messages(): array
    {
        return [
            'required' => 'Isi :attribute sebelum menyimpan.',
            'required_if' => 'Isi :attribute untuk skema yang dipilih.',
            'deduction_reason.required' => 'Tuliskan alasan karena ada potongan lain yang mengurangi gaji.',
            'numeric' => ':attribute harus berupa angka. Jangan masukkan Rp atau pemisah ribuan.',
            'integer' => ':attribute harus berupa bilangan bulat.',
            'exists' => ':attribute tidak ditemukan. Muat ulang halaman dan pilih kembali.',
            'in' => 'Pilih :attribute dari pilihan yang tersedia.',
            'decimal' => 'Periksa :attribute. Jumlah angka di belakang koma terlalu banyak.',
            'between' => ':attribute harus antara :min dan :max.',
            'min' => ':attribute minimal :min.', 'max' => ':attribute maksimal :max.',
            'notes.min' => 'Jelaskan dasar penetapan minimal 10 karakter, misalnya sumber rekap dan penetapan poin.',
            'date_format' => 'Format :attribute tidak sesuai. Pilih bulan dan tahun melalui isian yang tersedia.',
            'string' => ':attribute harus berupa teks.',
        ];
    }
}
