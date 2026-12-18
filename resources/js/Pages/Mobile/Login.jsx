import ApplicationLogo from '@/Components/ApplicationLogo';
import InputError from '@/Components/InputError';
import { Head, Link, useForm } from '@inertiajs/react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import './Login.css';

function LoginField({ id, label, error, suffix, ...props }) {
    const errorId = error ? `${id}-error` : undefined;

    return (
        <div>
            <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-slate-800">
                {label}
            </label>
            <div className="relative">
                <input
                    id={id}
                    aria-invalid={Boolean(error)}
                    aria-describedby={errorId}
                    className={`min-h-12 w-full rounded-xl border bg-[#fbfdfc] py-2.5 pl-3 text-base text-slate-950 outline-none transition-colors placeholder:text-slate-600 focus:bg-white focus:ring-4 ${suffix ? 'pr-24' : 'pr-3'
                        } ${error
                            ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                            : 'border-[#9caea7] focus:border-primary focus:ring-primary/10'
                        }`}
                    {...props}
                />
                {suffix}
            </div>
            {error && <InputError id={errorId} message={error} className="mt-2" />}
        </div>
    );
}

export default function MobileLogin({ status }) {
    const { data, setData, post, processing, errors, reset } = useForm({
        email: '',
        password: '',
        remember: true,
    });
    const [showPassword, setShowPassword] = useState(false);
    const mainRef = useRef(null);

    useEffect(() => {
        const viewport = window.visualViewport;
        const main = mainRef.current;
        if (!viewport || !main) return;

        let frame;
        const syncViewport = () => {
            cancelAnimationFrame(frame);
            const field = document.activeElement;
            const editing = main.contains(field) && field.matches('input:is([type=email],[name=password])');
            // Some mobile browsers resize only the visible viewport for the keyboard.
            const inset = Math.round(window.innerHeight - viewport.height);
            const keyboardInset = editing && viewport.scale === 1 && inset > 100 ? inset : 0;
            main.style.setProperty('--login-keyboard-inset', `${keyboardInset}px`);

            if (keyboardInset) {
                frame = requestAnimationFrame(() => {
                    const bounds = field.getBoundingClientRect();
                    const headerBottom = main.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
                    const top = Math.max(viewport.offsetTop, headerBottom) + 8;
                    const bottom = viewport.offsetTop + viewport.height - 8;
                    const offset = bounds.top < top ? bounds.top - top : Math.max(0, bounds.bottom - bottom);
                    if (offset) window.scrollBy({ top: offset, behavior: 'instant' });
                });
            }
        };

        viewport.addEventListener('resize', syncViewport);
        main.addEventListener('focusin', syncViewport);
        return () => {
            cancelAnimationFrame(frame);
            viewport.removeEventListener('resize', syncViewport);
            main.removeEventListener('focusin', syncViewport);
        };
    }, []);

    const submit = (event) => {
        event.preventDefault();
        post(route('presensi.login.store'), {
            preserveScroll: true,
            onFinish: () => reset('password'),
        });
    };

    return (
        <main ref={mainRef} className="pwa-login flex min-h-[100dvh] flex-col overflow-x-clip bg-[#f4f7f5] pb-[calc(env(safe-area-inset-bottom)+var(--login-keyboard-inset,0px))] font-sans text-slate-950">
            <Head title="Login Pegawai" />

            <header className="sticky top-0 z-10 shrink-0 bg-primary pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] text-white">
                <div className="mx-auto max-w-[26rem] py-3.5 text-center">
                    <p className="text-[13px] text-emerald-50">Yayasan Nuurul Muttaqiin</p>
                    <p className="text-base font-bold leading-tight">Portal Presensi Pegawai</p>
                </div>
            </header>

            <div className="pwa-login__content flex flex-1 flex-col justify-center overflow-x-clip">
                <section className="pwa-login__panel relative mx-auto w-full max-w-md shrink-0 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
                    <div className="pwa-login__emblem pointer-events-none absolute left-1/2 top-0 z-[3] grid place-items-center rounded-full border-[3px] border-[#f4f7f5] bg-white">
                        <ApplicationLogo alt="" width={68} height={68} className="block object-center" />
                    </div>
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
                            <LoginField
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

                            <LoginField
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

                    <p className="mx-0.5 mt-3 text-[13px] leading-normal text-slate-700">
                        Akses kamera dan lokasi diminta saat presensi.
                    </p>

                    <p className="mt-3 text-center text-xs leading-normal text-slate-600">
                        &copy; {new Date().getFullYear()} Yayasan Nuurul Muttaqiin
                    </p>
                </section>
            </div>
        </main>
    );
}
