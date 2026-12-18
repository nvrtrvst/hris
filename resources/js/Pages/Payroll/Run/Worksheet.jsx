import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, Label, PageHeader } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import axios from 'axios';
import { formatRupiah } from '@/Utils/format';
import { PAYROLL_STATUS_LABEL } from '@/Constants';
import RupiahInput from '@/Components/RupiahInput';
import WorksheetRowDetails from './WorksheetRowDetails';
import PreparationWorksheet from '../Partials/PreparationWorksheet';
import { activeMatrixRows } from './activeMatrixRows';
import { componentGroup, GROUPS, payrollError } from './worksheetPresentation';
import {
    ArrowLeft,
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    ClipboardList,
    FileText,
    Loader2,
    Lock,
    Maximize2,
    Minus,
    Plus,
    Save,
    Search,
    Sparkles,
    TrendingUp,
    Users,
    Wallet,
    X,
    Grid3X3,
} from 'lucide-react';

const STEPS = [
    { label: 'Pilih Periode', Icon: CalendarDays, done: true },
    { label: 'Review Worksheet', Icon: ClipboardList, active: true },
    { label: 'Finalisasi', Icon: Lock },
];

function ComponentEditor({ details, mobile, renderComponent }) {
    const [search, setSearch] = useState('');
    const visible = mobile && search.trim()
        ? details.filter((detail) => detail.nama_komponen.toLowerCase().includes(search.trim().toLowerCase()))
        : details;

    return <>
        {mobile && details.length > 6 && <label className="mb-3 block text-sm font-semibold">
            Cari komponen
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                className="input-field mt-1 min-h-11 text-base" />
        </label>}
        {visible.length === 0 && <p role="status" className="text-sm text-slate-600">Komponen tidak ditemukan.</p>}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visible.map(renderComponent)}</div>
    </>;
}

/** Identitas unik kolom = tipe + nama (ad-hoc dgn nama sama + tipe sama = 1 kolom). */
export default function RunPayrollWorksheet({ auth, month, year, periode, unit = null }) {
    const canEdit = !auth.permissions?.includes('view_all_units');
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [search, setSearch] = useState('');
    const [scheme, setScheme] = useState('all');
    const [wide, setWide] = useState(false);
    const [rowErrors, setRowErrors] = useState({});

    // Status simpan per baris: undefined | 'saving' | 'saved' | 'error'
    const [saveState, setSaveState] = useState({});
    const [dirtyIds, setDirtyIds] = useState(() => new Set());
    const rowsRef = useRef(rows);
    const dirtyRef = useRef(dirtyIds);
    const inFlightRef = useRef(new Map());
    const editVersionRef = useRef(new Map());
    rowsRef.current = rows;
    dirtyRef.current = dirtyIds;
    const [confirmAction, setConfirmAction] = useState(null);
    const [confirmBusy, setConfirmBusy] = useState(false);
    const [confirmError, setConfirmError] = useState('');

    // Modal tambah komponen khusus (ad-hoc)
    const [adHocTipe, setAdHocTipe] = useState(null); // null | 'pendapatan' | 'potongan'
    const [adHocName, setAdHocName] = useState('');
    const [adHocError, setAdHocError] = useState('');

    useEffect(() => {
        const warn = (event) => { if (dirtyRef.current.size) { event.preventDefault(); event.returnValue = ''; } };
        window.addEventListener('beforeunload', warn);
        const stop = router.on('before', (event) => {
            if (event.detail.visit.method === 'get' && dirtyRef.current.size && !window.confirm('Ada perubahan gaji yang belum tersimpan. Tinggalkan halaman dan abaikan perubahan tersebut?')) return false;
        });
        return () => { window.removeEventListener('beforeunload', warn); stop(); };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setLoadError('');
        axios.get(route('penggajian.run.worksheet_data', unit ? { month, year, unit } : { month, year }), { signal: controller.signal })
            .then((res) => {
                setRows(res.data);
                setLoading(false);
            })
            .catch((error) => {
                if (axios.isCancel(error)) return;
                setLoadError(payrollError(error, 'memuat draft'));
                setLoading(false);
            });
        return () => controller.abort();
    }, [month, year, unit]);

    const repeatedComponents = useMemo(() => {
        const repeated = new Set();
        rows.forEach((row) => {
            const seen = new Set();
            row.details.forEach((detail) => {
                const id = detail.komponen_gaji_id;
                if (id && seen.has(id)) repeated.add(id);
                seen.add(id);
            });
        });
        return repeated;
    }, [rows]);
    const keyOf = (detail) => detail.komponen_gaji_id && !repeatedComponents.has(detail.komponen_gaji_id)
        ? `${detail.tipe}::component:${detail.komponen_gaji_id}` : `${detail.tipe}::${detail.nama_komponen}`;

    // ── Kolom: dedupe (tipe, nama) urutan stabil dari data ──
    const columns = useMemo(() => {
        const seen = new Set();
        const cols = [];
        rows.forEach((r) => r.details.forEach((d) => {
            const key = keyOf(d);
            if (!seen.has(key)) {
                seen.add(key);
                cols.push({ ...d, key, group: componentGroup(d), isAdHoc: !d.komponen_gaji_id });
            }
        }));

        return cols.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
    }, [rows]);

    // ── Index O(1): penggajianId → (kolomKey → index detail) ──
    const detailIndexByRow = useMemo(() => {
        const map = new Map();
        rows.forEach((r) => {
            const m = new Map();
            r.details.forEach((d, i) => m.set(keyOf(d), i));
            map.set(r.id, m);
        });

        return map;
    }, [rows]);

    // ── Gaji bersih per baris (1 pass) ──
    const bersihByRow = useMemo(() => {
        const map = new Map();
        rows.forEach((r) => {
            let pd = 0;
            let pt = 0;
            r.details.forEach((d) => {
                const v = Number(d.nominal) || 0;
                if (d.tipe === 'pendapatan') pd += v;
                else pt += v;
            });
            map.set(r.id, pd - pt);
        });

        return map;
    }, [rows]);

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rows.filter((r) => {
            const nama = (r.pegawai?.nama_lengkap || '').toLowerCase();
            const nuptk = (r.pegawai?.nuptk || '').toLowerCase();

            return (scheme === 'all' || r.employee_group === scheme) && (nama.includes(q) || nuptk.includes(q));
        });
    }, [rows, search, scheme]);
    const matrixRows = useMemo(() => activeMatrixRows(filteredRows), [filteredRows]);

    const summary = useMemo(() => {
        let pendapatan = 0;
        let potongan = 0;
        filteredRows.forEach((r) => r.details.forEach((d) => {
            const v = Number(d.nominal) || 0;
            if (d.tipe === 'pendapatan') pendapatan += v;
            else potongan += v;
        }));

        return { pegawai: filteredRows.length, pendapatan, potongan, bersih: pendapatan - potongan };
    }, [filteredRows]);
    const allNet = useMemo(() => [...bersihByRow.values()].reduce((sum, amount) => sum + amount, 0), [bersihByRow]);
    const dirtyCount = dirtyIds.size;

    // ── Mutasi sel ──
    const updateCell = (rowId, col, value) => {
        const idx = detailIndexByRow.get(rowId)?.get(col.key);
        if (idx === undefined) return;

        const nextRows = rowsRef.current.map((r) => {
            if (r.id !== rowId) return r;
            const details = [...r.details];
            details[idx] = { ...details[idx], nominal: value === '' ? 0 : Number(value) };

            return { ...r, details };
        });
        rowsRef.current = nextRows;
        setRows(nextRows);
        editVersionRef.current.set(rowId, (editVersionRef.current.get(rowId) || 0) + 1);
        const nextDirty = new Set(dirtyRef.current).add(rowId);
        dirtyRef.current = nextDirty;
        setDirtyIds(nextDirty);
        setSaveState((prev) => {
            const next = { ...prev };
            delete next[rowId];

            return next;
        });
    };

    // ── Simpan per baris (hanya jika dirty) ──
    const saveRow = (row) => {
        if (!dirtyRef.current.has(row.id)) return Promise.resolve(true);
        const inFlight = inFlightRef.current.get(row.id);
        if (inFlight) return inFlight.then((ok) => ok && dirtyRef.current.has(row.id)
            ? saveRow(rowsRef.current.find((item) => item.id === row.id) || row)
            : ok);

        const current = rowsRef.current.find((item) => item.id === row.id) || row;
        const version = editVersionRef.current.get(row.id) || 0;
        setSaveState((prev) => ({ ...prev, [row.id]: 'saving' }));
        const request = axios.post(route('penggajian.run.worksheet_save', { month, year }), {
            penggajian_id: current.id,
            details: current.details,
        }).then(() => {
            if ((editVersionRef.current.get(row.id) || 0) === version) {
                const next = new Set(dirtyRef.current);
                next.delete(row.id);
                dirtyRef.current = next;
                setDirtyIds(next);
                setSaveState((prev) => ({ ...prev, [row.id]: 'saved' }));
            }
            return true;
        }).catch((error) => {
            setSaveState((prev) => ({ ...prev, [row.id]: 'error' }));
            setRowErrors((prev) => ({ ...prev, [row.id]: payrollError(error) }));
            return false;
        }).finally(() => inFlightRef.current.delete(row.id));
        inFlightRef.current.set(row.id, request);
        return request.then((ok) => {
            if (ok && dirtyRef.current.has(row.id)) return saveRow(rowsRef.current.find((item) => item.id === row.id) || row);
            if (ok) setTimeout(() => setSaveState((prev) => {
                const next = { ...prev };
                delete next[row.id];
                return next;
            }), 2500);
            return ok;
        });
    };

    /**
     * Simpan SEMUA baris dirty sekaligus. Return true jika semua sukses,
     * false jika ada yang gagal (baris gagal ditandai 'error' + tetap dirty).
     * Baris yang sedang 'saving' dilewati (hindari double-POST dgn saveRow blur).
     */
    const saveAllDirty = async () => {
        while (dirtyRef.current.size > 0) {
            const pending = [...dirtyRef.current]
                .map((id) => rowsRef.current.find((row) => row.id === id))
                .filter(Boolean);
            if (!pending.length) return false;
            const results = await Promise.all(pending.map(saveRow));
            if (results.some((ok) => !ok)) return false;
        }
        return true;
    };

    const finalize = () => setConfirmAction({ type: 'finalize' });

    // ── Komponen khusus (ad-hoc) ──
    const openAdHoc = (tipe) => {
        setAdHocTipe(tipe);
        setAdHocName('');
        setAdHocError('');
    };

    const submitAdHoc = (e) => {
        e.preventDefault();
        const nama = adHocName.trim();
        if (!nama) {
            setAdHocError('Nama komponen wajib diisi.');

            return;
        }
        if (columns.some((c) => c.tipe === adHocTipe && c.nama_komponen === nama)) {
            setAdHocError('Komponen dengan nama & tipe yang sama sudah ada di tabel.');

            return;
        }

        const nextRows = rowsRef.current.map((r) => ({
            ...r,
            details: [...r.details, { komponen_gaji_id: null, nama_komponen: nama, tipe: adHocTipe, nominal: 0 }],
        }));
        rowsRef.current = nextRows;
        setRows(nextRows);
        const nextDirty = new Set([...dirtyRef.current, ...rows.map((r) => r.id)]);
        nextRows.forEach((row) => editVersionRef.current.set(row.id, (editVersionRef.current.get(row.id) || 0) + 1));
        dirtyRef.current = nextDirty;
        setDirtyIds(nextDirty);
        setAdHocTipe(null);
        setAdHocName('');
        setAdHocError('');
    };

    const removeAdHocColumn = (col) => setConfirmAction({ type: 'remove-column', column: col });

    const runConfirmedAction = async () => {
        setConfirmBusy(true);
        setConfirmError('');
        if (confirmAction?.type === 'finalize') {
            const allSaved = await saveAllDirty();
            if (!allSaved) {
                setConfirmBusy(false);
                setConfirmError('Sebagian perubahan gagal disimpan. Periksa baris bertanda gagal, lalu coba lagi.');
                return;
            }
            router.post(route('penggajian.run.worksheet_finalize', { month, year }), unit ? { unit } : {}, {
                onError: (errors) => setConfirmError(Object.values(errors).flat().join(' ') || 'Payroll belum dikunci. Periksa data dan coba lagi.'),
                onSuccess: () => setConfirmAction(null),
                onFinish: () => {
                    setConfirmBusy(false);
                },
            });
            return;
        }
        if (confirmAction?.type === 'remove-column') {
            const { column } = confirmAction;
            const nextRows = rowsRef.current.map((r) => ({ ...r, details: r.details.filter((d) => keyOf(d) !== column.key) }));
            rowsRef.current = nextRows;
            setRows(nextRows);
            nextRows.forEach((row) => editVersionRef.current.set(row.id, (editVersionRef.current.get(row.id) || 0) + 1));
            const nextDirty = new Set([...dirtyRef.current, ...rowsRef.current.map((r) => r.id)]);
            dirtyRef.current = nextDirty;
            setDirtyIds(nextDirty);
        }
        setConfirmBusy(false);
        setConfirmAction(null);
    };

    const SaveStateChip = ({ row }) => {
        const state = saveState[row.id];
        if (state === 'saving') {
            return <span role="status" className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-info"><Loader2 className="h-3 w-3 animate-spin" /> Menyimpan…</span>;
        }
        if (state === 'saved') {
            return <span role="status" className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Tersimpan</span>;
        }
        if (state === 'error') {
            return <div role="alert" className="mt-2 max-w-[240px] whitespace-normal text-xs text-red-800"><p>{rowErrors[row.id]}</p><button type="button" onClick={() => saveRow(row)} className="min-h-9 font-semibold underline">Coba simpan lagi</button></div>;
        }
        if (dirtyIds.has(row.id)) {
            return <span role="status" className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-amber-800">Belum disimpan</span>;
        }

        return null;
    };

    return (
        <AdminShell user={auth.user} header={<h2 className="page-title">Worksheet Penggajian</h2>}>
            <Head title="Worksheet Draf" />

            <div className={`${wide ? 'fixed inset-0 z-[60] overflow-auto bg-white p-4 sm:p-6' : 'mx-auto w-full max-w-[min(100%,1800px)] min-w-0'} space-y-4`} onKeyDown={(event) => { if (event.key === 'Escape') setWide(false); }}>
                <PageHeader
                    eyebrow="Penggajian"
                    title="Worksheet Penggajian"
                    description={`Periksa gaji periode ${periode}. Semua nominal ditampilkan dalam rupiah.`}
                        actions={<div className="flex flex-wrap gap-2">
                            <Link href={route('komponen-gaji.matrix')} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-white px-3 text-sm font-semibold text-text-secondary hover:border-primary/30 hover:text-primary"><Grid3X3 className="h-4 w-4" /> Matrix gaji</Link>
                            <Link href={route('penggajian.index')} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-white px-3 text-sm font-semibold text-text-secondary hover:border-primary/30 hover:text-primary"><ArrowLeft className="h-4 w-4" /> Kembali</Link>
                        </div>}
                />

                    {/* Wizard steps */}
                    <div className="flex items-center justify-center gap-2 sm:gap-3">
                        {STEPS.map((s, i) => (
                            <React.Fragment key={s.label}>
                                <div className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
                                    s.done ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : s.active ? 'bg-primary text-white shadow-card'
                                            : 'bg-white border border-border text-text-secondary'
                                }`}>
                                    {s.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <s.Icon className="h-3.5 w-3.5" />}
                                    <span className="hidden sm:inline">{s.label}</span>
                                    <span className="sm:hidden">{i + 1}</span>
                                </div>
                                {i < STEPS.length - 1 && <ArrowRight className="h-4 w-4 text-border" />}
                            </React.Fragment>
                        ))}
                    </div>

                    <div className="space-y-4">
                    {/* Toolbar */}
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                        <p className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                            <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" /> Periode {periode}</span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">{PAYROLL_STATUS_LABEL.draft}</span>
                            <span className="text-xs text-text-secondary">{canEdit ? 'Nominal tersimpan otomatis saat kolom input ditinggalkan.' : 'Akses baca saja. Perubahan payroll dilakukan operator unit.'}</span>
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="secondary" size="sm" className={wide ? '' : 'hidden lg:inline-flex'} onClick={() => setWide(!wide)} aria-pressed={wide}><Maximize2 className="h-3.5 w-3.5" />{wide ? 'Tutup layar penuh' : 'Perbesar worksheet'}</Button>
                            {canEdit && <Button variant="secondary" size="sm" className="border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => openAdHoc('pendapatan')}>
                                <Plus className="h-3.5 w-3.5" /> Pendapatan Khusus
                            </Button>}
                            {canEdit && <Button variant="secondary" size="sm" className="border-rose-200 text-rose-600 hover:bg-rose-50" onClick={() => openAdHoc('potongan')}>
                                <Minus className="h-3.5 w-3.5" /> Potongan Khusus
                            </Button>}
                            {canEdit && dirtyCount > 0 && (
                                <Button variant="secondary" size="sm" onClick={() => saveAllDirty()}>
                                    <Save className="h-3.5 w-3.5" /> Simpan Semua ({dirtyCount})
                                </Button>
                            )}
                            {canEdit && <Button size="sm" className="min-h-11" disabled={loading || Boolean(loadError) || !rows.length} onClick={finalize}>
                                <Lock className="h-3.5 w-3.5" /> Kunci payroll
                            </Button>}
                        </div>
                    </div>

                    {/* Table */}
                    <Card className="overflow-hidden">
                        {loading ? (
                            <div className="flex flex-col items-center justify-center py-24 text-center">
                                <Loader2 className="mb-3 h-8 w-8 animate-spin text-primary" />
                                <p className="text-sm font-semibold text-text-secondary">Memuat draft worksheet…</p>
                                <p className="mt-1 text-xs text-text-muted">Menarik data penggajian periode {periode}.</p>
                            </div>
                        ) : loadError ? (
                            <div className="flex flex-col items-center py-24 text-center">
                                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50">
                                    <X className="h-8 w-8 text-danger" />
                                </div>
                                <p className="mt-4 text-base font-bold text-primary">Gagal memuat draft</p>
                                <p className="mt-1 max-w-sm text-sm text-text-secondary">{loadError}</p>
                                <Button variant="secondary" size="sm" className="mt-4" onClick={() => window.location.reload()}>Muat Ulang</Button>
                            </div>
                        ) : rows.length === 0 ? (
                            <div className="flex flex-col items-center py-24 text-center">
                                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface">
                                    <FileText className="h-8 w-8 text-border" />
                                </div>
                                <p className="mt-4 text-base font-bold text-primary">Draf belum tersedia</p>
                                <p className="mt-1 max-w-sm text-sm text-text-secondary">
                                    Jalankan <b>Run Payroll</b> (Step 1) untuk periode {periode} terlebih dahulu.
                                </p>
                                <Link href={route('penggajian.run')} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-white transition-colors hover:bg-primary-600">
                                    <Sparkles className="h-3.5 w-3.5" /> Buka Run Payroll
                                </Link>
                            </div>
                        ) : (
                            <>
                                <div className="flex flex-col gap-3 border-b border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                                    <p className="text-xs text-text-secondary">
                                        <b className="text-primary">{rows.length}</b> pegawai · <b className="text-emerald-600">{columns.filter((c) => c.tipe === 'pendapatan').length}</b> kolom pendapatan · <b className="text-rose-600">{columns.filter((c) => c.tipe === 'potongan').length}</b> kolom potongan
                                        <span className="ml-2 hidden text-[11px] text-text-muted md:inline">Nilai 0 menghilangkan komponen itu dari total payroll.</span>
                                    </p>
                                    <label className="flex items-center gap-2 text-sm font-semibold">Kelompok<select aria-label="Filter kelompok pegawai" className="min-h-11 rounded border-border text-sm" value={scheme} onChange={(event) => setScheme(event.target.value)}><option value="all">Semua pegawai</option><option value="guru">Guru</option><option value="tu">TU/non-guru</option><option value="unknown">Belum dikenali</option></select></label>
                                    <div className="relative w-full sm:w-64">
                                        <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                        <Input
                                            type="text"
                                            value={search}
                                            onChange={(e) => setSearch(e.target.value)}
                                            placeholder="Cari nama / NIP…"
                                            aria-label="Cari pegawai"
                                            className="min-h-11 pl-9 text-sm"
                                        />
                                    </div>
                                </div>
                                <p className="border-b border-border px-4 py-2 text-xs text-slate-700">Buka rincian gaji untuk memeriksa dan mengubah nominal. Ringkasan mengikuti filter. Penguncian mencakup seluruh draf di unit dan periode ini.</p>

                                <div className="p-2 sm:p-4">
                                    <PreparationWorksheet
                                        active
                                        rows={matrixRows}
                                        filters={{ period: periode, unit }}
                                        renderStatus={(row) => <SaveStateChip row={row} />}
                                        renderDetails={(row, mobile = false) => (
                                            <div className="space-y-4">
                                                {canEdit && (
                                                    <section aria-label={`Edit komponen gaji ${row.pegawai?.nama_lengkap}`}>
                                                        <h3 className="mb-2 font-semibold">Ubah nominal komponen</h3>
                                                        <ComponentEditor details={row.details} mobile={mobile} renderComponent={(detail) => {
                                                                const key = keyOf(detail);
                                                                const column = columns.find((item) => item.key === key);
                                                                return (
                                                                    <div key={key} className="rounded-lg border border-slate-200 bg-white p-3">
                                                                        <label className="mb-1 block text-sm font-medium">{detail.nama_komponen}</label>
                                                                        <RupiahInput
                                                                            className="input-field min-h-11 w-full text-base"
                                                                            value={detail.nominal}
                                                                            onChange={(value) => column && updateCell(row.id, column, value)}
                                                                            onBlur={() => saveRow(row)}
                                                                            onKeyDown={(event) => { if (event.key === 'Enter') event.target.blur(); }}
                                                                            aria-label={`${detail.nama_komponen}, ${row.pegawai?.nama_lengkap}`}
                                                                        />
                                                                        {!detail.komponen_gaji_id && (
                                                                            <button type="button" className="mt-2 min-h-9 text-sm font-semibold text-rose-700 underline" onClick={() => removeAdHocColumn({ key, nama_komponen: detail.nama_komponen })}>
                                                                                Hapus komponen khusus
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                );
                                                        }} />
                                                        {mobile && (
                                                            <Button variant="secondary" className="mt-3 min-h-11 w-full"
                                                                disabled={!dirtyIds.has(row.id) || saveState[row.id] === 'saving'}
                                                                onClick={() => saveRow(row)}>
                                                                {saveState[row.id] === 'saving' ? 'Menyimpan…' : 'Simpan nominal pegawai'}
                                                            </Button>
                                                        )}
                                                    </section>
                                                )}
                                                {mobile ? <details>
                                                    <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-primary">Lihat dasar perhitungan</summary>
                                                    <WorksheetRowDetails row={row} contentOnly />
                                                </details> : <WorksheetRowDetails row={row} contentOnly />}
                                            </div>
                                        )}
                                    />
                                </div>
                            </>
                        )}
                    </Card>
                    {canEdit && !loading && !loadError && rows.length > 0 && (
                        <Button className="min-h-11 w-full lg:hidden" onClick={finalize}>
                            <Lock className="h-4 w-4" /> Kunci payroll
                        </Button>
                    )}
                    </div>

                    {/* Summary footer */}
                    {!loading && !loadError && rows.length > 0 && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <div className="stat-card">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                                    <Users className="h-5 w-5 text-primary" />
                                </div>
                                <div>
                                    <p className="text-xl font-extrabold leading-none text-primary tabular-nums">{summary.pegawai}</p>
                                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">Pegawai</p>
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100">
                                    <TrendingUp className="h-5 w-5 text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-extrabold leading-none text-primary tabular-nums">{formatRupiah(summary.pendapatan)}</p>
                                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">Total Pendapatan</p>
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100">
                                    <Minus className="h-5 w-5 text-rose-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-extrabold leading-none text-primary tabular-nums">{formatRupiah(summary.potongan)}</p>
                                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">Total Potongan</p>
                                </div>
                            </div>
                            <div className="stat-card bg-primary text-white border-primary">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                                    <Wallet className="h-5 w-5 text-accent" />
                                </div>
                                <div>
                                    <p className="text-sm font-extrabold leading-none text-white tabular-nums">{formatRupiah(summary.bersih)}</p>
                                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-white/70">Total Gaji Bersih</p>
                                </div>
                            </div>
                        </div>
                    )}
            </div>

            <Modal show={canEdit && adHocTipe !== null} onClose={() => setAdHocTipe(null)} maxWidth="sm">
                <form onSubmit={submitAdHoc} className="px-6 py-5">
                    <div className="flex items-center gap-3 mb-4">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${adHocTipe === 'pendapatan' ? 'bg-emerald-100' : 'bg-rose-100'}`}>
                            {adHocTipe === 'pendapatan'
                                ? <Plus className="h-5 w-5 text-emerald-600" />
                                : <Minus className="h-5 w-5 text-rose-600" />}
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-primary">Tambah {adHocTipe === 'pendapatan' ? 'Pendapatan' : 'Potongan'} Khusus</h3>
                            <p className="text-xs text-text-secondary">Kolom baru akan ditambahkan ke SEMUA pegawai di worksheet.</p>
                        </div>
                    </div>

                    <div>
                        <Label htmlFor="ad-hoc-name" required>Nama Komponen</Label>
                        <Input
                            id="ad-hoc-name"
                            type="text"
                            autoFocus
                            value={adHocName}
                            onChange={(e) => setAdHocName(e.target.value)}
                            placeholder={adHocTipe === 'pendapatan' ? 'Contoh: Bonus THR, Uang Transport' : 'Contoh: Kasbon, Potongan Seragam'}
                            aria-invalid={Boolean(adHocError)}
                        />
                        {adHocError && <p className="mt-1 text-[10px] font-semibold text-rose-600">{adHocError}</p>}
                    </div>

                    <div className="mt-5 flex justify-end gap-3 border-t border-border pt-4">
                        <Button variant="secondary" onClick={() => setAdHocTipe(null)}>Batal</Button>
                        <Button type="submit">Tambah Kolom</Button>
                    </div>
                </form>
            </Modal>
            <Modal show={canEdit && Boolean(confirmAction)} onClose={() => !confirmBusy && setConfirmAction(null)} maxWidth="md" ariaLabel={confirmAction?.type === 'finalize' ? 'Kunci payroll' : 'Hapus komponen khusus'} fitVisualViewport>
                <div className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-6">
                    <h2 className="text-lg font-bold text-text-primary">
                        {confirmAction?.type === 'finalize' ? 'Kunci payroll?' : 'Hapus kolom komponen khusus?'}
                    </h2>
                    {confirmAction?.type === 'finalize' ? (
                        <>
                            <p className="text-sm text-text-secondary">
                                Payroll {periode}{unit ? ' untuk unit terpilih' : ''}, seluruh {rows.length} pegawai, total bersih {formatRupiah(allNet)}. Filter pencarian tidak membatasi pegawai yang dikunci.
                            </p>
                            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                                {dirtyCount > 0 ? `${dirtyCount} baris belum tersimpan. Sistem menyimpan semuanya sebelum mengunci.` : 'Draf akan dikunci dan siap dibayar. Setelah dikunci, nominal tidak dapat diedit.'}
                            </div>
                        </>
                    ) : (
                        <p className="text-sm text-text-secondary">
                            Kolom “{confirmAction?.column?.nama_komponen}” dihapus dari seluruh {rows.length} pegawai. Simpan perubahan agar penghapusan tercatat.
                        </p>
                    )}
                    {confirmError && <p role="alert" className="text-sm text-danger">{confirmError}</p>}
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" disabled={confirmBusy} onClick={() => setConfirmAction(null)}>Batal</Button>
                        <Button type="button" disabled={confirmBusy} onClick={runConfirmedAction}>
                            {confirmBusy ? 'Memproses…' : confirmAction?.type === 'finalize' ? 'Simpan & kunci' : 'Hapus kolom'}
                        </Button>
                    </div>
                </div>
            </Modal>
        </AdminShell>
    );
}
