<?php

namespace App\Providers;

use Illuminate\Auth\Events\Login;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\ServiceProvider;
use NotificationChannels\WebPush\WebPushChannel;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Vite::prefetch(concurrency: 3);

        Event::listen(Login::class, function (Login $event) {
            $event->user->newQuery()
                ->whereKey($event->user->getKey())
                ->toBase()
                ->update(['last_login_at' => now()]);
        });

        // Channel webpush: package v11 tidak mendaftarkan driver otomatis —
        // tanpa ini semua notifikasi via 'webpush' gagal 'Driver not supported'.
        // Dependency (WebPush + ReportHandler) di-bind oleh WebPushServiceProvider.
        Notification::extend('webpush', fn ($app) => $app->make(WebPushChannel::class));

        // [AUDIT M1] Produksi: integrasi keuangan wajib https,
        // KECUALI loopback (satu server, trafik tidak lewat jaringan).
        // Tidak throw saat composer install (runningInConsole).
        if (app()->environment('production') && ! app()->runningInConsole()) {
            $keuanganUrl = (string) config('keuangan.url');
            if ($keuanganUrl !== '' && ! $this->isKeuanganUrlAman($keuanganUrl)) {
                throw new \RuntimeException(
                    'KEUANGAN_API_URL harus https:// atau loopback (127.0.0.1/localhost) di produksi.'
                );
            }
        }

        // Kustomisasi isi email Lupa Kata Sandi
        ResetPassword::toMailUsing(function (object $notifiable, string $token) {
            return (new MailMessage)
                ->subject('Pemberitahuan Pemulihan Kata Sandi - Yayasan Nuurul Muttaqiin')
                ->greeting('Yth. '.$notifiable->name.',')
                ->line('Kami menerima permohonan untuk melakukan pemulihan kata sandi pada akun portal HRIS Anda yang terdaftar di sistem Yayasan Nuurul Muttaqiin.')
                ->line('Demi keamanan data Anda, silakan klik tombol di bawah ini untuk mengatur ulang kata sandi Anda:')
                ->action('Atur Ulang Kata Sandi', url(route('password.reset', [
                    'token' => $token,
                    'email' => $notifiable->getEmailForPasswordReset(),
                ], false)))
                ->line('Tautan pemulihan ini bersifat rahasia dan hanya akan berlaku selama 60 menit sejak email ini dikirimkan.')
                ->line('Apabila Anda tidak pernah mengajukan permohonan ini, Anda tidak perlu melakukan tindakan apa pun. Keamanan akun Anda tetap terjaga.')
                ->salutation('Hormat kami, Tim IT Yayasan Nuurul Muttaqiin');
        });
    }

    /**
     * Izinkan https, atau loopback (satu server) yang trafiknya tidak lewat jaringan.
     */
    private function isKeuanganUrlAman(string $url): bool
    {
        if (str_starts_with($url, 'https://')) {
            return true;
        }

        $host = parse_url($url, PHP_URL_HOST) ?: '';

        return in_array($host, ['127.0.0.1', 'localhost', '::1'], true);
    }
}
