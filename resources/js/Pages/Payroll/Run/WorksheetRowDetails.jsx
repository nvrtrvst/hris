import React from 'react';
import { formatRupiah } from '@/Utils/format';

export default function WorksheetRowDetails({ row, columnsCount, contentOnly = false }) {
    const content = <div className="border-b border-border bg-slate-50 p-4">
        <div className="sticky left-4 space-y-3 whitespace-normal" style={{ width: 'min(56rem, calc(100vw - 4rem))' }}>
            <h3 className="font-semibold">Dasar gaji {row.pegawai?.nama_lengkap}</h3>
            <p className="text-sm text-slate-700">Rumus berikut disimpan saat draft dibuat. Perubahan manual ditandai terpisah.</p>
            <div className="grid gap-3 lg:grid-cols-2">{row.details.map((detail, index) => {
                const calculation = detail.calculation;
                const modified = calculation && Number(detail.nominal) !== Number(calculation.amount);
                return <div key={index} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
                    <p className="font-semibold">{detail.nama_komponen}: {formatRupiah(detail.nominal)}</p>
                    {calculation ? <><p className="mt-1">{calculation.equation} = {formatRupiah(calculation.amount)}</p><p className="mt-1 text-xs text-slate-700">{calculation.source}</p>
                        {modified && <p className="mt-2 font-semibold text-amber-900">Nominal diubah manual menjadi {formatRupiah(detail.nominal)}. Rumus awal menghasilkan {formatRupiah(calculation.amount)}.</p>}</>
                        : <p className="mt-1 text-slate-700">Rincian rumus belum tersimpan untuk komponen ini. Nominal di atas adalah nominal draft. Jangan menganggapnya hasil rumus pada master saat ini.</p>}
                </div>;
            })}</div>
        </div>
    </div>;
    return contentOnly ? content : <tr><td colSpan={columnsCount + 2}>{content}</td></tr>;
}
