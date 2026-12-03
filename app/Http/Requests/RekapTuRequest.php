<?php

namespace App\Http\Requests;

use Carbon\Carbon;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

class RekapTuRequest extends FormRequest
{
    public function authorize(): bool
    {
        return (bool) $this->user()?->can('view_presensi');
    }

    public function rules(): array
    {
        return [
            'unit_sekolah_id' => 'required|integer|exists:unit_sekolah,id',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date|before_or_equal:today',
            'pegawai_id' => 'nullable|integer|exists:pegawai,id',
            'page' => 'nullable|integer|min:1',
            'include_details' => 'nullable|boolean',
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            if ($validator->errors()->has('start_date') || $validator->errors()->has('end_date')) {
                return;
            }
            if ($this->filled('start_date') && $this->filled('end_date')
                && Carbon::parse($this->input('start_date'))->diffInDays(Carbon::parse($this->input('end_date'))) > 30) {
                $validator->errors()->add('end_date', 'Pilih paling banyak 31 hari.');
            }
        });
    }

    public function messages(): array
    {
        return [
            'end_date.before_or_equal' => 'Tanggal akhir paling lambat hari ini. Hari mendatang belum dapat direkap.',
            'end_date.after_or_equal' => 'Tanggal akhir harus sama atau setelah tanggal mulai.',
        ];
    }
}
