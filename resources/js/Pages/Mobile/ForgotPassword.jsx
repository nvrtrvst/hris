import MobileAuthField from '@/Components/Auth/MobileAuthField';
import MobileAuthShell from '@/Components/Auth/MobileAuthShell';
import { Link, useForm } from '@inertiajs/react';
import { ShieldCheck } from 'lucide-react';

export default function MobileForgotPassword({ status }) {
    const { data, setData, post, processing, errors } = useForm({
        email: '',
    });

    const submit = (event) => {
        event.preventDefault();
        post(route('presensi.password.email'), {
            preserveScroll: true,
        });
    };

    return (
        <MobileAuthShell title="Lupa Kata Sandi">
            <form onSubmit={submit} autoComplete="on" className="rounded-2xl border border-[#d5e3db] bg-white px-[1.125rem] pb-2 pt-9 shadow-sm">
                <div className="mb-2.5 border-b border-slate-200 pb-2.5 text-center">
                    <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-950">Lupa kata sandi?</h1>
                    <p className="mt-1 text-sm text-slate-600">Masukkan email terdaftar untuk menerima tautan reset.</p>
                </div>

                {status && (
                    <div role="status" className="mb-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 shadow-sm">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{status}</span>
                    </div>
                )}

                <div className="space-y-2.5">
                    <MobileAuthField
                        id="email"
                        name="email"
                        label="Email terdaftar"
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

                    <button
                        type="submit"
                        disabled={processing || !data.email}
                        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-base font-bold text-white transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                    >
                        {processing ? (
                            <>
                                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                                <span>Mengirim tautan...</span>
                            </>
                        ) : (
                            <span>Kirim tautan reset</span>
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
