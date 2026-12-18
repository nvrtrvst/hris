import InputError from '@/Components/InputError';

export default function MobileAuthField({ id, label, error, suffix, ...props }) {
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
                    className={`min-h-12 w-full rounded-xl border py-2.5 pl-3 text-base text-slate-950 outline-none transition-colors placeholder:text-slate-600 focus:bg-white focus:ring-4 ${suffix ? 'pr-[6.5rem]' : 'pr-3'
                        } ${props.readOnly ? 'bg-[#f1f5f3]' : 'bg-[#fbfdfc]'} ${error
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
