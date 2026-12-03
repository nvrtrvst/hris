<?php

namespace App\Console\Commands;

use App\Models\PegawaiMessageDelivery;
use App\Services\GowaClient;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

class SyncPegawaiMessageDelivery extends Command
{
    protected $signature = 'pegawai-messages:sync';

    protected $description = 'Sinkronkan status pesan WhatsApp dari gateway';

    public function handle(GowaClient $gowa): int
    {
        PegawaiMessageDelivery::where('channel', 'whatsapp')->where('status', 'queued')
            ->orderBy('id')->chunkById(100, function ($deliveries) use ($gowa) {
                foreach ($deliveries as $delivery) {
                    try {
                        $statuses = array_map(fn ($id) => $gowa->status($id), $delivery->provider_ids ?? []);
                        if (in_array('unknown', $statuses, true)) {
                            $delivery->update(['status' => 'unknown', 'error' => 'Hasil GOWA belum pasti.']);
                        } elseif (in_array('failed', $statuses, true)) {
                            $delivery->update(['status' => 'failed', 'error' => 'GOWA menolak sebagian atau seluruh pesan.']);
                        } elseif ($statuses && count(array_filter($statuses, fn ($status) => $status === 'sent')) === count($statuses)) {
                            $delivery->update(['status' => 'sent', 'sent_at' => now()]);
                            $message = $delivery->message;
                            if (! $message->deliveries()->whereNotIn('status', ['sent', 'skipped'])->exists()) {
                                foreach ($message->attachments ?? [] as $attachment) {
                                    Storage::disk('local')->delete($attachment['path']);
                                }
                                $message->update(['attachments' => []]);
                            }
                        }
                    } catch (\Throwable $e) {
                        Log::warning('Sinkron status pesan pegawai gagal', ['delivery_id' => $delivery->id, 'error' => $e->getMessage()]);
                    }
                }
            });

        return self::SUCCESS;
    }
}
