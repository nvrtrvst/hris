<?php

namespace Tests;

use App\Services\AttestationService;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;

abstract class TestCase extends BaseTestCase
{
    protected function postAttendancePhoto(string $uri, array $data): TestResponse
    {
        Http::fake(['*.openstreetmap.org/*' => Http::response('', 503)]);

        $sessionId = $this->useMobileSession();
        $user = auth('web_mobile')->user();
        $context = $user->id.':'.$user->pegawai->id.':'.$sessionId;

        return $this->postJson($uri, $data + [
            'attestation_token' => app(AttestationService::class)->issue($context),
            'captured_at' => now()->toISOString(),
        ]);
    }

    protected function useMobileSession(): string
    {
        session()->setName('hris_mobile_session');
        $this->startSession();
        $sessionId = session()->getId();
        $this->withCredentials()->withCookie('hris_mobile_session', $sessionId);

        return $sessionId;
    }
}
