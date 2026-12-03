<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;

class WhatsAppConsentController extends Controller
{
    public function update(Request $request)
    {
        $data = $request->validate(['consent' => ['required', 'boolean']]);
        $pegawai = $request->user()->pegawai;
        abort_unless($pegawai, 403);
        $pegawai->update([
            'whatsapp_consent_at' => $data['consent'] ? now() : null,
            'whatsapp_consent_source' => $data['consent'] ? 'profil_pegawai' : null,
            'whatsapp_consent_recorded_by' => $data['consent'] ? $request->user()->id : null,
        ]);

        return back()->with('message', $data['consent'] ? 'Persetujuan WhatsApp disimpan.' : 'Pengiriman WhatsApp dihentikan.');
    }
}
