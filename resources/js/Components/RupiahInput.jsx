import React, { forwardRef, useLayoutEffect, useRef } from 'react';

export function formatRupiahInput(value) {
    if (value === '' || value === null || value === undefined) return '';
    const raw = String(value).replace(',', '.');
    const amount = Number(raw);
    if (!Number.isFinite(amount)) return '';

    const formatted = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(amount);

    return raw.endsWith('.') ? `${formatted},` : formatted;
}

export function parseRupiahInput(value) {
    const normalized = String(value).replace(/[^\d,]/g, '');
    const [integer = '', ...fractionParts] = normalized.split(',');
    const whole = integer.replace(/^0+(?=\d)/, '');
    const fraction = fractionParts.join('').slice(0, 2);

    if (!whole && !fractionParts.length) return '';

    return fractionParts.length ? `${whole || '0'}.${fraction}` : whole;
}

const RupiahInput = forwardRef(function RupiahInput({ value, onChange, className = 'input-field', ...props }, forwardedRef) {
    const localRef = useRef(null);
    const pendingCaret = useRef(null);
    const formatted = formatRupiahInput(value);

    useLayoutEffect(() => {
        const input = localRef.current;
        const caret = pendingCaret.current;
        if (!input || !caret) return;

        let position = 0;
        if (caret.hasDecimal) {
            const decimalPosition = formatted.indexOf(',');
            position = decimalPosition < 0 ? formatted.length : decimalPosition + 1 + caret.fractionDigits;
        } else {
            let digits = 0;
            while (position < formatted.length && digits < caret.integerDigits) {
                if (/\d/.test(formatted[position])) digits++;
                position++;
            }
        }

        input.setSelectionRange(position, position);
        pendingCaret.current = null;
    }, [formatted]);

    const setRefs = (node) => {
        localRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
    };

    const handleChange = (event) => {
        const raw = event.target.value;
        const caret = event.target.selectionStart ?? raw.length;
        const beforeCaret = raw.slice(0, caret);
        const hasDecimal = beforeCaret.includes(',');
        pendingCaret.current = {
            hasDecimal,
            integerDigits: beforeCaret.split(',')[0].replace(/\D/g, '').length,
            fractionDigits: hasDecimal ? beforeCaret.split(',').at(-1).replace(/\D/g, '').length : 0,
        };
        onChange?.(parseRupiahInput(raw));
    };

    return <input {...props} ref={setRefs} type="text" inputMode="decimal" className={className} value={formatted} onChange={handleChange} />;
});

export default RupiahInput;
