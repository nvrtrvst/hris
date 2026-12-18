import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Dialog,
    DialogPanel,
    Transition,
    TransitionChild,
} from '@headlessui/react';

const SHEET_MAX_WIDTHS = ['lg', 'xl', '2xl', '3xl', '4xl'];

export default function Modal({
    children,
    show = false,
    maxWidth = '2xl',
    scrollable = false,
    sheet,
    closeable = true,
    ariaLabel,
    fitVisualViewport = false,
    onClose = () => {},
}) {
    const panelRef = useRef(null);
    const [viewport, setViewport] = useState(null);
    const viewportHeight = viewport?.height;
    const compactViewport = fitVisualViewport && viewportHeight != null && viewportHeight < 360;

    const close = () => {
        if (closeable) {
            onClose();
        }
    };

    // Konten panjang jadi bottom sheet di mobile; dialog konfirmasi kecil tetap di tengah.
    const sheetOnMobile = sheet ?? SHEET_MAX_WIDTHS.includes(maxWidth);

    const maxWidthClass = {
        sm: 'sm:max-w-sm',
        md: 'sm:max-w-md',
        lg: 'sm:max-w-lg',
        xl: 'sm:max-w-xl',
        '2xl': 'sm:max-w-2xl',
        '3xl': 'sm:max-w-3xl',
        '4xl': 'sm:max-w-4xl',
    }[maxWidth];
    const panelHeightClass = scrollable
        ? sheetOnMobile
            ? 'h-[92dvh] sm:h-[calc(100dvh-3rem)]'
            : 'h-[calc(100dvh-3rem)]'
        : sheetOnMobile
            ? 'max-h-[92dvh] sm:max-h-[calc(100dvh-3rem)]'
            : 'max-h-[calc(100dvh-3rem)]';

    useEffect(() => {
        if (!show) return undefined;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = previous;
        };
    }, [show]);

    useEffect(() => {
        const visual = window.visualViewport;
        if (!show || !fitVisualViewport || !visual) return;

        const syncViewport = () => {
            // Leave pinch zoom to the browser. At normal zoom, Safari can resize
            // and move the visible viewport without resizing fixed elements.
            const height = Math.floor(visual.height);
            const top = Math.round(visual.offsetTop);
            setViewport((current) => {
                if (visual.scale !== 1 || height <= 0) return null;
                return current?.height === height && current?.top === top ? current : { height, top };
            });
        };

        syncViewport();
        visual.addEventListener('resize', syncViewport);
        visual.addEventListener('scroll', syncViewport);
        return () => {
            visual.removeEventListener('resize', syncViewport);
            visual.removeEventListener('scroll', syncViewport);
        };
    }, [show, fitVisualViewport]);

    useEffect(() => {
        if (!show || !fitVisualViewport || viewportHeight == null) return;

        const frame = requestAnimationFrame(() => {
            const field = document.activeElement;
            if (panelRef.current?.contains(field) && field.matches('textarea, input, select')) {
                field.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
            }
        });
        return () => cancelAnimationFrame(frame);
    }, [show, fitVisualViewport, viewportHeight]);

    if (typeof document === 'undefined') return null;

    return createPortal((
        <Transition show={show} leave="duration-200">
            <Dialog
                as="div"
                id="modal"
                className={`group/viewport fixed inset-0 z-[100] flex transform justify-center overflow-hidden overscroll-contain p-0 sm:items-center sm:px-4 sm:py-6 ${
                    sheetOnMobile ? 'items-end' : 'items-center px-4 py-6'
                } ${compactViewport ? 'sm:!py-0' : ''} ${fitVisualViewport ? '' : 'transition-all'}`}
                aria-label={ariaLabel}
                data-compact-viewport={compactViewport || undefined}
                style={fitVisualViewport && viewport ? { top: viewport.top, height: viewport.height, bottom: 'auto' } : undefined}
                onClose={close}
            >
                <TransitionChild
                    enter="ease-out duration-300"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-200"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                >
                    <div className="absolute inset-0 bg-slate-950/55" />
                </TransitionChild>

                <TransitionChild
                    enter="ease-out duration-300"
                    enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                    enterTo="opacity-100 translate-y-0 sm:scale-100"
                    leave="ease-in duration-200"
                    leaveFrom="opacity-100 translate-y-0 sm:scale-100"
                    leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                >
                    <DialogPanel
                        ref={panelRef}
                        style={fitVisualViewport && viewport ? { maxHeight: '100%' } : undefined}
                        className={`relative flex w-full transform flex-col bg-white shadow-elevated transition-all ${
                            sheetOnMobile
                                ? `rounded-t-2xl pb-[env(safe-area-inset-bottom)] sm:rounded-2xl sm:pb-0 ${panelHeightClass}`
                                : `rounded-2xl ${panelHeightClass}`
                        } ${sheetOnMobile ? 'sm:mb-0' : ''} ${maxWidthClass} ${compactViewport ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden'}`}
                    >
                        {children}
                    </DialogPanel>
                </TransitionChild>
            </Dialog>
        </Transition>
    ), document.body);
}
