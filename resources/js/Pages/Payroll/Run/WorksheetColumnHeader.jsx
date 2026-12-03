import { Info, X } from 'lucide-react';

export default function WorksheetColumnHeader({ column, canEdit, onInspect, onRemove }) {
    const name = column.nama_komponen || 'Komponen gaji';
    const split = name.indexOf('(');
    const label = split > 0 ? name.slice(0, split).trim() : name;
    const context = split > 0 ? name.slice(split + 1).replace(/\)$/, '').trim() : '';
    return <th scope="col" className="sticky top-9 z-30 border-b border-r border-border bg-surface px-3 py-3 text-left text-xs font-medium text-text-primary">
        <div className="flex items-start justify-between gap-1">
            <button type="button" onClick={() => onInspect(column)} className="min-h-10 min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Lihat rincian ${name}`}>
                <span className="flex items-start gap-1.5 font-semibold"><span className="min-w-0 break-words leading-5">{label}</span><Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /></span>
                {context && !column.komponen_gaji_id && <span className="mt-1 line-clamp-2 break-words text-[11px] leading-4 text-text-secondary">{context.split(',').slice(0, 2).join(' · ')}</span>}
                <span className="mt-1 block text-[11px] leading-4 text-slate-700">{column.calculation?.formula || 'Nominal draft; klik nama pegawai untuk rincian'}</span>
            </button>
            {canEdit && column.isAdHoc && <button type="button" onClick={() => onRemove(column)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-text-secondary hover:bg-danger-light hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Hapus kolom ${name}`}><X className="h-4 w-4" /></button>}
        </div>
    </th>;
}
