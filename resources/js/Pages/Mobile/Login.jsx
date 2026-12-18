import MobileAuthField from '@/Components/Auth/MobileAuthField';
import MobileAuthShell from '@/Components/Auth/MobileAuthShell';
import { Link, useForm } from '@inertiajs/react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

export default function MobileLogin({ status }) {
    const { data, setData, post, processing, errors, reset } = useForm({
        email: '',
        password: '',
        remember: true,
    });
    const [showPassword, setShowPassword] = useState(false);

    const submit = (event) => {
        event.preventDefault();
        post(route('presensi.login.store'), {
            preserveScroll: true,
            onFinish: () => reset('password'),
        });
    };

    return (
        <MobileAuthShell title="Login Pegawai" footerNote="Akses kamera dan lokasi diminta saat presensi.">
            <form onSubmit={submit} autoComplete="on" className="rounded-2xl border border-[#d5e3db] bg-white px-[1.125rem] pb-4 pt-9 shadow-sm">
                {status && (
                    <div role="status" className="mb-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 shadow-sm">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{status}</span>
                    </div>
                )}

                <div className="mb-2.5 border-b border-slate-200 pb-2.5 text-center">
                    <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-950">Presensi Pegawai</h1>
                    <p className="mt-1 text-sm text-slate-600">Gunakan akun pegawai yang terdaftar.</p>
                </div>

                <div className="space-y-2.5">
                    <MobileAuthField
                        id="email"
                        name="email"
                        label="Email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck="false"
                        placeholder="Masukkan email terdaftar"
                        value={data.email}
                        error={errors.email}
                        onChange={(event) => setData('email', event.target.value)}
                    />

                    <MobileAuthField
                        id="password"
                        name="password"
                        label="Kata sandi"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Masukkan kata sandi"
                        value={data.password}
                        error={errors.password}
                        onChange={(event) => setData('password', event.target.value)}
                        suffix={
                            <button
                                type="button"
                                onClick={() => setShowPassword((value) => !value)}
                                className="absolute right-1 top-1/2 flex h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg px-2 text-xs font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                                aria-pressed={showPassword}
                            >
                                {showPassword ? 'Sembunyikan' : 'Lihat'}
                            </button>
                        }
                    />

                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                        <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-sm font-medium text-slate-700">
                            <input
                                type="checkbox"
                                name="remember"
                                checked={data.remember}
                                onChange={(event) => setData('remember', event.target.checked)}
                                className="h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary/25"
                            />
                            Ingat saya
                        </label>
                        <Link href={route('presensi.password.request')} className="flex min-h-11 items-center text-sm font-bold text-primary underline-offset-4 hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30">
                            Lupa kata sandi?
                        </Link>
                    </div>

                    <button
                        type="submit"
                        disabled={processing || !data.email || !data.password}
                        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-base font-bold text-white transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                    >
                        {processing ? (
                            <>
                                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                                <span>Memverifikasi...</span>
                            </>
                        ) : (
                            <>
                                <span>Masuk</span>
                                <ArrowRight className="h-5 w-5" />
                            </>
                        )}
                    </button>
                </div>
            </form>
        </MobileAuthShell>
    );
}
