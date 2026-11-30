import { useRef, useState, useCallback } from 'react';
import { Check, ChevronRight } from 'lucide-react';

export default function SlideToConfirm({ onConfirm, disabled = false, confirmed = false, label = 'Geser untuk konfirmasi' }) {
    const trackRef = useRef(null);
    const [sliding, setSliding] = useState(false);
    const [offset, setOffset] = useState(0);

    const reset = useCallback(() => {
        setSliding(false);
        setOffset(0);
    }, []);

    const move = useCallback((clientX) => {
        if (disabled || confirmed) return;
        const track = trackRef.current;
        if (!track) return;
        const rect = track.getBoundingClientRect();
        const handleSize = 48;
        const max = Math.max(0, rect.width - handleSize);
        let pos = clientX - rect.left - handleSize / 2;
        pos = Math.max(0, Math.min(pos, max));
        setOffset(pos);
    }, [disabled, confirmed]);

    const end = useCallback((e) => {
        if (disabled || confirmed) return;
        const track = trackRef.current;
        if (!track) return;
        const rect = track.getBoundingClientRect();
        const max = Math.max(1, rect.width - 48);
        const finalOffset = e?.clientX == null ? offset : Math.max(0, Math.min(e.clientX - rect.left - 24, max));
        setSliding(false);
        if (finalOffset / max >= 0.88) {
            setOffset(max);
            onConfirm?.();
            setTimeout(reset, 600);
        } else {
            reset();
        }
    }, [disabled, confirmed, offset, onConfirm, reset]);

    const start = useCallback((e) => {
        if (disabled || confirmed) return;
        e.preventDefault();
        setSliding(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
        move(e.clientX);
    }, [disabled, confirmed, move]);

    if (confirmed) {
        return (
            <div className="flex h-14 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 text-sm font-bold text-emerald-700 select-none">
                <Check className="h-5 w-5" />
                Sudah di-slide
            </div>
        );
    }

    const pct = (() => {
        if (!trackRef.current) return 0;
        const max = trackRef.current.getBoundingClientRect().width - 48;
        return max > 0 ? Math.round((offset / max) * 100) : 0;
    })();

    return (
        <div className="select-none">
            <div
                ref={trackRef}
                role="button"
                aria-label={label}
                aria-disabled={disabled}
                tabIndex={0}
                onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
                        e.preventDefault();
                        onConfirm?.();
                    }
                }}
                className={`relative flex h-14 touch-none items-center overflow-hidden rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/20 ${
                    disabled ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60' : 'cursor-grab border-emerald-200 bg-emerald-50 active:cursor-grabbing'
                }`}
                onPointerDown={start}
                onPointerMove={(e) => { if (sliding) move(e.clientX); }}
                onPointerUp={end}
                onPointerCancel={reset}
            >
                <div
                    className="absolute inset-y-0 left-0 rounded-xl bg-emerald-300/70 transition-[width] duration-75"
                    style={{ width: `${pct}%` }}
                />
                <span
                    className="absolute inset-y-0 left-0 flex items-center justify-center"
                    style={{ left: `${offset}px` }}
                >
                    <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-emerald-200 transition-transform active:scale-95">
                        <ChevronRight className="h-5 w-5 text-emerald-600" />
                    </span>
                </span>
                <span className="relative mx-auto px-14 text-center text-xs font-bold text-emerald-900">
                    {label}
                </span>
            </div>
            {!disabled && (
                <button
                    type="button"
                    onClick={() => { if (!disabled) onConfirm?.(); }}
                    className="mt-1 min-h-10 w-full rounded-lg text-center text-xs font-semibold text-primary underline underline-offset-2 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                    Ketuk untuk konfirmasi tanpa menggeser
                </button>
            )}
        </div>
    );
}
