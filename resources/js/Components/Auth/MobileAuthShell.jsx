import ApplicationLogo from '@/Components/ApplicationLogo';
import { Head } from '@inertiajs/react';
import { useEffect, useRef } from 'react';
import './MobileAuthShell.css';

export default function MobileAuthShell({ title, children, footerNote }) {
    const mainRef = useRef(null);

    useEffect(() => {
        const viewport = window.visualViewport;
        const main = mainRef.current;
        if (!viewport || !main) return;

        let frame;
        const syncViewport = () => {
            cancelAnimationFrame(frame);
            const field = document.activeElement;
            const editing = main.contains(field) && field.matches('input:not([readonly])');
            // Some mobile browsers resize only the visible viewport for the keyboard.
            const inset = Math.round(window.innerHeight - viewport.height);
            const keyboardInset = editing && viewport.scale === 1 && inset > 100 ? inset : 0;
            main.style.setProperty('--auth-keyboard-inset', `${keyboardInset}px`);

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

    return (
        <main ref={mainRef} className="pwa-auth flex min-h-[100dvh] flex-col overflow-x-clip bg-[#f4f7f5] pb-[calc(env(safe-area-inset-bottom)+var(--auth-keyboard-inset,0px))] font-sans text-slate-950">
            <Head title={title} />

            <header className="sticky top-0 z-10 shrink-0 bg-primary pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] text-white">
                <div className="mx-auto max-w-[26rem] py-3.5 text-center">
                    <p className="text-[13px] text-emerald-50">Yayasan Nuurul Muttaqiin</p>
                    <p className="text-base font-bold leading-tight">Portal Presensi Pegawai</p>
                </div>
            </header>

            <div className="pwa-auth__content flex flex-1 flex-col justify-center overflow-x-clip">
                <section className="pwa-auth__panel relative mx-auto w-full max-w-md shrink-0 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
                    <div className="pwa-auth__emblem pointer-events-none absolute left-1/2 top-0 z-[3] grid place-items-center rounded-full border-[3px] border-[#f4f7f5] bg-white">
                        <ApplicationLogo alt="" width={68} height={68} className="block object-center" />
                    </div>
                    {children}

                    {footerNote && (
                        <p className="mx-0.5 mt-3 text-[13px] leading-normal text-slate-700">{footerNote}</p>
                    )}

                    <p className="mt-3 text-center text-xs leading-normal text-slate-600">
                        &copy; {new Date().getFullYear()} Yayasan Nuurul Muttaqiin
                    </p>
                </section>
            </div>
        </main>
    );
}
