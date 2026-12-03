<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Model;

class PegawaiMessageDelivery extends Model
{
    protected $fillable = ['pegawai_message_id', 'pegawai_id', 'unit_sekolah_id', 'channel', 'destination', 'status', 'provider_id', 'provider_ids', 'attempts', 'error', 'sent_at'];

    protected $casts = ['sent_at' => 'datetime', 'provider_ids' => 'array'];

    public function message()
    {
        return $this->belongsTo(PegawaiMessage::class, 'pegawai_message_id');
    }

    public function pegawai(): BelongsTo
    {
        return $this->belongsTo(Pegawai::class);
    }
}
