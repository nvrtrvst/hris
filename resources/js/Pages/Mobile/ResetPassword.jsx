import MobileAuthField from '@/Components/Auth/MobileAuthField';
import MobileAuthShell from '@/Components/Auth/MobileAuthShell';
import { Link, useForm } from '@inertiajs/react';
import { useState } from 'react';

function PasswordToggle({ shown, onClick, label }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="absolute right-1 top-1/2 flex h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg px-2 text-xs font-bold text-primary transition-colors active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            aria-label={label}
            aria-pressed={shown}
        >
            {shown ? 'Sembunyikan' : 'Lihat'}
        </button>
    );
}

export default function MobileResetPassword({ token, email }) {
    const { data, setData, post, processing, errors, reset } = useForm({
        token,
        email,
        password: '',
        password_confirmation: '',
    });
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmation, setShowConfirmation] = useState(false);

    const submit = (event) => {
        event.preventDefault();
        post(route('presensi.password.store'), {
            onFinish: () => reset('password', 'password_confirmation'),
        });
    };

    return (
        <MobileAuthShell title="Buat Kata Sandi Baru">
            <form onSubmit={submit} autoComplete="on" className="rounded-2xl border border-[#d5e3db] bg-white px-[1.125rem] pb-2 pt-9 shadow-sm">
                <div className="mb-2.5 border-b border-slate-200 pb-2.5 text-center">
                    <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-950">Buat kata sandi baru</h1>
                    <p className="mt-1 text-sm text-slate-600">Gunakan minimal 8 karakter.</p>
                </div>

                <div className="space-y-2.5">
                    <MobileAuthField
                        id="email"
                        name="email"
                        label="Email"
                        type="email"
                        autoComplete="username"
                        value={data.email}
                        error={errors.email}
                        readOnly
                    />

                    <MobileAuthField
                        id="password"
                        name="password"
                        label="Kata sandi baru"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Masukkan kata sandi baru"
                        value={data.password}
                        error={errors.password}
                        onChange={(event) => setData('password', event.target.value)}
                        suffix={
                            <PasswordToggle
                                shown={showPassword}
                                onClick={() => setShowPassword((value) => !value)}
                                label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                            />
                        }
                    />

                    <MobileAuthField
                        id="password_confirmation"
                        name="password_confirmation"
                        label="Konfirmasi kata sandi"
                        type={showConfirmation ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Ulangi kata sandi baru"
                        value={data.password_confirmation}
                        error={errors.password_confirmation}
                        onChange={(event) => setData('password_confirmation', event.target.value)}
                        suffix={
                            <PasswordToggle
                                shown={showConfirmation}
                                onClick={() => setShowConfirmation((value) => !value)}
                                label={showConfirmation ? 'Sembunyikan konfirmasi' : 'Tampilkan konfirmasi'}
                            />
                        }
                    />

                    <button
                        type="submit"
                        disabled={processing || !data.password || !data.password_confirmation}
                        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-base font-bold text-white transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                    >
                        {processing ? (
                            <>
                                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                                <span>Menyimpan...</span>
                            </>
                        ) : (
                            <span>Simpan kata sandi baru</span>
                        )}
                    </button>
                </div>

                <Link
                    href={route('presensi.login')}
                    className="flex min-h-11 items-center justify-center text-sm font-bold text-primary underline underline-offset-4 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                    Kembali ke login
                </Link>
            </form>
        </MobileAuthShell>
    );
}
