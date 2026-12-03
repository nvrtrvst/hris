<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SendPegawaiMessageRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('send_pegawai_messages') ?? false;
    }

    public function rules(): array
    {
        return [
            'body' => ['required', 'string', 'max:5000'],
            'signature' => ['nullable', 'string', 'max:1000'],
            'subject' => ['required_if:send_email,1', 'nullable', 'string', 'max:255'],
            'send_email' => ['required', 'boolean'],
            'send_whatsapp' => ['required', 'boolean'],
            'target_all' => ['required', 'boolean'],
            'unit_ids' => ['required', 'array', 'min:1'],
            'unit_ids.*' => ['integer', 'distinct', 'exists:unit_sekolah,id'],
            'pegawai_ids' => ['array'],
            'pegawai_ids.*' => ['integer', 'distinct', 'exists:pegawai,id'],
            'attachments' => ['array', 'max:3'],
            'attachments.*' => ['file', 'mimes:pdf,jpg,jpeg,png,webp', 'max:5120'],
        ];
    }

    public function withValidator($validator): void
    {
        $validator->after(function ($validator) {
            if (! $this->boolean('send_email') && ! $this->boolean('send_whatsapp')) {
                $validator->errors()->add('send_email', 'Pilih minimal satu kanal.');
            }
            if ($this->boolean('send_whatsapp') && mb_strlen((string) $this->input('body')) > 4096) {
                $validator->errors()->add('body', 'Pesan WhatsApp maksimal 4096 karakter.');
            }
            if (! $this->boolean('target_all') && ! $this->filled('pegawai_ids')) {
                $validator->errors()->add('pegawai_ids', 'Pilih minimal satu pegawai.');
            }
        });
    }
}
