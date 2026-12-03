<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class GowaClient
{
    public function sendText(string $phone, string $message, string $key): string
    {
        $base = rtrim((string) config('services.gowa.url'), '/');
        $apiKey = config('services.gowa.key');
        $deviceId = config('services.gowa.device_id');
        if (! $base || ! $apiKey || ! $deviceId) {
            throw new RuntimeException('Konfigurasi GOWA belum lengkap.');
        }

        $response = Http::timeout(20)->withHeaders([
            'X-API-Key' => $apiKey,
            'Idempotency-Key' => $key,
        ])->post($base.'/api/v1/send/text', [
            'device_id' => $deviceId,
            'recipient' => $phone,
            'message' => $message,
            'consent' => true,
        ]);

        if (! $response->successful()) {
            throw new RuntimeException('GOWA menolak pesan (HTTP '.$response->status().').');
        }

        return (string) ($response->json('id') ?? throw new RuntimeException('Respons GOWA tanpa ID.'));
    }

    public function sendMedia(string $phone, string $caption, array $attachment, string $key): string
    {
        $base = rtrim((string) config('services.gowa.url'), '/');
        $apiKey = config('services.gowa.key');
        $deviceId = config('services.gowa.device_id');
        if (! $base || ! $apiKey || ! $deviceId) {
            throw new RuntimeException('Konfigurasi GOWA belum lengkap.');
        }
        $response = Http::timeout(30)->withHeaders([
            'X-API-Key' => $apiKey,
            'Idempotency-Key' => $key,
        ])->attach('file', Storage::disk('local')->get($attachment['path']), $attachment['name'])
            ->post($base.'/api/v1/send/media', [
                'device_id' => $deviceId,
                'recipient' => $phone,
                'caption' => $caption,
                'consent' => 'true',
            ]);
        if (! $response->successful()) {
            throw new RuntimeException('GOWA menolak lampiran (HTTP '.$response->status().').');
        }

        return (string) ($response->json('id') ?? throw new RuntimeException('Respons GOWA tanpa ID.'));
    }

    public function status(string $id): string
    {
        $response = Http::timeout(10)->withHeaders(['X-API-Key' => config('services.gowa.key')])
            ->get(rtrim((string) config('services.gowa.url'), '/').'/api/v1/messages/'.rawurlencode($id));
        if (! $response->successful()) {
            throw new RuntimeException('Status GOWA tidak tersedia.');
        }

        return (string) $response->json('status');
    }
}
