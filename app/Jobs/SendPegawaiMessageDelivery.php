<?php

namespace App\Jobs;

use App\Models\Pegawai;
use App\Models\PegawaiMessageDelivery;
use App\Models\UnitSekolah;
use App\Services\GowaClient;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Throwable;

class SendPegawaiMessageDelivery implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public function __construct(public int $deliveryId) {}

    public function handle(GowaClient $gowa): void
    {
        $claimed = DB::transaction(function () {
            $delivery = PegawaiMessageDelivery::whereKey($this->deliveryId)->lockForUpdate()->first();
            if (! $delivery || $delivery->status !== 'pending') {
                return false;
            }
            $delivery->update(['status' => 'sending', 'attempts' => $delivery->attempts + 1]);

            return true;
        });
        if (! $claimed) {
            return;
        }

        $delivery = PegawaiMessageDelivery::with('message')->findOrFail($this->deliveryId);
        $message = $delivery->message;
        $pegawai = $delivery->pegawai()->with('units')->first();
        $unitName = UnitSekolah::find($delivery->unit_sekolah_id)?->nama
            ?? $pegawai?->units->first(fn ($unit) => (int) $unit->id === (int) $delivery->unit_sekolah_id)?->nama
            ?? $pegawai?->units->first(fn ($unit) => (bool) $unit->pivot->is_primary)?->nama
            ?? $pegawai?->units->first()?->nama
            ?? '';
        $personalizedBody = strtr($message->body, [
            '{nama-pegawai}' => $pegawai?->nama_lengkap ?? '',
            '{unit-masing-masing}' => $unitName,
        ]);
        $body = $personalizedBody.($message->signature ? "\n\n".$message->signature : '');

        try {
            if ($delivery->channel === 'email') {
                Mail::raw($body, function ($mail) use ($delivery, $message) {
                    $mail->to($delivery->destination)->subject($message->subject);
                    foreach ($message->attachments ?? [] as $attachment) {
                        $mail->attachData(
                            Storage::disk('local')->get($attachment['path']),
                            $attachment['name'],
                            ['mime' => $attachment['mime']]
                        );
                    }
                });
            } else {
                if (! Pegawai::whereKey($delivery->pegawai_id)->whereNotNull('whatsapp_consent_at')->exists()) {
                    $delivery->update(['status' => 'skipped', 'error' => 'Persetujuan WhatsApp dicabut.']);
                    $this->cleanupAttachments($message);

                    return;
                }
                $ids = [];
                if ($message->attachments) {
                    foreach ($message->attachments as $index => $attachment) {
                        $ids[] = $gowa->sendMedia($delivery->destination, $index === 0 ? $body : '', $attachment, 'pegawai-message-'.$delivery->id.'-media-'.$index);
                        $delivery->update(['provider_ids' => $ids]);
                    }
                } else {
                    $ids[] = $gowa->sendText($delivery->destination, $body, 'pegawai-message-'.$delivery->id);
                }
                $delivery->update(['status' => 'queued', 'provider_id' => $ids[0], 'provider_ids' => $ids, 'error' => null]);

                return;
            }
            $delivery->update(['status' => 'sent', 'sent_at' => now(), 'error' => null]);
            $this->cleanupAttachments($message);
        } catch (Throwable $e) {
            $delivery->update([
                'status' => $delivery->channel === 'whatsapp' ? 'unknown' : 'failed',
                'error' => mb_substr($e->getMessage(), 0, 500),
            ]);
            report($e);
        }
    }

    private function cleanupAttachments($message): void
    {
        if ($message->deliveries()->whereNotIn('status', ['sent', 'skipped'])->exists()) {
            return;
        }
        foreach ($message->attachments ?? [] as $attachment) {
            Storage::disk('local')->delete($attachment['path']);
        }
        $message->update(['attachments' => []]);
    }
}
