import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';
import { Download, Maximize2, Minimize2, Search } from 'lucide-react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, PageHeader } from '@/Components/AdminUI';
import RekapTuDetails from './Partials/RekapTuDetails';

const count = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });

export default function RekapTu({ auth, units = [], pegawai = [], defaults = {} }) {
    const [filter, setFilter] = useState({ unit_sekolah_id: String(defaults.unit_sekolah_id || ''), pegawai_id: '', start_date: defaults.start_date, end_date: defaults.end_date });
    const [result, setResult] = useState(null);
    const [opened, setOpened] = useState(null);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState('');
    const pending = useRef(null);
    const pendingDetail = useRef(null);
    const [details, setDetails] = useState({});
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState('');
    const tablePanel = useRef(null);
    const [fullscreen, setFullscreen] = useState(false);
    useEffect(() => {
        const sync = () => setFullscreen(Boolean(document.fullscreenElement) && document.fullscreenElement === tablePanel.current);
        document.addEventListener('fullscreenchange', sync);
        return () => document.removeEventListener('fullscreenchange', sync);
    }, []);
    const toggleFullscreen = async () => {
        try {
            if (document.fullscreenElement === tablePanel.current) await document.exitFullscreen();
            else await tablePanel.current.requestFullscreen();
        } catch { setError('Mode layar penuh tidak tersedia pada browser ini. Tabel tetap dapat digeser.'); }
    };
    useEffect(() => () => { pending.current?.abort(); pendingDetail.current?.abort(); }, []);
    const people = useMemo(() => pegawai.filter((person) => person.unit_ids.includes(Number(filter.unit_sekolah_id))), [pegawai, filter.unit_sekolah_id]);

    const change = (fields) => { pending.current?.abort(); pendingDetail.current?.abort(); setDetails({}); setLoading(false); setFilter((current) => ({ ...current, ...fields })); setResult(null); setOpened(null); setError(''); };
    const loadDetail = async (id) => {
        pendingDetail.current?.abort();
        setDetailError('');
        if (details[id]) { setDetailLoading(false); return; }
        const controller = new AbortController();
        pendingDetail.current = controller;
        setDetailLoading(true);
        try {
            const { data } = await axios.get(route('laporan.rekap-tu.preview'), { params: { ...filter, pegawai_id: id, include_details: 1 }, signal: controller.signal });
            if (!data.employees?.[0]) throw new Error('Pegawai tidak ditemukan pada periode ini.');
            setDetails((current) => ({ ...current, [id]: data.employees[0] }));
        } catch (exception) {
            if (!controller.signal.aborted) setDetailError(exception.response?.data?.message || exception.message || 'Rincian gagal dimuat. Coba lagi.');
        } finally { if (pendingDetail.current === controller) setDetailLoading(false); }
    };
    const toggleDetail = (id) => {
        if (opened === id) { pendingDetail.current?.abort(); setOpened(null); return; }
        setOpened(id); loadDetail(id);
    };
    const preview = async (page = 1) => {
        pendingDetail.current?.abort(); setDetails({});
        setLoading(true); setError('');
        pending.current?.abort();
        const controller = new AbortController();
        pending.current = controller;
        try {
            const { data } = await axios.get(route('laporan.rekap-tu.preview'), { params: { ...filter, page }, signal: controller.signal });
            setResult(data); setOpened(null);
        } catch (exception) {
            if (controller.signal.aborted) return;
            setError(Object.values(exception.response?.data?.errors || {}).flat()[0]
                || exception.response?.data?.message || 'Rekap gagal dimuat. Periksa unit dan tanggal.');
        } finally { if (pending.current === controller) setLoading(false); }
    };
    const download = async () => {
        setExporting(true); setError('');
        try {
            const response = await fetch(`${route('laporan.rekap-tu.excel')}?${new URLSearchParams(filter).toString()}`);
            if (response.redirected || response.headers.get('content-type')?.includes('text/html')) {
                throw new Error('Sesi berakhir atau akses ditolak. Muat ulang halaman dan masuk kembali.');
            }
            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                throw new Error(Object.values(body.errors || {}).flat()[0] || body.message || 'Excel gagal dibuat. Coba lagi.');
            }
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement('a');
            link.href = url; link.download = `Rekap_Kerja_Pegawai_${filter.start_date}_${filter.end_date}.xlsx`;
            document.body.appendChild(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (exception) { setError(exception.message || 'Koneksi terputus saat membuat Excel.'); }
        finally { setExporting(false); }
    };

    return <AdminShell user={auth.user} header={<h2 className="page-title">Rekap Kerja Pegawai</h2>}>
        <Head title="Rekap Kerja Pegawai" />
        <div className="w-full min-w-0 space-y-5">
            <PageHeader eyebrow="Laporan" title="Rekap Kerja Pegawai" description="Lihat kehadiran, mengajar, pengawasan, dan piket per pegawai dalam satu periode." />
            <Card className="p-4 sm:p-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-sm font-semibold">Unit sekolah
                        <select className="select-field mt-1" value={filter.unit_sekolah_id} onChange={(event) => change({ unit_sekolah_id: event.target.value, pegawai_id: '' })}>
                            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.nama}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-semibold">Pegawai
                        <select className="select-field mt-1" value={filter.pegawai_id} onChange={(event) => change({ pegawai_id: event.target.value })}>
                            <option value="">Semua pegawai unit</option>
                            {people.map((person) => <option key={person.id} value={person.id}>{person.nama}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-semibold">Tanggal mulai
                        <input className="input-field mt-1" type="date" value={filter.start_date} onChange={(event) => change({ start_date: event.target.value })} />
                    </label>
                    <label className="text-sm font-semibold">Tanggal akhir
                        <input className="input-field mt-1" type="date" value={filter.end_date} onChange={(event) => change({ end_date: event.target.value })} />
                    </label>
                </div>
                <label className="mt-4 flex flex-wrap items-center gap-2 text-sm font-semibold">Pilih bulan
                    <input type="month" className="input-field w-auto" value={filter.start_date?.slice(0, 7) || ''} onChange={(event) => {
                        if (!event.target.value) return;
                        const [year, month] = event.target.value.split('-').map(Number);
                        const end = new Date(year, month, 0);
                        const localToday = new Date();
                        const today = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, '0')}-${String(localToday.getDate()).padStart(2, '0')}`;
                        const last = `${event.target.value}-${String(end.getDate()).padStart(2, '0')}`;
                        change({ start_date: `${event.target.value}-01`, end_date: last > today ? today : last });
                    }} />
                </label>
                <p className="mt-3 text-xs text-text-muted">Maksimal 31 hari. Persentase kehadiran memakai bobot status dan hari kerja unit. Belum presensi pulang dicatat terpisah; tidak mengubah persentase. Pengawasan dan piket “hadir” berarti ada presensi pada tugas tersebut; laporan piket yang dikirim diperiksa di Laporan Piket.</p>
                {error && <p role="alert" className="mt-3 rounded-lg bg-danger-light p-3 text-sm text-danger">{error}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                    <Button disabled={loading || !filter.unit_sekolah_id} onClick={() => preview()}><Search className="h-4 w-4" /> {loading ? 'Memuat…' : 'Tampilkan'}</Button>
                    <Button variant="secondary" disabled={!result || loading || exporting} onClick={download}><Download className="h-4 w-4" /> {exporting ? 'Membuat Excel…' : 'Unduh Excel'}</Button>
                </div>
            </Card>
            {result && <div ref={tablePanel} className={fullscreen ? 'h-screen bg-white p-3' : ''}><Card className={`overflow-hidden ${fullscreen ? 'flex h-full flex-col' : ''}`}>
                <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-border p-4">
                    <div>
                    <h3 className="font-bold text-text-primary">{count(result.total)} pegawai</h3>
                    <p className="text-xs text-text-muted">Kehadiran kantor dihitung per hari. Mengajar dihitung dalam JP; pengawasan dan piket dalam sesi. Klik nama pegawai untuk rincian dan perhitungan.</p>
                    </div>
                    <Button variant="secondary" onClick={toggleFullscreen} aria-pressed={fullscreen}>
                        {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                        {fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
                    </Button>
                </div>
                <div tabIndex={0} role="region" aria-label="Tabel rekap kerja pegawai, geser untuk melihat kolom lain" className={`overflow-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${fullscreen ? 'min-h-0 flex-1' : 'max-h-[75vh]'}`}>
                    <table className="w-full min-w-[800px] text-sm">
                        <thead className="bg-surface text-left text-xs text-text-muted"><tr>
                            {['Pegawai', 'Kehadiran harian', 'Mengajar', 'Perlu dicek'].map((heading, index) => <th key={heading} scope="col" className={`sticky top-0 bg-surface px-4 py-3 ${index === 0 ? 'left-0 z-30 w-56 min-w-[13rem] border-r border-border' : 'z-20'}`}>{heading}</th>)}
                        </tr></thead>
                        <tbody className="divide-y divide-border">{result.employees.map((person) => <Fragment key={person.id}>
                            <tr>
                                <td className="sticky left-0 z-10 min-w-[13rem] border-r border-border bg-white px-4 py-3 align-top"><button type="button" aria-expanded={opened === person.id} onClick={() => toggleDetail(person.id)} className="min-h-11 w-full break-words text-left font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{person.nama}<span className="mt-1 block text-xs font-normal">{opened === person.id ? 'Tutup rincian' : 'Lihat rincian'}</span></button></td>
                                <td className="min-w-[13rem] px-3 py-3">Hadir {person.hadir + person.telat} dari {person.hari_kerja} hari kerja<span className="mt-1 block text-xs text-text-secondary">{person.hadir} tepat waktu; {person.telat} terlambat</span></td>
                                <td className="whitespace-nowrap px-3">{person.summary.jp_terjadwal ? <>Hadir {count(person.summary.jp_hadir)} dari {count(person.summary.jp_terjadwal)} JP<span className="mt-1 block text-xs text-text-secondary">Lihat rincian per pelajaran dan kelas</span></> : 'Tidak ada jadwal'}</td>
                                <td className="px-3 py-3">{person.summary.belum_pulang ? `${person.summary.belum_pulang} hari tidak absen pulang. ` : ''}{person.alpa ? `${person.alpa} hari belum ada absen masuk. ` : ''}{!person.summary.belum_pulang && !person.alpa ? 'Tidak ada catatan absen yang kurang.' : ''}<span className="mt-1 block text-xs text-text-secondary">Lihat rincian untuk tanggal dan bukti absen.</span></td>
                            </tr>
                            {opened === person.id && <tr><td colSpan="4" className="bg-surface p-3">
                                {detailLoading && <p role="status" className="p-4 text-sm">Memuat rincian pegawai...</p>}
                                {detailError && <div role="alert" className="p-4 text-sm text-danger">{detailError}<Button variant="secondary" onClick={() => loadDetail(person.id)}>Coba lagi</Button></div>}
                                {!detailLoading && !detailError && details[person.id] && <RekapTuDetails person={details[person.id]} />}
                            </td></tr>}
                        </Fragment>)}</tbody>
                    </table>
                </div>
                {result.total === 0 && <p className="p-6 text-sm text-text-muted">Tidak ada pegawai aktif pada unit dan periode ini.</p>}
                {result.total > result.per_page && <div className="flex items-center justify-between border-t border-border p-4 text-sm">
                    <span>Halaman {result.page} dari {Math.ceil(result.total / result.per_page)}</span>
                    <div className="flex gap-2"><Button variant="secondary" disabled={loading || result.page <= 1} onClick={() => preview(result.page - 1)}>Sebelumnya</Button><Button variant="secondary" disabled={loading || result.page * result.per_page >= result.total} onClick={() => preview(result.page + 1)}>Berikutnya</Button></div>
                </div>}
            </Card></div>}
        </div>
    </AdminShell>;
}
