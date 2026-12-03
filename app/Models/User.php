<?php

namespace App\Models;

use App\Notifications\ResetPasswordNotification;
// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use NotificationChannels\WebPush\HasPushSubscriptions;
use Spatie\Permission\Traits\HasRoles;

#[Fillable(['name', 'email', 'username', 'password', 'role', 'unit_sekolah_id', 'force_password_change'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    public function pegawaiMessageSignatures()
    {
        return $this->hasMany(\App\Models\PegawaiMessageSignature::class);
    }

    /** @use HasFactory<UserFactory> */
    use HasFactory, HasPushSubscriptions, HasRoles, Notifiable;

    // Guard Spatie HARUS cocok dengan guard_name di tabel permissions & roles.
    // Permissions di-seed dengan guard 'web', bukan 'web_admin'/'web_mobile'.
    // Sesuaikan agar $user->can('...') bisa resolve permission dengan benar.
    protected $guard_name = 'web';

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at' => 'datetime',
            'password' => 'hashed',
            'force_password_change' => 'boolean',
        ];
    }

    public function unitSekolah()
    {
        return $this->belongsTo(UnitSekolah::class);
    }

    public function pegawai()
    {
        return $this->hasOne(Pegawai::class);
    }

    public function needsPasswordChange(): bool
    {
        return (bool) $this->force_password_change;
    }

    /**
     * Kirim notifikasi reset kata sandi dengan template email ber-branding.
     */
    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new ResetPasswordNotification($token));
    }

    public function isApprover(): bool
    {
        $pegawai = $this->pegawai;
        if (! $pegawai) {
            return false;
        }

        return Pegawai::query()
            ->where('atasan_langsung_id', $pegawai->id)
            ->where('status_aktif', 'aktif')
            ->exists();
    }

    /**
     * Payroll operator = jabatan ditandai `is_payroll_operator` (mis. Bendahara).
     * Scope unit-nya via pivot pegawai_unit (bisa multi-unit), bukan unit_sekolah_id.
     */
    public function isPayrollOperator(): bool
    {
        return (bool) $this->pegawai?->jabatans()
            ->where('jabatan.is_payroll_operator', true)
            ->exists();
    }

    /**
     * Unit yang dikelola operator payroll (dari pivot pegawai_unit).
     */
    public function payrollUnitIds(): array
    {
        return $this->pegawai?->units()->pluck('unit_sekolah.id')->all() ?? [];
    }

    /**
     * Username plaintext — DB bisa simpan ciphertext (Laravel encrypted) tanpa cast.
     * Peel satu lapis ekstra jika hasil decrypt masih berbentuk JWT-shaped.
     */
    public function getUsernamePlaintext(): ?string
    {
        $raw = $this->getRawOriginal('username');
        if (! is_string($raw) || $raw === '') {
            return null;
        }

        try {
            $plain = Crypt::decryptString($raw);
        } catch (\Exception) {
            return $raw;
        }

        // Double-encrypt legacy: peel lapis kedua
        if (is_string($plain) && preg_match('/^eyJ[A-Za-z0-9+\/=]+$/', $plain)) {
            try {
                $plain = Crypt::decryptString($plain);
            } catch (\Exception) {
                //
            }
        }

        return is_string($plain) ? $plain : $raw;
    }
}
