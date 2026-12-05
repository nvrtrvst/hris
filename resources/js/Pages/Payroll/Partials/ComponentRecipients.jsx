import React, { useEffect, useMemo, useState } from 'react';

export default function ComponentRecipients({ data, setData, errors, pegawaiOptions, cakupanStatus }) {
    const [expanded, setExpanded] = useState(data.application_mode === 'specific');
    useEffect(() => { if (data.application_mode === 'specific' || Object.keys(errors).some((key) => key.startsWith('pegawai_data'))) setExpanded(true); }, [data.application_mode, errors]);
    const rateLabel = data.jenis === 'persentase' ? 'Persen (%)' : data.jenis === 'fixed' ? 'Nominal per bulan (Rp)' : data.jenis === 'dinamis_kehadiran' ? 'Tarif per hari (Rp)' : 'Tarif khusus (Rp)';
    const defaultValue = data.nilai_default === '' || data.nilai_default == null ? 'Belum diatur' : new Intl.NumberFormat('id-ID').format(Number(data.nilai_default));
    const [search, setSearch] = useState('');
    const [limit, setLimit] = useState(40);
    const statuses = data.applies_to_status_kepegawaian ? (cakupanStatus[data.applies_to_status_kepegawaian] || []) : null;
    const eligible = useMemo(() => pegawaiOptions.filter((pegawai) =>
        (!data.unit_sekolah_id || pegawai.unit_ids.some((id) => String(id) === String(data.unit_sekolah_id)))
        && (!statuses || statuses.includes(pegawai.status))
    ), [pegawaiOptions, data.unit_sekolah_id, data.applies_to_status_kepegawaian, cakupanStatus]);
    const values = useMemo(() => new Map(data.pegawai_data.map((row) => [Number(row.id), row])), [data.pegawai_data]);
    const selected = eligible.filter((pegawai) => values.get(Number(pegawai.id))?.is_applicable).length;
    const filtered = eligible.filter((pegawai) => `${pegawai.nama} ${pegawai.unit || ''}`.toLocaleLowerCase('id').includes(search.trim().toLocaleLowerCase('id')));
    const updateRow = (id, patch) => setData('pegawai_data', data.pegawai_data.map((row) => Number(row.id) === Number(id) ? { ...row, ...patch } : row));
    const selectMany = (ids, applicable) => {
        const target = new Set(ids.map(Number));
        setData('pegawai_data', data.pegawai_data.map((row) => target.has(Number(row.id)) ? { ...row, is_applicable: applicable } : row));
    };
    const changeMode = (mode) => {
        setData('application_mode', mode);
    };

    return <div className="space-y-3 border-t border-border pt-4">
        <div>
            <h4 className="text-sm font-semibold text-text-primary">Pegawai penerima</h4>
            <p className="mt-1 text-xs text-text-secondary">{selected} dari {eligible.length} pegawai aktif menerima komponen ini.</p>
        </div>
        <fieldset className="grid gap-2 sm:grid-cols-2" aria-describedby="pegawai-mode-hint">
            <legend className="sr-only">Cara memilih pegawai penerima</legend>
            {[
                { value: 'all', title: 'Semua pegawai dalam cakupan', hint: 'Pegawai baru otomatis ikut. Anda bisa mengecualikan orang tertentu.' },
                { value: 'specific', title: 'Pegawai tertentu', hint: 'Hanya nama yang dipilih menerima. Pegawai baru perlu dipilih nanti.' },
            ].map((mode) => <label key={mode.value} className={`flex min-h-20 cursor-pointer gap-3 rounded-lg border p-3 ${data.application_mode === mode.value ? 'border-primary bg-primary/5' : 'border-border bg-white'}`}>
                <input type="radio" name="application_mode" value={mode.value} checked={data.application_mode === mode.value} onChange={() => changeMode(mode.value)} className="mt-1 h-4 w-4 text-primary focus:ring-primary" />
                <span><span className="block text-sm font-semibold text-text-primary">{mode.title}</span><span className="mt-1 block text-xs leading-5 text-text-secondary">{mode.hint}</span></span>
            </label>)}
        </fieldset>
        <p id="pegawai-mode-hint" className="text-xs text-text-secondary">Daftar mengikuti unit dan status di atas. Perubahan berlaku pada payroll yang dibuat setelah disimpan.</p>
        {errors.application_mode && <p role="alert" className="form-error">{errors.application_mode}</p>}
        {errors.pegawai_data && <p role="alert" className="form-error">{errors.pegawai_data}</p>}
        {data.application_mode === 'specific' && selected === 0 && <p role="alert" className="text-sm font-medium text-amber-900">Pilih minimal satu pegawai sebelum menyimpan.</p>}
        <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)} className="rounded-lg border border-border bg-white">
            <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Lihat daftar dan atur nominal pegawai</summary>
            <div className="space-y-3 border-t border-border p-3">
                <label htmlFor="cari-penerima" className="sr-only">Cari pegawai penerima</label>
                <input id="cari-penerima" type="search" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(40); }} placeholder="Cari nama atau unit" className="input-field" />
                {data.application_mode === 'specific' && eligible.length > 0 && <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => selectMany(filtered.map((pegawai) => pegawai.id), true)} className="btn-secondary btn-sm">Pilih hasil pencarian</button>
                    <button type="button" onClick={() => selectMany(filtered.map((pegawai) => pegawai.id), false)} className="btn-secondary btn-sm">Batalkan pilihan hasil</button>
                </div>}
                <div className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
                    {filtered.slice(0, limit).map((pegawai) => {
                        const row = values.get(Number(pegawai.id));
                        return <div key={pegawai.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3">
                                <input type="checkbox" checked={Boolean(row?.is_applicable)} onChange={(e) => updateRow(pegawai.id, { is_applicable: e.target.checked })} className="h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary" />
                                <span className="min-w-0"><span className="block break-words text-sm font-medium text-text-primary">{pegawai.nama}</span><span className="block text-xs text-text-secondary">{pegawai.unit || 'Unit belum tercatat'}</span></span>
                            </label>
                            {data.jenis !== 'dinamis_pendidikan' && <label className="flex items-center gap-2 text-xs text-text-secondary sm:shrink-0">
                                <span>{rateLabel}<span className="block">Kosong: ikuti nilai utama {defaultValue}</span></span>
                                <input type="number" min="0" step="0.01" value={row?.nominal ?? ''} onChange={(e) => updateRow(pegawai.id, { nominal: e.target.value })} disabled={!row?.is_applicable} placeholder={`Utama: ${defaultValue}`} aria-label={`Nominal khusus ${pegawai.nama}`} className="input-field w-40" />
                            </label>}
                        </div>;
                    })}
                    {filtered.length === 0 && <p className="p-4 text-sm text-text-secondary">{eligible.length === 0 ? 'Belum ada pegawai aktif dalam cakupan ini.' : 'Nama pegawai tidak ditemukan.'}</p>}
                </div>
                {filtered.length > limit && <button type="button" onClick={() => setLimit(limit + 40)} className="btn-secondary btn-sm">Tampilkan 40 lagi ({filtered.length - limit} tersisa)</button>}
                {data.jenis === 'dinamis_pendidikan' && <p className="text-xs text-text-secondary">Tarif pendidikan diatur pada Penggajian → Pendidikan.</p>}
                {Object.entries(errors).filter(([key]) => key.startsWith('pegawai_data.')).map(([key, message]) => <p key={key} role="alert" className="form-error">{message}</p>)}
            </div>
        </details>
    </div>;
}
