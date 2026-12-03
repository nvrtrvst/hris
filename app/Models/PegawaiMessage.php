<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PegawaiMessage extends Model
{
    protected $fillable = ['created_by', 'subject', 'body', 'signature', 'send_email', 'send_whatsapp', 'attachments'];

    protected $casts = ['send_email' => 'boolean', 'send_whatsapp' => 'boolean', 'attachments' => 'array'];

    public function deliveries()
    {
        return $this->hasMany(PegawaiMessageDelivery::class);
    }

    public function creator()
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
