import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const jp = (value) => number.format(value || 0);
const time = (value) => value?.slice(0, 5) || '—';

export default function PemantauanJp({ rows = [], summary = {} }) {
    const [expanded, setExpanded] = useState(false);
    const [unitId, setUnitId] = useState('');
    const units = summary.per_unit || [];
    const pendingNow = (summary.jp_lewat || 0) + (summary.jp_berjalan || 0);
    const urgent = useMemo(() => rows.filter((row) => !row.penugasan && row.status_waktu !== 'belum_mulai')
        .sort((a, b) => (a.status_waktu === 'lewat' ? 0 : 1) - (b.status_waktu === 'lewat' ? 0 : 1)
            || (a.jam_mulai || '').localeCompare(b.jam_mulai || '')), [rows]);
    const visible = useMemo(() => expanded
        ? rows.filter((row) => !unitId || String(row.unit_sekolah_id) === unitId)
            .sort((a, b) => (a.jam_mulai || '').localeCompare(b.jam_mulai || ''))
        : urgent.slice(0, 5), [expanded, unitId, rows, urgent]);

    if (!(summary.jp_total > 0)) return null;

    return (
        <section aria-labelledby="jp-monitor-title" className="overflow-hidden rounded-lg border border-border bg-white">
            <header className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                <div>
                    <h3 id="jp-monitor-title" className="text-base font-semibold text-text-primary">Presensi mengajar</h3>
                    <p className="mt-1 text-sm text-text-secondary">
                        {summary.hari_libur ? `Hari libur: ${summary.hari_libur}. Tidak ada KBM.`
                            : pendingNow > 0 ? `${jp(pendingNow)} JP sudah dimulai, presensi belum tercatat.`
                                : 'Tidak ada presensi mengajar yang perlu dicek saat ini.'}
                    </p>
                </div>
                {!summary.hari_libur && <p className="text-sm tabular-nums text-text-secondary">
                    <span className="font-semibold text-text-primary">{jp(Math.max(0, (summary.jp_total || 0) - (summary.jp_kosong || 0)))}</span> / {jp(summary.jp_total)} JP tercatat
                </p>}
            </header>

            {!summary.hari_libur && <>
                <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-border px-5 py-3 text-sm tabular-nums text-text-secondary">
                    {summary.jp_lewat > 0 && <span className="text-red-700">Terlewat <strong className="font-semibold">{jp(summary.jp_lewat)} JP</strong></span>}
                    {summary.jp_berjalan > 0 && <span>Berlangsung <strong className="font-semibold text-text-primary">{jp(summary.jp_berjalan)} JP</strong></span>}
                    <span>Belum mulai <strong className="font-semibold text-text-primary">{jp(summary.jp_belum_mulai)} JP</strong></span>
                    {summary.jp_penugasan > 0 && <span>Penugasan <strong className="font-semibold text-text-primary">{jp(summary.jp_penugasan)} JP</strong></span>}
                </div>

                {expanded && units.length > 1 && <div className="border-t border-border px-5 py-3">
                    <label className="flex items-center gap-3 text-sm text-text-secondary">
                        Unit
                        <select value={unitId} onChange={(event) => setUnitId(event.target.value)} className="max-w-full rounded-md border-border text-sm focus:border-primary focus:ring-primary">
                            <option value="">Semua unit</option>
                            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.singkatan || unit.nama}</option>)}
                        </select>
                    </label>
                </div>}

                <div id="jp-monitor-list">
                    {visible.length > 0 && <ul className="divide-y divide-border border-t border-border">
                        {visible.map((row) => {
                            const unit = row.unit_sekolah || units.find((item) => item.id === row.unit_sekolah_id);
                            const mapel = row.mata_pelajaran?.nama || row.pegawai_mapel?.mata_pelajaran?.nama || row.pegawaiMapel?.mataPelajaran?.nama;
                            const state = row.penugasan ? 'Penugasan' : row.status_waktu === 'lewat' ? 'Terlewat' : row.status_waktu === 'berjalan' ? 'Berlangsung' : 'Belum mulai';
                            return <li key={row.id} className="grid gap-x-5 gap-y-2 px-5 py-4 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(10rem,auto)]">
                                <div className="text-sm tabular-nums text-text-primary">
                                    {time(row.jam_mulai)}–{time(row.jam_selesai)}
                                    <p className="mt-1 text-xs text-text-secondary">{jp(row.jp)} JP</p>
                                </div>
                                <div className="min-w-0">
                                    <p className="break-words text-sm font-medium text-text-primary">{row.kelas_label || 'Kelas belum diisi'}{mapel ? ` · ${mapel}` : ''}</p>
                                    <p className="mt-1 break-words text-sm text-text-secondary">{row.pegawai?.nama_lengkap || 'Guru belum ditentukan'}{unit ? ` · ${unit.singkatan || unit.nama}` : ''}</p>
                                </div>
                                <div className="text-sm sm:text-right">
                                    <p className={row.status_waktu === 'lewat' && !row.penugasan ? 'font-medium text-red-700' : 'text-text-primary'}>{state}</p>
                                    {row.penugasan ? <p className="mt-1 text-xs text-text-secondary">{row.tujuan_penugasan || 'Tercatat sebagai penugasan'}</p>
                                        : row.status_waktu !== 'belum_mulai' && <p className="mt-1 text-xs text-text-secondary">{row.guru_hadir ? 'Presensi harian sudah tercatat' : 'Presensi harian belum tercatat'}</p>}
                                </div>
                            </li>;
                        })}
                    </ul>}
                    {expanded && visible.length === 0 && <p className="border-t border-border px-5 py-4 text-sm text-text-secondary">Tidak ada jadwal tanpa presensi pada unit ini.</p>}
                </div>

                {rows.length > 0 && <footer className="border-t border-border px-5 py-2">
                    <button type="button" onClick={() => { setExpanded(!expanded); setUnitId(''); }} aria-expanded={expanded} aria-controls="jp-monitor-list" className="inline-flex min-h-10 items-center gap-2 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                        {expanded ? 'Tampilkan yang perlu dicek' : `Lihat ${rows.length} jadwal tanpa presensi mengajar`}
                        <ChevronDown aria-hidden="true" className={`h-4 w-4 ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                </footer>}
            </>}
        </section>
    );
}
