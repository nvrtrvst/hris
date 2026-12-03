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
            'deduction_reason' => ['nullable', 'required_unless:other_deduction,0', 'string', 'max:500'],
        ];
        foreach (['honor_rate', 'transport_rate', 'position_allowance', 'operational_allowance', 'education_allowance', 'homeroom_allowance', 'other_deduction'] as $field) {
            $rules[$field] = ['required', 'numeric', 'between:0,999999999', 'decimal:0,2'];
        }

        return $rules;
    }
}
