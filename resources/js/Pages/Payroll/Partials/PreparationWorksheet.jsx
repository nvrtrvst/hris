import React, { Fragment, useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';

const number = (value) => Number(value).toLocaleString('id-ID', { maximumFractionDigits: 4 });
const amount = (value) => Number(value) === 0 ? '—' : Number(value).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const total = (rows, read) => {
    const cents = rows.reduce((sum, row) => {
        const [whole, fraction = ''] = String(read(row) || '0').split('.');
        const sign = whole.startsWith('-') ? -1n : 1n;
        return sum + sign * (BigInt(whole.replace('-', '') || '0') * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2)));
    }, 0n);
    const absolute = cents < 0n ? -cents : cents;
    return `${cents < 0n ? '-' : ''}${(absolute / 100n).toLocaleString('id-ID')}${absolute % 100n ? `,${String(absolute % 100n).padStart(2, '0')}` : ''}`;
};

export default function PreparationWorksheet({ rows = [], filters, active = false, renderDetails, renderStatus }) {
    const [search, setSearch] = useState('');
    const [scheme, setScheme] = useState('all');
    const [expanded, setExpanded] = useState(null);
    const [mobileExpanded, setMobileExpanded] = useState(null);
    const [wide, setWide] = useState(false);
    const filtered = useMemo(() => rows.filter((row) => (scheme === 'all' || row.scheme === scheme)
        && `${row.snapshot.employee_name} ${row.job} ${row.category}`.toLocaleLowerCase('id-ID').includes(search.toLocaleLowerCase('id-ID'))), [rows, scheme, search]);
    const sums = useMemo(() => active ? [null, null, null,
        ...['honor', 'position', 'operational', 'educationExtra', 'homeroom'].map((key) => total(filtered, (row) => row.matrixAmounts[key])),
        null, null, null, total(filtered, (row) => row.matrixAmounts.points), null, null,
        total(filtered, (row) => row.matrixAmounts.transport), total(filtered, (row) => row.matrixAmounts.deduction),
    ] : [null, null, null,
        total(filtered, (row) => row.snapshot.result.components[0].amount),
        ...['position_allowance', 'operational_allowance', 'education_allowance', 'homeroom_allowance'].map((key) => total(filtered, (row) => row.snapshot.input[key])),
        null, null, null, total(filtered, (row) => row.snapshot.result.components[1].amount),
        null, null, total(filtered, (row) => row.snapshot.result.components[6].amount), total(filtered, (row) => row.snapshot.result.deduction),
    ], [filtered, active]);
    const hasOther = active && filtered.some((row) => Number(row.otherAmount) !== 0);
    const countColumns = hasOther ? 20 : 19;
    const description = (index) => ({
        3: active ? 'JP dibayar × tarif, atau nominal tetap' : 'Beban × tarif × hadir %',
        11: active ? 'Jumlah komponen pendidikan & masa bakti' : '(Pendidikan + masa bakti) × pengali',
        14: 'Hari × tarif per hari',
    })[index];
    const groups = [['Honor kerja', 4], ['Tunjangan', 4], ['Pendidikan & masa bakti', 4], ['Transport', 3]];
    const headers = ['Beban', 'Tarif', active ? 'Pengaruh hadir' : 'Hadir %', 'Jumlah', 'Jabatan', 'Operasional', 'Pendidikan tambahan', 'Wali kelas', 'Pendidikan (poin)', 'Masa bakti (poin)', 'Pengali', 'Jumlah', 'Hari', 'Tarif/hari', 'Jumlah', 'Potongan'];
    return <section aria-labelledby="worksheet-title" className={`${wide ? 'fixed inset-0 z-[90] overflow-auto bg-white p-4' : ''} space-y-3`} onKeyDown={(event) => { if (event.key === 'Escape') setWide(false); }}>
        <header className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 id="worksheet-title" className="text-lg font-bold">Worksheet gabungan TU / Guru</h2><p className="text-sm text-slate-700">{filtered.length} pegawai · {filters.period} · {active ? 'draf payroll aktif' : 'versi terbaru per pegawai'}. Semua nominal dalam rupiah.</p></div>
            {!active && <>
            <button type="button" onClick={() => setWide(!wide)} className="btn-secondary min-h-11 px-3" aria-pressed={wide}>{wide ? 'Tutup layar penuh' : 'Layar penuh'}</button>
            <a href={route('payroll-preparation.worksheet-export', { unit: filters.unit, period: filters.period })} className="btn-secondary inline-flex min-h-11 items-center px-3">Excel seluruh pegawai</a>
            </>}
        </header>
        {!active && <div className="flex flex-wrap gap-3">
            <label className="flex min-w-48 flex-1 items-center gap-2 text-sm">Cari<input className="min-h-11 w-full rounded-lg border-slate-300" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nama, jabatan, kategori…" /></label>
            <label className="flex items-center gap-2 text-sm">Skema<select className="min-h-11 rounded-lg border-slate-300" value={scheme} onChange={(event) => setScheme(event.target.value)}><option value="all">Semua</option><option value="tu">TU</option><option value="guru">Guru</option></select></label>
        </div>}
        {active && <div className="space-y-2 lg:hidden">
            {filtered.map((row) => {
                const open = mobileExpanded === row.id;

                return <article key={row.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="min-w-0 font-bold [overflow-wrap:anywhere]">{row.snapshot.employee_name}</h3>
                        <p className="text-sm text-slate-700">Bersih <strong className="tabular-nums text-primary">{amount(row.snapshot.result.net)}</strong></p>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{row.job}</p>
                    {renderStatus?.(row.raw)}
                    <button type="button" aria-expanded={open} aria-controls={open ? `worksheet-mobile-${row.id}` : undefined}
                        className="btn-secondary mt-2 min-h-11 w-full"
                        onClick={() => setMobileExpanded(open ? null : row.id)}>
                        {open ? 'Tutup rincian' : 'Buka rincian gaji'}
                    </button>
                    {open && <div id={`worksheet-mobile-${row.id}`} className="mt-3 min-w-0 border-t border-slate-200 pt-3">
                        {renderDetails?.(row.raw, true)}
                    </div>}
                </article>;
            })}
            {filtered.length === 0 && <p role="status" className="p-3 text-sm">Tidak ada pegawai sesuai filter.</p>}
        </div>}
        <div tabIndex={0} aria-label="Tabel payroll, geser untuk melihat seluruh kolom" className={`${active ? 'hidden lg:block' : ''} max-h-[68vh] overflow-auto rounded-lg border border-slate-300 focus-visible:ring-2 focus-visible:ring-primary`}>
            <table className="w-full min-w-[2250px] border-separate border-spacing-0 text-sm [&_th.sticky.left-0]:max-sm:min-w-[180px] [&_th.sticky.left-0]:max-sm:max-w-[180px] [&_.right-0]:max-sm:static">
                <caption className="sr-only">{active ? 'Worksheet payroll aktif.' : 'Simulasi payroll gabungan.'} Klik nama atau jumlah untuk rincian.</caption>
                <thead className="sticky top-0 z-30 text-xs text-slate-800">
                    <tr className="h-10"><th rowSpan={2} scope="col" className="sticky left-0 z-40 min-w-[260px] border-b border-r border-slate-300 bg-slate-100 p-3 text-left">Pegawai / jabatan / kategori</th><th rowSpan={2} scope="col" className="border-b border-r border-slate-300 bg-slate-100 p-2">Skema</th>{groups.map(([name, span]) => <th key={name} colSpan={span} scope="colgroup" className="border-b border-r border-slate-300 bg-slate-100 px-2">{name}</th>)}{hasOther && <th rowSpan={2} className="border-b border-r border-slate-300 bg-slate-100 p-2" scope="col">Pendapatan lain<span className="block font-normal">Termasuk gaji pokok/bonus jika ada</span></th>}<th rowSpan={2} scope="col" className="border-b border-r border-slate-300 bg-slate-100 p-2">Potongan</th><th rowSpan={2} scope="col" className="sticky right-0 z-40 min-w-[150px] border-b border-l border-slate-300 bg-slate-100 p-3 text-right">Total diterima<span className="mt-1 block font-normal">Pendapatan − potongan</span></th></tr>
                    <tr>{headers.slice(0, -1).map((name, index) => <th key={index} scope="col" className="min-w-[100px] border-b border-r border-slate-300 bg-slate-50 p-2 text-right">{name}{description(index) && <span className="mt-1 block max-w-[170px] text-[11px] font-normal">{description(index)}</span>}</th>)}</tr>
                </thead>
                <tbody>{filtered.map((row) => {
                    const input = row.snapshot.input;
                    const result = row.snapshot.result;
                    const components = result.components;
                    const cells = row.displayCells || [
                        `${number(input.workload)} ${row.scheme === 'guru' ? 'JP/minggu' : 'jam (manual)'}`,
                        amount(input.honor_rate), `${number(input.attendance_percent)}%`, amount(components[0].amount),
                        amount(input.position_allowance), amount(input.operational_allowance), amount(input.education_allowance), amount(input.homeroom_allowance),
                        number(input.education_points), number(input.tenure_points), amount(input.point_rate), amount(components[1].amount),
                        input.transport_dates.length, amount(input.transport_rate), amount(components[6].amount), amount(result.deduction),
                    ];
                    const isOpen = expanded === row.id;
                    return <Fragment key={row.id}><tr className="group">
                        <th scope="row" className="sticky left-0 z-20 border-b border-r border-slate-200 bg-white p-3 text-left align-top"><button className="min-h-9 text-left font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2" aria-expanded={isOpen} aria-controls={`worksheet-detail-${row.id}`} onClick={() => setExpanded(isOpen ? null : row.id)}>{row.snapshot.employee_name}</button><p className="max-w-[250px] whitespace-normal text-xs font-normal text-slate-700">{row.job}</p><p className="text-xs font-normal text-slate-600">{row.category}</p>{renderStatus?.(row.raw)}</th>
                        <td className="border-b border-r border-slate-200 bg-white px-2 text-center text-xs">{row.scheme === 'unknown' ? 'Belum dikenali' : row.scheme.toUpperCase()}</td>
                        {cells.map((value, index) => <Fragment key={index}>{index === 15 && hasOther && <td className="border-b border-r border-slate-200 bg-white p-2 text-right"><button type="button" className="min-h-11 underline" aria-label={`Pendapatan lain ${row.snapshot.employee_name}`} onClick={() => setExpanded(isOpen ? null : row.id)}>{amount(row.otherAmount)}</button></td>}<td className="whitespace-nowrap border-b border-r border-slate-200 bg-white p-2 text-right tabular-nums">{[3, 11, 14, 15].includes(index) ? <button type="button" className="min-h-11 underline decoration-slate-300 underline-offset-4 hover:text-primary" aria-label={`${headers[index]}: ${value}, rincian ${row.snapshot.employee_name}`} aria-expanded={isOpen} aria-controls={`worksheet-detail-${row.id}`} onClick={() => setExpanded(isOpen ? null : row.id)}>{value}</button> : value}</td></Fragment>)}
                        <td className="sticky right-0 z-20 border-b border-l border-slate-300 bg-teal-50 p-3 text-right font-bold tabular-nums">{amount(result.net)}</td>
                    </tr>
                    {isOpen && active && <tr id={`worksheet-detail-${row.id}`}><td colSpan={countColumns} className="border-b border-slate-300 bg-slate-50 p-4">{renderDetails?.(row.raw)}</td></tr>}
                    {isOpen && !active && <tr id={`worksheet-detail-${row.id}`}><td colSpan={19} className="border-b border-slate-300 bg-slate-50 p-4"><div className="max-w-5xl space-y-3 whitespace-normal"><h3 className="font-bold">Rincian {row.snapshot.employee_name} · versi #{row.id}</h3><div className="grid gap-3 sm:grid-cols-3"><p>Honor: {components[0].formula} = <strong>{amount(components[0].amount)}</strong></p><p>Poin: {components[1].formula} = <strong>{amount(components[1].amount)}</strong></p><p>Transport: {components[6].formula} = <strong>{amount(components[6].amount)}</strong></p></div><p>Dasar manual: {input.notes}</p><p>Potongan: {input.deduction_reason || 'Tidak ada'}.</p><p>Tanggal transport: {input.transport_dates.join(', ') || 'Tidak ada'}</p><details><summary className="cursor-pointer py-2 font-semibold">Sumber jadwal mengajar</summary><p>Tahun ajaran {input.tahun_ajaran || '—'} / semester {input.semester || '—'}.</p><ul>{(row.snapshot.sources?.schedules || []).map((schedule) => <li key={schedule.id}>{schedule.hari} {schedule.jam_mulai}–{schedule.jam_selesai} · {(typeof schedule.mata_pelajaran === 'string' ? schedule.mata_pelajaran : schedule.mata_pelajaran?.nama) || 'Mapel belum tercatat'} · {schedule.kelas_label || 'Kelas belum diisi'}</li>)}</ul></details><div className="flex flex-wrap gap-4"><Link className="inline-flex min-h-11 items-center font-semibold underline" href={route('payroll-preparation.index', { ...filters, pegawai: row.pegawai_id, tahun_ajaran: input.tahun_ajaran || '', semester: input.semester || 1 })}>Ubah dan hitung ulang</Link><a className="inline-flex min-h-11 items-center font-semibold underline" href={route('payroll-preparation.export', row.id)}>Unduh Excel pegawai</a></div></div></td></tr>}
                    </Fragment>;
                })}</tbody>
                <tfoot className="sticky bottom-0 z-30"><tr className="font-bold"><th className="sticky left-0 z-40 border-t border-slate-300 bg-slate-100 p-3 text-left">Jumlah {filtered.length} pegawai</th><td className="border-t bg-slate-100" />{sums.map((sum, index) => <Fragment key={index}>{index === 15 && hasOther && <td className="border-t border-slate-300 bg-slate-100 p-2 text-right">{total(filtered, (row) => row.otherAmount)}</td>}<td className="border-r border-t border-slate-300 bg-slate-100 p-2 text-right tabular-nums">{sum ?? '—'}</td></Fragment>)}<td className="sticky right-0 z-40 border-l border-t border-slate-300 bg-teal-100 p-3 text-right tabular-nums">{total(filtered, (row) => row.snapshot.result.net)}</td></tr></tfoot>
            </table>
            {filtered.length === 0 && <p role="status" className="sticky left-0 p-5 text-sm">{rows.length ? 'Tidak ada pegawai sesuai pencarian. Ubah kata pencarian atau pilih Semua.' : active ? 'Tidak ada pegawai pada draft ini.' : 'Belum ada simulasi tersimpan. Pilih pegawai, lengkapi dasar hitung, lalu simpan.'}</p>}
        </div>
        <p className={`text-xs text-slate-700 ${active ? 'hidden lg:block' : ''}`}>{active ? 'Belum tercatat berarti dasar hitung belum tersimpan. Belum tersimpan di kolom transport berarti komponen tidak tercatat di draf ini. Kehadiran mengajar tercermin pada JP yang dibayar. Nominal tetap tidak memakai persentase hadir. Pendapatan lain tetap masuk total.' : 'Persentase dan poin masa bakti manual. Angka nol ditulis —. Tarif, persentase, dan beban berbeda satuan tidak dijumlahkan. Buka riwayat di bawah untuk versi lama.'}</p>
    </section>;
}
