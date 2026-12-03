import React from 'react';
import { createPortal } from 'react-dom';
import { subscribeRouter } from '@/Utils/routerEvents';
import useNowEveryMinute from '@/Utils/useNowEveryMinute';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, EmptyState, Input, Select } from '@/Components/AdminUI';
function StatCard({ label, value, sub, active, onClick }) {
    return <button type="button" onClick={onClick} aria-pressed={Boolean(active)} className={`min-h-24 min-w-0 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${active ? 'border-primary bg-primary/5' : 'border-border bg-white hover:bg-surface'}`}>
        <span className="block text-sm text-text-secondary">{label}</span>
        <span className="mt-2 block break-words text-2xl font-semibold tabular-nums text-text-primary">{value}</span>
        {sub && <span className="mt-1 block text-xs text-text-secondary">{sub}</span>}
    </button>;
}
import Pagination from '@/Components/Pagination';
import Modal from '@/Components/Modal';
import { Head, Link, router } from '@inertiajs/react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale/id';
import { avatarTone, initials } from '@/Utils/avatar';
import {
    AlertTriangle,
    AlarmClock,
    CalendarDays,
    CalendarOff,
    CheckCircle2,
    ChevronRight,
    Clock3,
    FileDown,
    FileText,
    Filter,
    HeartPulse,
    History,
    Loader2,
    MapPin,
    RotateCcw,
    Search,
    ShieldAlert,
    UserRoundX,
    UserX,
    Users,
    X,
} from 'lucide-react';

const PegawaiAvatar = ({ pegawai, sizeClass = 'h-10 w-10', textClass = 'text-xs' }) => {
    const nama = pegawai?.nama_lengkap || '-';
    const foto = pegawai?.foto_url;
    const [failed, setFailed] = React.useState(false);

    React.useEffect(() => {
        setFailed(false);
    }, [foto]);

    if (foto && !failed) {
        return (
            <img
                src={foto}
                alt=""
                loading="lazy"
                onError={() => setFailed(true)}
                className={`${sizeClass} shrink-0 rounded-full object-cover ring-2 ring-white`}
            />
        );
    }

    return (
        <span className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full font-extrabold ring-2 ring-white ${textClass} ${avatarTone(nama)}`}>
            {initials(nama)}
        </span>
    );
};

const STATUS_META = {
    hadir: { label: 'Hadir', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
    telat: { label: 'Terlambat', badge: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
    sakit: { label: 'Sakit', badge: 'bg-purple-50 text-purple-700 border-purple-200', dot: 'bg-purple-500' },
    izin: { label: 'Izin', badge: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500' },
    cuti: { label: 'Cuti', badge: 'bg-cyan-50 text-cyan-700 border-cyan-200', dot: 'bg-cyan-500' },
    alpa: { label: 'Alpa', badge: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' },
    belum_presensi: { label: 'Belum Presensi', badge: 'bg-slate-50 text-slate-700 border-slate-200', dot: 'bg-slate-500' },
    tidak_wajib_presensi: { label: 'Tidak wajib presensi', badge: 'bg-slate-50 text-slate-700 border-slate-200', dot: 'bg-slate-500' },
};

const StatusBadge = ({ status }) => {
    const meta = STATUS_META[status] || { label: status, badge: 'bg-gray-50 text-gray-700 border-gray-200', dot: 'bg-gray-400' };

    return (
        <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border ${meta.badge}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
        </span>
    );
};

const LemburBadge = ({ status }) => {
    const map = {
        pending: 'bg-amber-50 text-amber-700 border-amber-200',
        disetujui: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        ditolak: 'bg-rose-50 text-rose-700 border-rose-200',
    };

    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${map[status] || map.pending}`}>
            <AlarmClock className="h-3 w-3" /> Lembur {status || 'Pending'}
        </span>
    );
};

// Tombol Setuju/Tolak lembur. Backend cek view_presensi + scope unit;
// pimpinan read-only jadi tidak ikut approve.
const bolehApproveLembur = (auth) =>
    Boolean(auth?.permissions?.includes('view_presensi')) && !(auth?.roles || []).includes('pimpinan');

const KoreksiLemburButton = ({ p, auth }) => {
    const [open, setOpen] = React.useState(false);
    const [loading, setLoading] = React.useState(false);
    const [data, setData] = React.useState(null);
    const [mode, setMode] = React.useState('mengajar');
    const [jadwalIds, setJadwalIds] = React.useState([]);
    const [alasan, setAlasan] = React.useState('');
    const [error, setError] = React.useState('');
    const [saving, setSaving] = React.useState(false);

    if (!p || !p.is_lembur || !['pending', 'ditolak'].includes(p.lembur_status) || !bolehApproveLembur(auth)) return null;

    const buka = async () => {
        setOpen(true);
        setLoading(true);
        setError('');
        setData(null);
        setAlasan('');
        setJadwalIds([]);

        try {
            const res = await fetch(route('presensi.koreksi-mode.opsi', p.id), { headers: { Accept: 'application/json' } });
            const body = await res.json();
            if (!res.ok) throw new Error(body.message || 'Gagal memuat opsi koreksi.');
            setData(body);
            setMode((body.jadwals || []).length > 0 ? 'mengajar' : 'kantor');
        } catch (e) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    };

    const simpan = () => {
        if (alasan.trim().length < 5) {
            setError('Alasan koreksi minimal 5 karakter.');
            return;
        }

        setSaving(true);
        setError('');
        router.post(route('presensi.koreksi-mode', p.id), {
            mode,
            jadwal_ids: mode === 'mengajar' ? jadwalIds : [],
            alasan,
        }, {
            preserveScroll: true,
            onSuccess: () => setOpen(false),
            onError: (errs) => setError(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan koreksi.'),
            onFinish: () => setSaving(false),
        });
    };

    const blocked = data?.blocked;
    const jadwals = data?.jadwals || [];

    return (
        <>
            <button
                type="button"
                onClick={buka}
                className="rounded-md bg-white px-2 py-1 text-[11px] font-bold text-primary ring-1 ring-border transition-colors hover:bg-surface"
            >
                Koreksi
            </button>

            <Modal show={open} onClose={() => setOpen(false)} maxWidth="lg" closeable={!saving}>
                <div className="max-h-[85vh] overflow-y-auto px-5 py-4">
                    <h3 className="text-base font-bold text-primary">Koreksi presensi lembur</h3>
                    <p className="mt-0.5 text-sm text-text-secondary">
                        {p.pegawai?.nama_lengkap || '-'} · {p.tanggal} · masuk {String(p.jam_masuk || '').substring(0, 5)}
                    </p>

                    {loading ? (
                        <p className="py-6 text-center text-sm text-text-secondary">Memuat jadwal…</p>
                    ) : (
                        <div className="mt-4 space-y-4">
                            {blocked && (
                                <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
                                    {blocked}
                                </div>
                            )}

                            {!blocked && (
                                <>
                                    <fieldset>
                                        <legend className="form-label">Jenis koreksi</legend>
                                        <div className="mt-1 space-y-2">
                                            {[
                                                { value: 'mengajar', label: 'Jadikan presensi mengajar', desc: 'Buat presensi per JP yang benar-benar dijalani.' },
                                                { value: 'kantor', label: 'Jadikan presensi kantor', desc: 'Ubah lembur menjadi presensi kantor.' },
                                                { value: 'batalkan', label: 'Batalkan lembur', desc: 'Hapus lembur tanpa membuat presensi.' },
                                            ].map((opt) => (
                                                <label
                                                    key={opt.value}
                                                    className={`flex cursor-pointer gap-2 rounded-lg border px-3 py-2 text-sm ${mode === opt.value ? 'border-primary bg-primary/5' : 'border-border bg-white'}`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name={`koreksi-mode-${p.id}`}
                                                        value={opt.value}
                                                        checked={mode === opt.value}
                                                        onChange={() => setMode(opt.value)}
                                                        className="mt-0.5 h-4 w-4 text-primary focus:ring-primary"
                                                    />
                                                    <span>
                                                        <span className="block font-semibold text-text-primary">{opt.label}</span>
                                                        <span className="block text-xs text-text-secondary">{opt.desc}</span>
                                                    </span>
                                                </label>
                                            ))}
                                        </div>
                                    </fieldset>

                                    {mode === 'mengajar' && (
                                        <fieldset>
                                            <legend className="form-label">Pilih JP yang dijalani</legend>
                                            {jadwals.length === 0 ? (
                                                <p className="mt-1 rounded-lg bg-surface px-3 py-2 text-sm text-text-secondary">
                                                    Tidak ada jadwal mengajar pada tanggal ini. Pilih &ldquo;Jadikan presensi kantor&rdquo; atau &ldquo;Batalkan lembur&rdquo;.
                                                </p>
                                            ) : (
                                                <div className="mt-1 space-y-1.5">
                                                    {jadwals.map((j) => (
                                                        <label
                                                            key={j.id}
                                                            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${j.sudah_presensi ? 'cursor-default border-border bg-surface' : 'cursor-pointer border-border bg-white'}`}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                disabled={j.sudah_presensi}
                                                                checked={jadwalIds.includes(j.id)}
                                                                onChange={(e) => setJadwalIds((prev) => e.target.checked ? [...prev, j.id] : prev.filter((id) => id !== j.id))}
                                                                className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
                                                            />
                                                            <span className="min-w-0">
                                                                <span className="block font-semibold text-text-primary">
                                                                    {j.mapel || 'Mengajar'} · {j.kelas || 'Tanpa kelas'}
                                                                </span>
                                                                <span className="block text-xs text-text-secondary">
                                                                    {j.jam} · {j.unit || '-'}
                                                                    {j.sudah_presensi && <span className="ml-1 font-semibold text-text-secondary">Sudah tercatat</span>}
                                                                </span>
                                                            </span>
                                                        </label>
                                                    ))}
                                                </div>
                                            )}
                                        </fieldset>
                                    )}

                                    {mode === 'kantor' && data?.kantor_ada && (
                                        <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
                                            Sudah ada presensi kantor pada tanggal ini.
                                        </div>
                                    )}

                                    {mode === 'batalkan' && (
                                        <p className="rounded-lg bg-surface px-3 py-2 text-sm text-text-secondary">
                                            Baris lembur akan dihapus dan tidak bisa dikembalikan.
                                        </p>
                                    )}

                                    <div>
                                        <label htmlFor={`alasan-koreksi-${p.id}`} className="form-label">Alasan koreksi</label>
                                        <textarea
                                            id={`alasan-koreksi-${p.id}`}
                                            value={alasan}
                                            onChange={(e) => setAlasan(e.target.value)}
                                            rows={3}
                                            maxLength={500}
                                            className="input-field"
                                            placeholder="Contoh: salah menekan Mode Lembur saat akan presensi mengajar"
                                        />
                                        <p className="form-hint">Minimal 5 karakter.</p>
                                    </div>

                                    {error && <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</div>}
                                </>
                            )}

                            <div className="flex justify-end gap-2 border-t border-border pt-3">
                                <button type="button" onClick={() => setOpen(false)} disabled={saving} className="btn-secondary">
                                    Batal
                                </button>
                                {!blocked && (
                                    <button
                                        type="button"
                                        onClick={simpan}
                                        disabled={saving || loading || alasan.trim().length < 5 || (mode === 'mengajar' && jadwalIds.length === 0) || (mode === 'kantor' && data?.kantor_ada)}
                                        className={mode === 'batalkan' ? 'btn-danger' : 'btn-primary'}
                                    >
                                        {saving ? 'Menyimpan…' : mode === 'batalkan' ? 'Batalkan lembur' : 'Simpan koreksi'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </Modal>
        </>
    );
};

const LemburActions = ({ p, auth }) => {
    if (!p || !bolehApproveLembur(auth)) return null;

    const pending = p.lembur_status === 'pending';
    const bolehKoreksi = ['pending', 'ditolak'].includes(p.lembur_status);
    if (!pending && !bolehKoreksi) return null;

    return (
        <div className="mt-1.5 flex flex-wrap gap-1">
            {pending && (
                <>
                    <button
                        type="button"
                        onClick={() => router.post(route('presensi.approveLembur', p.id), {}, { preserveState: true })}
                        className="rounded-md bg-emerald-500 px-2 py-1 text-[11px] font-bold text-white transition-colors hover:bg-emerald-600"
                    >
                        Setuju
                    </button>
                    <button
                        type="button"
                        onClick={() => router.post(route('presensi.rejectLembur', p.id), {}, { preserveState: true })}
                        className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-bold text-white transition-colors hover:bg-rose-600"
                    >
                        Tolak
                    </button>
                </>
            )}
            <KoreksiLemburButton p={p} auth={auth} />
        </div>
    );
};

const TugasLuarBadge = ({ status, onClick }) => {
    const map = {
        pending: 'bg-sky-50 text-sky-700 border-sky-200',
        disetujui: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        ditolak: 'bg-rose-50 text-rose-700 border-rose-200',
    };

    return (
        <button
            type="button"
            onClick={onClick}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border transition-opacity hover:opacity-80 cursor-pointer ${map[status] || map.pending}`}
        >
            Penugasan {status || 'Pending'}
        </button>
    );
};

const TugasLuarCell = ({ p, openTugasLuar }) => (
    <td className="hidden lg:table-cell px-4 py-4 whitespace-nowrap">
        {p.is_tugas_luar ? (
            <div>
                <TugasLuarBadge status={p.tugas_luar_status} onClick={() => openTugasLuar(p)} />
                {p.tujuan && (
                    <p className="mt-1 max-w-[160px] whitespace-normal break-words text-[11px] leading-tight text-text-secondary">{p.tujuan}</p>
                )}
            </div>
        ) : <span className="text-xs text-text-secondary">—</span>}
    </td>
);

const buildGroups = (data) => {
    const map = new Map();
    for (const p of data) {
        const key = `${p.pegawai_id}__${p.tanggal}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(p);
    }

    // Kronologis per grup: JP auto-cover (jam_masuk NULL) sort di antara
    // JP main via jam_mulai jadwal — bukan via jam_masuk presensi.
    for (const group of map.values()) {
        group.sort((a, b) => {
            const ja = a.jadwal?.jam_mulai || a.jam_masuk || 'zz';
            const jb = b.jadwal?.jam_mulai || b.jam_masuk || 'zz';
            return ja.localeCompare(jb);
        });
    }

    return Array.from(map.values());
};

const buildMapelGroups = (children) => {
    const groups = [];
    const groupByKey = new Map();
    const others = [];
    for (const c of children) {
        if (!c.jadwal || c.is_tugas_luar || c.jadwal.jenis_jadwal !== 'mengajar') {
            others.push(c);
            continue;
        }
        const nama = c.jadwal.mata_pelajaran?.nama || 'Lainnya';
        const kelas = c.jadwal.kelas_label || '';
        const key = `${nama}|||${kelas}`;
        let g = groupByKey.get(key);
        if (!g) {
            g = { key, nama, kelas, items: [] };
            groups.push(g);
            groupByKey.set(key, g);
        }
        g.items.push(c);
    }
    groups.sort((a, b) => (a.items[0].jadwal?.jam_mulai || '').localeCompare(b.items[0].jadwal?.jam_mulai || ''));
    for (const g of groups) g.items.sort((a, b) => (a.jadwal?.jam_mulai || '').localeCompare(b.jadwal?.jam_mulai || ''));
    return { groups, others };
};

const RingkasChildren = React.memo(({ items, groupKey, auth, now, openReview, openAudit, openTugasLuar, setConfirmStatus, pengawasUasHari = {} }) => {
    const [expandedMapel, setExpandedMapel] = React.useState({});
    const isUasDay = Boolean(pengawasUasHari[groupKey.replace('__', '|')])
        || items.some((item) => item.jadwal?.jenis_jadwal === 'pengawas_ujian');
    const visibleItems = React.useMemo(
        () => isUasDay ? items.filter((item) => item.jadwal?.jenis_jadwal !== 'mengajar') : items,
        [isUasDay, items],
    );
    const { groups: mapelGroups, others } = React.useMemo(() => buildMapelGroups(visibleItems), [visibleItems]);
    const rows = [];

    others.forEach((c, ci) => {
        const isLast = ci === others.length - 1 && mapelGroups.length === 0;
        rows.push(
            <tr key={c.id} className={`bg-surface/40 ${isLast ? 'border-b-2 border-border' : ''}`}>
                <td className="px-4 py-3 whitespace-nowrap pl-12">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">{c.is_tugas_luar ? 'Penugasan' : c.jadwal?.jenis_jadwal === 'pengawas_ujian' ? 'Mengawas' : c.jadwal?.jenis_jadwal === 'piket' ? 'Piket' : c.jadwal?.jenis_jadwal === 'mengajar' ? 'Mengajar' : 'Lainnya'}</span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap"></td>
                <td className="px-4 py-3 whitespace-nowrap">
                    {c.is_tugas_luar ? (
                        <div className="text-xs leading-tight">
                            <div className="font-semibold text-primary">{c.tujuan || 'Penugasan'}</div>
                            <div className="text-text-secondary">{c.keterangan || '—'}</div>
                        </div>
                    ) : c.jadwal ? (
                        <div className="text-xs leading-tight">
                            <div className="flex items-center gap-2">
                                <span className="font-semibold text-primary">{c.jadwal.jenis_jadwal === 'pengawas_ujian' ? 'Mengawas' : c.jadwal.jenis_jadwal === 'piket' ? 'Piket' : c.jadwal.mata_pelajaran?.nama || 'Jadwal'}</span>
                                <JadwalStatusBadge p={c} now={now} />
                            </div>
                            <div className="text-text-secondary">{c.jadwal.kelas_label || '—'}</div>
                            <div className="font-mono text-[11px] text-text-secondary">{c.jadwal.jam_mulai?.substring(0, 5)}–{c.jadwal.jam_selesai?.substring(0, 5)}</div>
                        </div>
                    ) : <span className="text-xs text-text-secondary">—</span>}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                    {c.jam_masuk
                                ? <span className="font-mono text-base font-semibold text-text-primary">{c.jam_masuk.substring(0, 8)}</span>
                        : <span className="text-sm text-text-secondary">—</span>}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                    {c.jam_keluar
                                ? <span className="font-mono text-base font-semibold text-text-primary">{c.jam_keluar.substring(0, 8)}</span>
                        : <span className="text-sm text-text-secondary">—</span>}
                </td>
                <td className="hidden px-4 py-4 whitespace-nowrap lg:table-cell">
                    {c.is_tugas_luar ? (
                        (c.foto_masuk_url || (c.foto_kegiatan_urls || []).length > 0) ? (
                            <div className="flex flex-wrap gap-1.5">
                                {c.foto_masuk_url
                                    ? <a href={c.foto_masuk_url} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border"><img src={c.foto_masuk_url} alt="Masuk" className="h-full w-full object-cover" loading="lazy" /></a>
                                    : null}
                                {(c.foto_kegiatan_urls || []).map((u, i) => (
                                    <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border hover:ring-2 hover:ring-primary transition-shadow" title={`Bukti kegiatan ${i + 1}`}><img src={u} alt={`Bukti ${i + 1}`} className="h-full w-full object-cover" loading="lazy" /></a>
                                ))}
                            </div>
                        ) : <span className="text-[11px] text-text-muted">tanpa foto</span>
                    ) : <span className="text-[11px] text-text-muted">tanpa foto</span>}
                </td>
                <td className="hidden px-4 py-4 whitespace-nowrap lg:table-cell">
                    {c.is_lembur ? (
                        <div>
                            <LemburBadge status={c.lembur_status} />
                            <LemburActions p={c} auth={auth} />
                        </div>
                    ) : <span className="text-xs text-text-secondary">—</span>}
                </td>
                <td className="hidden px-4 py-4 whitespace-nowrap lg:table-cell">
                    {c.is_tugas_luar ? (
                        <div>
                            <TugasLuarBadge status={c.tugas_luar_status} onClick={() => openTugasLuar(c)} />
                            {c.tujuan && <p className="mt-1 max-w-[160px] whitespace-normal break-words text-[11px] leading-tight text-text-secondary">{c.tujuan}</p>}
                        </div>
                    ) : <span className="text-xs text-text-secondary">—</span>}
                </td>
                <td className="px-4 py-4 whitespace-nowrap">
                    {auth.permissions?.includes('manage_master_data') ? (
                        <select
                            className={`cursor-pointer rounded-full border px-3 py-1 pr-7 text-[11px] font-bold uppercase shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30 ${STATUS_META[c.status]?.badge || 'bg-gray-50 text-gray-700 border-gray-200'}`}
                            value={c.status}
                            onChange={(e) => setConfirmStatus({ id: c.id, statusLama: c.status, statusBaru: e.target.value })}
                        >
                            <option value="hadir">Hadir</option>
                            <option value="telat">Telat</option>
                            <option value="sakit">Sakit</option>
                            <option value="izin">Izin</option>
                            <option value="cuti">Cuti</option>
                            <option value="alpa">Alpa</option>
                        </select>
                    ) : (
                        <StatusBadge status={c.status} />
                    )}
                </td>
                {auth.permissions?.includes('manage_master_data') && (
                    <td className="px-4 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                            {c.lokasi_perlu_review && (
                                <button onClick={() => openReview(c)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-amber-600 transition-colors hover:bg-amber-50 md:min-h-0 md:min-w-0 md:p-1.5" title="Detail review anti-spoof"><ShieldAlert className="h-4 w-4" /></button>
                            )}
                            {auth.permissions?.includes('manage_master_data') && (
                                <button onClick={() => openAudit(c)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" title="Riwayat perubahan"><History className="h-4 w-4" /></button>
                            )}
                        </div>
                    </td>
                )}
            </tr>
        );
    });

    mapelGroups.forEach((mg, gi) => {
        const mkey = `${groupKey}__${mg.key}`;
        const mIsOpen = Boolean(expandedMapel[mkey]);
        const isLastGroup = gi === mapelGroups.length - 1;
        const firstItem = mg.items[0];
        const lastItem = mg.items[mg.items.length - 1];
        const timeRange = `${firstItem.jadwal?.jam_mulai?.substring(0, 5) || '?'}–${lastItem.jadwal?.jam_selesai?.substring(0, 5) || '?'}`;
        // Durasi jam, bukan jumlah baris (reza-style slot 4 jam = 1 baris jadwal
        // tapi 6 JP payroll dgn durasi_jp 40 — tampil "(1 JP)" membingungkan).
        const totalJam = mg.items.reduce((acc, c) => {
            if (!c.jadwal?.jam_mulai || !c.jadwal?.jam_selesai) return acc;
            const [h1, m1] = c.jadwal.jam_mulai.split(':').map(Number);
            const [h2, m2] = c.jadwal.jam_selesai.split(':').map(Number);
            return acc + Math.max(0, (h2 - h1) * 60 + (m2 - m1));
        }, 0);
        const durasiLabel = (totalJam / 60).toLocaleString('id-ID', { maximumFractionDigits: 1 });

        rows.push(
            <tr key={mkey} className="bg-surface/40 hover:bg-surface/60 transition-colors">
                <td className="px-4 py-2.5 whitespace-nowrap pl-12">
                    <button
                        type="button"
                        onClick={() => setExpandedMapel((s) => ({ ...s, [mkey]: !s[mkey] }))}
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white hover:text-primary"
                        title={mIsOpen ? 'Tutup rincian mapel' : 'Buka rincian mapel'}
                        aria-label={mIsOpen ? `Tutup rincian ${mg.nama}` : `Buka rincian ${mg.nama}`}
                        aria-expanded={mIsOpen}
                    >
                        <ChevronRight className={`h-4 w-4 transition-transform ${mIsOpen ? 'rotate-90' : ''}`} />
                    </button>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap"></td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                    <div className="text-xs leading-tight">
                        <span className="font-semibold text-primary">{mg.nama}</span>
                        <div className="text-text-secondary">{mg.kelas || '—'}</div>
                        <div className="font-mono text-[11px] text-text-secondary">{timeRange} ({durasiLabel} jam)</div>
                    </div>
                </td>
                <td className="hidden px-0 py-0 md:table-cell lg:hidden" colSpan={5}></td><td className="hidden px-0 py-0 lg:table-cell" colSpan={7}></td>
            </tr>
        );

        if (mIsOpen) {
            mg.items.forEach((c, ci) => {
                const isLast = isLastGroup && ci === mg.items.length - 1;
                rows.push(
                    <tr key={c.id} className={`${c.is_sintetis ? 'bg-slate-50/60 ' : 'bg-surface/30 '}${isLast ? 'border-b-2 border-border' : ''}`}>
                        <td className="px-4 py-3 whitespace-nowrap pl-16">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">JP</span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap"></td>
                        <td className="px-4 py-3 whitespace-nowrap">
                            <div className="text-xs leading-tight">
                                <div className="flex items-center gap-2">
                                    <span className="font-semibold text-primary">{c.jadwal?.mata_pelajaran?.nama || 'Jadwal'}</span>
                                    <JadwalStatusBadge p={c} now={now} />
                                </div>
                                <div className="text-text-secondary">{c.jadwal?.kelas_label || '—'}</div>
                                <div className="font-mono text-[11px] text-text-secondary">{c.jadwal?.jam_mulai?.substring(0, 5)}–{c.jadwal?.jam_selesai?.substring(0, 5)}</div>
                            </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                            {c.jam_masuk
                        ? <span className="font-mono text-base font-semibold text-text-primary">{c.jam_masuk.substring(0, 8)}</span>
                                : <span className="text-sm text-text-secondary">—</span>}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                            {c.jam_keluar
                        ? <span className="font-mono text-base font-semibold text-text-primary">{c.jam_keluar.substring(0, 8)}</span>
                                : <span className="text-sm text-text-secondary">—</span>}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                            <span className="text-[11px] text-text-muted">tanpa foto</span>
                        </td>
                        <td className="hidden px-4 py-4 whitespace-nowrap lg:table-cell">
                            {c.is_lembur ? (
                        <div>
                            <LemburBadge status={c.lembur_status} />
                            <LemburActions p={c} auth={auth} />
                        </div>
                    ) : <span className="text-xs text-text-secondary">—</span>}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                            <span className="text-xs text-text-secondary">—</span>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                            {auth.permissions?.includes('manage_master_data') && !c.is_sintetis ? (
                                <select
                                    className={`cursor-pointer rounded-full border px-3 py-1 pr-7 text-[11px] font-bold uppercase shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30 ${STATUS_META[c.status]?.badge || 'bg-gray-50 text-gray-700 border-gray-200'}`}
                                    value={c.status}
                                    onChange={(e) => setConfirmStatus({ id: c.id, statusLama: c.status, statusBaru: e.target.value })}
                                >
                                    <option value="hadir">Hadir</option>
                                    <option value="telat">Telat</option>
                                    <option value="sakit">Sakit</option>
                                    <option value="izin">Izin</option>
                                    <option value="cuti">Cuti</option>
                                    <option value="alpa">Alpa</option>
                                </select>
                            ) : (
                                <StatusBadge status={c.status} />
                            )}
                        </td>
                        {auth.permissions?.includes('manage_master_data') && (
                            <td className="px-4 py-4 whitespace-nowrap text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                    {!c.is_sintetis && (
                                        <>
                                            {c.lokasi_perlu_review && (
                                                <button onClick={() => openReview(c)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-amber-600 transition-colors hover:bg-amber-50 md:min-h-0 md:min-w-0 md:p-1.5" title="Detail review anti-spoof"><ShieldAlert className="h-4 w-4" /></button>
                                            )}
                                            <button onClick={() => openAudit(c)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" title="Riwayat perubahan"><History className="h-4 w-4" /></button>
                                        </>
                                    )}
                                </div>
                            </td>
                        )}
                    </tr>
                );
            });
        }
    });

    return rows;
});

const lokasiLabel = (pegawai) => {
    if (!pegawai?.lokasis?.length) return null;
    return pegawai.lokasis.map((l) => {
        const unitNama = pegawai.units?.find((u) => u.id === l.unit_sekolah_id)?.nama || '';
        return unitNama ? `${unitNama} ${l.nama}` : l.nama;
    }).join(', ');
};
const presensiLokasiLabel = (presensi, key) => {
    const loc = key === 'masuk' ? presensi.unit_lokasi_masuk : presensi.unit_lokasi_keluar;
    return loc?.nama || null;
};

const buildRingkasLabel = ({ hasKantor, hasMengajar, hasMengawas, hasPiket, hasTugasLuar, hasLembur }) => {
    const parts = [];
    if (hasKantor) parts.push('Kantor');
    if (hasMengawas) parts.push('Mengawas');
    else if (hasMengajar) parts.push('Mengajar');
    if (hasPiket) parts.push('Piket');

    if (parts.length === 0) {
        if (hasTugasLuar) return 'Penugasan';
        if (hasLembur) return 'Lembur';
        return '';
    }

    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return `${parts[0]} dan ${parts[1]}`;

    return `${parts[0]}, ${parts[1]}, dan ${parts[2]}`;
};

const RingkasBody = ({ data, auth, now, expanded, setExpanded, openReview, openAudit, openTugasLuar, setConfirmStatus, piketHari = {}, pengawasUasHari = {} }) => {
    const groups = React.useMemo(() => buildGroups(data), [data]);

    return groups.map((group) => {
        const kantorRow = group.find((g) => g.tipe_presensi === 'kantor' && !g.is_lembur && !g.is_tugas_luar);
        // Utamakan baris presensi nyata sebagai induk: baris sintetis (JP
        // terjadwal tanpa presensi) hanya jadi induk bila memang itu satu-satunya
        // data yang ada untuk hari itu.
        const parent = kantorRow || group.find((g) => !g.is_sintetis) || group[0];
        const children = group.filter((g) => g !== parent);
        const key = `${parent.pegawai_id}__${parent.tanggal}`;
        const isOpen = Boolean(expanded[key]);
        const lembur = group.find((g) => g.is_lembur);
        const tugasLuar = group.find((g) => g.is_tugas_luar);
        const nama = parent.pegawai?.nama_lengkap || '-';
        const parentTelat = kantorRow ? kantorRow.status === 'telat' : false;
        const piketKey = `${parent.pegawai_id}|${String(parent.tanggal || '').substring(0, 10)}`;
        const hasKantor = Boolean(kantorRow)
            || (parent.tipe_presensi === 'kantor' && !parent.is_lembur && !parent.is_tugas_luar);
        const hasMengajar = (parent.jadwal?.jenis_jadwal === 'mengajar' && !parent.is_tugas_luar && !parent.is_lembur)
            || children.some((c) => c.jadwal?.jenis_jadwal === 'mengajar' && !c.is_tugas_luar && !c.is_lembur);
        const hasMengawas = Boolean(pengawasUasHari[piketKey])
            || parent.jadwal?.jenis_jadwal === 'pengawas_ujian'
            || children.some((c) => c.jadwal?.jenis_jadwal === 'pengawas_ujian');
        const hasPiket = Boolean(piketHari[piketKey])
            || parent.jadwal?.jenis_jadwal === 'piket'
            || children.some((c) => c.jadwal?.jenis_jadwal === 'piket');
        const hasTugasLuar = Boolean(parent.is_tugas_luar || children.some((c) => c.is_tugas_luar));
        const hasLembur = Boolean(parent.is_lembur || children.some((c) => c.is_lembur));
        const jenisLabel = buildRingkasLabel({ hasKantor, hasMengajar, hasMengawas, hasPiket, hasTugasLuar, hasLembur });

        return (
            <React.Fragment key={key}>
                <tr className={`group transition-colors ${parentTelat ? 'bg-amber-50/80 hover:bg-amber-50' : 'even:bg-surface/20 hover:bg-surface/60'}`}>
                    <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                onClick={() => setExpanded((s) => ({ ...s, [key]: !s[key] }))}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white hover:text-primary"
                                title={isOpen ? 'Tutup rincian' : 'Buka rincian'}
                                aria-label={isOpen ? `Tutup rincian ${nama}` : `Buka rincian ${nama}`}
                                aria-expanded={isOpen}
                            >
                                <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                            </button>
                            <PegawaiAvatar pegawai={parent.pegawai} />
                            <div className="min-w-0">
                                <div className="text-base font-semibold text-text-primary truncate max-w-[220px] 2xl:max-w-[280px]">{nama}</div>
                                <div className="text-[11px] text-text-secondary truncate max-w-[220px] 2xl:max-w-[280px]">
                                    {parent.pegawai?.jabatans?.some(j => j.is_guru) ? 'Guru' : (parent.pegawai?.jabatans?.map(j => j.nama).filter(Boolean).join(', ') || '—')}
                                    {' • '}{parent.unit_sekolah?.nama || '—'}
                                </div>
                                {lokasiLabel(parent.pegawai) && (
                                    <div className="flex items-center gap-1 text-[11px] text-slate-500 max-w-[220px] 2xl:max-w-[280px] truncate">
                                        <MapPin className="h-2.5 w-2.5 shrink-0" />
                                        <span className="truncate">{lokasiLabel(parent.pegawai)}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-sm font-semibold text-primary">{format(parseDate(parent.tanggal), 'd MMM yyyy', { locale: id })}</div>
                        <div className="text-[11px] text-text-secondary">{format(parseDate(parent.tanggal), 'EEEE', { locale: id })}</div>
                    </td>
                    <td className="hidden sm:table-cell px-4 py-4 align-top">
                        <span className="block max-w-[10rem] break-words text-xs font-semibold leading-snug text-text-secondary">
                            {jenisLabel}
                        </span>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                        {parent.jam_masuk ? (
                            <div className="flex flex-col">
                                <span className="font-mono text-base font-semibold text-text-primary">{parent.jam_masuk.substring(0, 8)}</span>
                                {presensiLokasiLabel(parent, 'masuk') ? (
                                    <span className="text-[11px] lowercase text-slate-500" title={parent.foto_masuk && new Date(parent.created_at) < new Date('2026-09-23T12:00:00') ? 'Foto overlay mungkin berbeda (data sebelum 23 Sep)' : undefined}>{presensiLokasiLabel(parent, 'masuk').toLowerCase()}</span>
                                ) : null}
                            </div>
                        ) : <span className="text-sm text-text-secondary">—</span>}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                        {parent.jam_keluar ? (
                            <div className="flex flex-col">
                                <span className="font-mono text-base font-semibold text-text-primary">{parent.jam_keluar.substring(0, 8)}</span>
                                {presensiLokasiLabel(parent, 'keluar') ? (
                                    <span className="text-[11px] lowercase text-slate-500" title={parent.foto_keluar && new Date(parent.created_at) < new Date('2026-09-23T12:00:00') ? 'Foto overlay mungkin berbeda (data sebelum 23 Sep)' : undefined}>{presensiLokasiLabel(parent, 'keluar').toLowerCase()}</span>
                                ) : null}
                            </div>
                        ) : <span className="text-sm text-text-secondary">—</span>}
                    </td>
                    <td className="hidden md:table-cell px-4 py-4 whitespace-nowrap">
                        <div className="flex flex-wrap gap-1.5">
                            {parent.foto_masuk_url
                                ? <a href={parent.foto_masuk_url} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border"><img src={parent.foto_masuk_url} alt="Masuk" className="h-full w-full object-cover" loading="lazy" /></a>
                                : null}
                            {parent.foto_keluar_url
                                ? <a href={parent.foto_keluar_url} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border"><img src={parent.foto_keluar_url} alt="Keluar" className="h-full w-full object-cover" loading="lazy" /></a>
                                : null}
                            {(parent.foto_kegiatan_urls || []).map((u, i) => (
                                <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border hover:ring-2 hover:ring-primary transition-shadow" title={`Bukti kegiatan ${i + 1}`}><img src={u} alt={`Bukti ${i + 1}`} className="h-full w-full object-cover" loading="lazy" /></a>
                            ))}
                        </div>
                    </td>
                    <td className="hidden lg:table-cell px-4 py-4 whitespace-nowrap">
                        {lembur ? (
                            <div>
                                <LemburBadge status={lembur.lembur_status} />
                                <LemburActions p={lembur} auth={auth} />
                            </div>
                        ) : <span className="text-xs text-text-secondary">—</span>}
                    </td>
                    <td className="hidden lg:table-cell px-4 py-4 whitespace-nowrap">
                        {tugasLuar ? (
                            <div>
                                <TugasLuarBadge status={tugasLuar.tugas_luar_status} onClick={() => openTugasLuar(tugasLuar)} />
                                {tugasLuar.tujuan && (
                                    <p className="mt-1 max-w-[160px] whitespace-normal break-words text-[11px] leading-tight text-text-secondary">{tugasLuar.tujuan}</p>
                                )}
                            </div>
                        ) : <span className="text-xs text-text-secondary">—</span>}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                        {parent.is_sintetis ? (
                            <StatusBadge status={parent.status} />
                        ) : auth.permissions?.includes('manage_master_data') ? (
                            <select
                                className={`cursor-pointer rounded-full border px-3 py-1 pr-7 text-[11px] font-bold uppercase shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30 ${STATUS_META[parent.status]?.badge || 'bg-gray-50 text-gray-700 border-gray-200'}`}
                                value={parent.status}
                                onChange={(e) => setConfirmStatus({ id: parent.id, statusLama: parent.status, statusBaru: e.target.value })}
                            >
                                <option value="hadir">Hadir</option>
                                <option value="telat">Telat</option>
                                <option value="sakit">Sakit</option>
                                <option value="izin">Izin</option>
                                <option value="cuti">Cuti</option>
                                <option value="alpa">Alpa</option>
                            </select>
                        ) : (
                            <StatusBadge status={parent.status} />
                        )}
                    </td>
                    {auth.permissions?.includes('manage_master_data') && (
                        <td className="px-4 py-4 whitespace-nowrap text-right">
                            <div className="flex items-center justify-end gap-1.5">
                                {!parent.is_sintetis && (
                                    <button onClick={() => openAudit(parent)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" title="Riwayat perubahan"><History className="h-4 w-4" /></button>
                                )}
                            </div>
                        </td>
                    )}
                </tr>
                {isOpen && <RingkasChildren items={children} groupKey={key} auth={auth} now={now} openReview={openReview} openAudit={openAudit} openTugasLuar={openTugasLuar} setConfirmStatus={setConfirmStatus} pengawasUasHari={pengawasUasHari} />}
            </React.Fragment>
        );
    });
};

const RingkasCards = ({ data, auth, expanded, setExpanded, openTugasLuar, setConfirmStatus }) => {
    const groups = React.useMemo(() => buildGroups(data), [data]);
    const canManage = auth.permissions?.includes('manage_master_data');

    if (groups.length === 0) {
        return (
            <EmptyState
                icon={CalendarDays}
                title="Belum ada data presensi"
                description="Tidak ada data pada periode ini. Ubah periode atau bersihkan filter."
                className="md:hidden"
            />
        );
    }

    return (
        <div className="divide-y divide-border/50 md:hidden">
            {groups.map((group) => {
                const kantorRow = group.find((g) => g.tipe_presensi === 'kantor' && !g.is_lembur && !g.is_tugas_luar);
                const parent = kantorRow || group.find((g) => !g.is_sintetis) || group[0];
                const children = group.filter((g) => g !== parent);
                const key = `${parent.pegawai_id}__${parent.tanggal}`;
                const isOpen = Boolean(expanded[key]);
                const lembur = group.find((g) => g.is_lembur);
                const tugasLuar = group.find((g) => g.is_tugas_luar);
                const nama = parent.pegawai?.nama_lengkap || '-';
                const jabatan = parent.pegawai?.jabatans?.some((j) => j.is_guru)
                    ? 'Guru'
                    : (parent.pegawai?.jabatans?.map((j) => j.nama).filter(Boolean).join(', ') || '—');
                const photos = [
                    parent.foto_masuk_url ? { url: parent.foto_masuk_url, label: 'Foto masuk' } : null,
                    parent.foto_keluar_url ? { url: parent.foto_keluar_url, label: 'Foto keluar' } : null,
                    ...(parent.foto_kegiatan_urls || []).map((u, i) => ({ url: u, label: `Bukti kegiatan ${i + 1}` })),
                ].filter(Boolean);

                return (
                    <article key={key} className={`px-4 py-4 transition-colors ${kantorRow?.status === 'telat' ? 'bg-amber-50/60' : 'even:bg-surface/15'}`}>
                        <div className="flex items-start gap-3">
                            <PegawaiAvatar pegawai={parent.pegawai} sizeClass="h-10 w-10" textClass="text-xs" />
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-base font-semibold text-text-primary">{nama}</p>
                                <p className="truncate text-[11px] text-text-secondary">{jabatan} · {parent.unit_sekolah?.nama || '—'}</p>
                                <p className="text-[11px] text-text-muted">
                                    {format(parseDate(parent.tanggal), 'd MMM yyyy', { locale: id })} · {format(parseDate(parent.tanggal), 'EEEE', { locale: id })}
                                </p>
                            </div>
                            <div className="shrink-0">
                                {parent.is_sintetis ? (
                                    <StatusBadge status={parent.status} />
                                ) : canManage ? (
                                    <select
                                        className={`min-h-11 cursor-pointer rounded-lg border px-2 text-[11px] font-bold uppercase shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30 ${STATUS_META[parent.status]?.badge || 'bg-gray-50 text-gray-700 border-gray-200'}`}
                                        value={parent.status}
                                        aria-label={`Status ${nama}`}
                                        onChange={(e) => setConfirmStatus({ id: parent.id, statusLama: parent.status, statusBaru: e.target.value })}
                                    >
                                        <option value="hadir">Hadir</option>
                                        <option value="telat">Telat</option>
                                        <option value="sakit">Sakit</option>
                                        <option value="izin">Izin</option>
                                        <option value="cuti">Cuti</option>
                                        <option value="alpa">Alpa</option>
                                    </select>
                                ) : (
                                    <StatusBadge status={parent.status} />
                                )}
                            </div>
                        </div>

                        <dl className="mt-2.5 grid grid-cols-2 gap-2">
                            <div className="rounded-xl border border-border/60 bg-surface/80 px-3 py-2.5">
                                <dt className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Masuk</dt>
                                <dd className="font-mono text-base font-semibold text-text-primary">{parent.jam_masuk ? parent.jam_masuk.substring(0, 5) : '—'}</dd>
                                {presensiLokasiLabel(parent, 'masuk') && <dd className="truncate text-[11px] lowercase text-slate-500">{presensiLokasiLabel(parent, 'masuk').toLowerCase()}</dd>}
                            </div>
                            <div className="rounded-xl border border-border/60 bg-surface/80 px-3 py-2.5">
                                <dt className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Keluar</dt>
                                <dd className="font-mono text-base font-semibold text-text-primary">{parent.jam_keluar ? parent.jam_keluar.substring(0, 5) : '—'}</dd>
                                {presensiLokasiLabel(parent, 'keluar') && <dd className="truncate text-[11px] lowercase text-slate-500">{presensiLokasiLabel(parent, 'keluar').toLowerCase()}</dd>}
                            </div>
                        </dl>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {photos.length > 0 ? photos.map((photo) => (
                                <a
                                    key={photo.url}
                                    href={photo.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={photo.label}
                                    className="block h-12 w-12 overflow-hidden rounded-xl border border-border active:opacity-80"
                                >
                                    <img src={photo.url} alt={photo.label} className="h-full w-full object-cover" loading="lazy" />
                                </a>
                            )) : <span className="text-[11px] text-text-muted">Tanpa foto</span>}
                            {lembur && <LemburBadge status={lembur.lembur_status} />}
                            {lembur && <LemburActions p={lembur} auth={auth} />}
                            {tugasLuar && <TugasLuarBadge status={tugasLuar.tugas_luar_status} onClick={() => openTugasLuar(tugasLuar)} />}
                        </div>

                        {children.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setExpanded((state) => ({ ...state, [key]: !state[key] }))}
                                    aria-expanded={isOpen}
                                    className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-white px-3 text-xs font-bold text-primary shadow-sm"
                                >
                                    Rincian {children.length} aktivitas
                                    <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
                                </button>
                                {isOpen && (
                                    <ul className="mt-2 space-y-1.5">
                                        {children.map((c) => (
                                            <li key={c.id} className="rounded-xl border border-border/60 bg-white px-3 py-2.5 shadow-sm">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <p className="truncate text-xs font-bold text-text-primary">
                                                            {c.is_tugas_luar ? 'Penugasan' : (c.jadwal?.mata_pelajaran?.nama || 'Mengajar')}
                                                        </p>
                                                        <p className="truncate text-[11px] text-text-secondary">
                                                            {c.is_tugas_luar ? (c.tujuan || c.keterangan || '—') : (c.jadwal?.kelas_label || '—')}
                                                        </p>
                                                    </div>
                                                    <div className="shrink-0 text-right">
                                                        <p className="font-mono text-[11px] text-text-secondary">
                                                            {c.jam_masuk ? c.jam_masuk.substring(0, 5) : '—'}–{c.jam_keluar ? c.jam_keluar.substring(0, 5) : '—'}
                                                        </p>
                                                        <StatusBadge status={c.status} />
                                                    </div>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </>
                        )}
                    </article>
                );
            })}
        </div>
    );
};

const StatusDistribution = ({ stats }) => {
    const items = [
        { key: 'hadir', label: 'Hadir', val: stats.hadir, color: 'bg-emerald-500' },
        { key: 'telat', label: 'Terlambat', val: stats.telat, color: 'bg-amber-500' },
        { key: 'sakit', label: 'Sakit', val: stats.sakit, color: 'bg-purple-500' },
        { key: 'izin', label: 'Izin', val: stats.izin, color: 'bg-blue-500' },
        { key: 'cuti', label: 'Cuti', val: stats.cuti, color: 'bg-cyan-500' },
        { key: 'alpa', label: 'Alpa', val: stats.alpa, color: 'bg-rose-500' },
    ];
    const total = stats.total || 0;
    const segs = items.filter((x) => x.val > 0);

    return (
        <div className="border-b border-border bg-surface/60 px-4 py-3 sm:px-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
                    <span>Distribusi Status</span>
                    <span className="rounded-full bg-border px-2 py-0.5 text-[11px] font-bold text-text-primary">{total} orang</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {items.map((it) => (
                        <span key={it.key} className="flex items-center gap-1.5 text-[11px] text-text-secondary">
                            <span className={`h-2.5 w-2.5 rounded-full ${it.color}`} />
                            {it.label} <b className="text-text-primary">{it.val}</b>
                        </span>
                    ))}
                </div>
            </div>
            <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-border">
                {segs.length === 0 ? (
                    <div className="h-full w-full bg-border" />
                ) : (
                    segs.map((seg) => (
                        <div
                            key={seg.key}
                            className={seg.color}
                            style={{ width: `${(seg.val / total) * 100}%` }}
                            title={`${seg.label}: ${seg.val}`}
                        />
                    ))
                )}
            </div>
        </div>
    );
};

const parseDate = (s) => {
    const [y, m, d] = String(s).split('-').map(Number);

    return new Date(y, (m || 1) - 1, d || 1);
};

const kerjaDurasi = (masuk, keluar) => {
    if (!masuk || !keluar) return null;
    const toMin = (x) => {
        const p = String(x).split(':');

        return (+p[0]) * 60 + (+p[1] || 0);
    };
    const m = toMin(keluar) - toMin(masuk);

    return m > 0 ? `${Math.floor(m / 60)}j${String(m % 60).padStart(2, '0')}m` : null;
};

const toMinutes = (hms) => {
    if (!hms) return 0;
    const p = String(hms).split(':');

    return (+p[0]) * 60 + (+p[1] || 0);
};

// Indikator status mengajar — konsisten dengan Dashboard mobile:
// "Mengajar" (berlangsung) selama jam mengajar belum habis, "Selesai"
// setelah jam_selesai lewat. Berlaku juga untuk JP auto-cover
// (1-slide-to-cover) yang jam_masuk-nya NULL — status diambil dari
// jadwal, bukan dari jam absen.
// Prop `now` (Date) membuat badge live-update tiap menit via useNowEveryMinute.
const JadwalStatusBadge = ({ p, now }) => {
    if (!p?.jadwal) return null;
    const current = now || new Date();
    const nowMinutes = current.getHours() * 60 + current.getMinutes();
    // Baris sintetis = JP terjadwal yang belum pernah diabsen (mode Ringkas).
    // Tidak pernah "berjalan" atau "selesai" — cukup ditandai terlewat supaya
    // atasan cepat melihat JP yang hilang.
    const sintetis = Boolean(p.is_sintetis);
    // Badge "Mengajar" hanya bermakna untuk record hari ini — record hari
    // sebelumnya/lama selalu sudah selesai, apa pun jam sekarang.
    const todayStr = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
    const isHariIni = String(p.tanggal || '').startsWith(todayStr);
    const sudahLewat = !isHariIni || toMinutes(p.jadwal.jam_selesai) <= nowMinutes;

    if (sintetis) {
        if (!sudahLewat) return null;

        return (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-rose-700">
                Terlewat
            </span>
        );
    }

    if (sudahLewat) {
        return (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Selesai
            </span>
        );
    }

    const aktivitasBerjalan = {
        mengajar: 'Mengajar',
        pengawas_ujian: 'Mengawas',
        piket: 'Piket',
        ekskul: 'Ekskul',
        shift_satpam: 'Shift satpam',
        shift_kebersihan: 'Shift kebersihan',
    }[p.jadwal.jenis_jadwal] || 'Berlangsung';

    return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            {aktivitasBerjalan}
        </span>
    );
};

const fmtDateInput = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Index({ auth, presensis, pegawai, filters = {}, units, stats, is_personal = false, is_pimpinan = false, piket_hari = {}, pengawas_uas_hari = {} }) {
    const isAdmin = auth.permissions?.includes('view_presensi');
    const canManage = isAdmin && !is_personal;
    const [processing, setProcessing] = React.useState(false);
    // Jam "sekarang" yang live — dipakai badge Mengajar/Selesai biar berganti otomatis.
    const now = useNowEveryMinute();

    React.useEffect(() => subscribeRouter({
        start: () => setProcessing(true),
        finish: () => setProcessing(false),
    }), []);

    const [startDate, setStartDate] = React.useState(filters?.start_date || '');
    const [endDate, setEndDate] = React.useState(filters?.end_date || '');
    const [unitId, setUnitId] = React.useState(filters?.unit_id || '');
    const [lemburFilter, setLemburFilter] = React.useState(filters?.lembur_filter || '');
    const [lokasiFilter, setLokasiFilter] = React.useState(filters?.lokasi_filter || '');
    const [suspiciousFilter, setSuspiciousFilter] = React.useState(filters?.suspicious_filter || '');
    const [statusFilter, setStatusFilter] = React.useState(filters?.status_filter || '');
    const [viewScope, setViewScope] = React.useState(filters?.view_scope || '');
    const [jadwalFilter, setJadwalFilter] = React.useState(filters?.jadwal_filter || '');
    const [jenisFilter, setJenisFilter] = React.useState(filters?.jenis_filter || '');
    const [dataViewMode, setDataViewMode] = React.useState(filters?.view_mode || (is_pimpinan ? 'all' : ''));
    const [viewMode, setViewMode] = React.useState('ringkas');
    const [expanded, setExpanded] = React.useState({});
    const [search, setSearch] = React.useState(filters?.search || '');
    const [sortKey, setSortKey] = React.useState('nama');
    const [sortDir, setSortDir] = React.useState('asc');
    // Jumlah per halaman. Di mode ringkas satuannya KELOMPOK pegawai+tanggal.
    const [perPage, setPerPage] = React.useState(Number(filters?.per_page) || 25);

    // Dipakai untuk mengembalikan fokus + viewport ke awal daftar setelah pindah halaman.
    const awalHasilRef = React.useRef(null);
    const periodeRef = React.useRef(null);
    const halamanTerakhirRef = React.useRef(presensis.current_page);

    const [confirmStatus, setConfirmStatus] = React.useState(null);
    const [persentaseBayar, setPersentaseBayar] = React.useState(100);
    const [auditModal, setAuditModal] = React.useState({ show: false, loading: false, data: [], presensi: null });
    const [auditPegawai, setAuditPegawai] = React.useState('');
    const [reviewModal, setReviewModal] = React.useState({ show: false, loading: false, data: null });
    const [tugasLuarModal, setTugasLuarModal] = React.useState({ show: false, loading: false, data: null });
    const [filterSheetOpen, setFilterSheetOpen] = React.useState(false);
    const [openAtPeriode, setOpenAtPeriode] = React.useState(false);
    const filterSheetRef = React.useRef(null);

    const hasFilter = Boolean(search || statusFilter || viewScope || jadwalFilter || jenisFilter || unitId || lemburFilter || lokasiFilter || suspiciousFilter || startDate || endDate);
    const activeFilterCount = [statusFilter, viewScope, unitId, jenisFilter, jadwalFilter, lemburFilter, lokasiFilter, suspiciousFilter].filter(Boolean).length;

    React.useEffect(() => {
        if (!filterSheetOpen) return undefined;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = previous;
        };
    }, [filterSheetOpen]);

    // Buka sheet langsung ke blok Periode (tombol "Rentang…").
    // Gulir kontainer sheet sendiri; scrollIntoView ke halaman memicu
    // pergeseran viewport iOS sehingga sheet tampak hilang.
    React.useEffect(() => {
        if (!filterSheetOpen || !openAtPeriode) return;
        const box = filterSheetRef.current;
        const el = periodeRef.current;
        if (box && el) {
            box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
        }
        setOpenAtPeriode(false);
    }, [filterSheetOpen, openAtPeriode]);

    // Default: Hari Ini jika tidak ada filter tanggal dari URL
    React.useEffect(() => {
        if (!startDate && !endDate) {
            applyPreset('hari');
        }
    }, []);

    // Preset periode yang sedang aktif (cocokkan start/end dgn preset).
    const today = new Date();
    const todayStr = fmtDateInput(today);
    const firstMonthStr = fmtDateInput(new Date(today.getFullYear(), today.getMonth(), 1));
    const last7Str = fmtDateInput(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6));
    const activePreset = startDate && endDate
        ? (startDate === todayStr && endDate === todayStr ? 'hari'
            : startDate === firstMonthStr && endDate === todayStr ? 'bulan'
            : startDate === last7Str && endDate === todayStr ? '7hari'
            : null)
        : null;

    const buildParams = React.useCallback((overrides = {}) => ({
        start_date: startDate,
        end_date: endDate,
        unit_id: unitId,
        lembur_filter: lemburFilter,
        lokasi_filter: lokasiFilter,
        suspicious_filter: suspiciousFilter,
        status_filter: statusFilter,
        view_scope: viewScope || undefined,
        jadwal_filter: jadwalFilter,
        jenis_filter: jenisFilter,
        search,
        view_mode: dataViewMode || undefined,
        display_mode: viewMode || undefined,
        per_page: perPage || undefined,
        sort: sortKey || undefined,
        dir: sortDir || undefined,
        ...overrides,
    }), [startDate, endDate, unitId, lemburFilter, lokasiFilter, suspiciousFilter, statusFilter, viewScope, jadwalFilter, jenisFilter, search, dataViewMode, viewMode, perPage, sortKey, sortDir]);

    const applyFilters = React.useCallback((overrides = {}) => {
        router.get(route('presensi.index'), buildParams(overrides), { preserveState: true, preserveScroll: true });
    }, [buildParams]);

    // Pindah halaman: kembalikan fokus & viewport ke awal daftar hasil supaya
    // pengguna tidak tertinggal di area tombol pagination.
    React.useEffect(() => {
        if (halamanTerakhirRef.current === presensis.current_page) return;
        halamanTerakhirRef.current = presensis.current_page;
        const target = awalHasilRef.current;
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.focus({ preventScroll: true });
    }, [presensis.current_page]);

    // Jumlah KELOMPOK (pegawai+tanggal) pada halaman ini. Di mode ringkas
    // `presensis.total` berisi jumlah kelompok, bukan jumlah baris.
    const jumlahKelompokHalaman = React.useMemo(
        () => new Set((presensis.data || []).map((p) => `${p.pegawai_id}__${p.tanggal}`)).size,
        [presensis.data],
    );

    // Klik kartu statistik → langsung filter ke data tersebut (preserve unit/jenis/date).
    const applyStatFilter = (overrides) => {
        const nextViewScope = overrides.view_scope || '';
        if ('status_filter' in overrides) setStatusFilter(overrides.status_filter);
        if ('jadwal_filter' in overrides) setJadwalFilter(overrides.jadwal_filter);
        setViewScope(nextViewScope);
        if ('lembur_filter' in overrides) setLemburFilter(overrides.lembur_filter);
        if ('lokasi_filter' in overrides) setLokasiFilter(overrides.lokasi_filter);
        if ('suspicious_filter' in overrides) setSuspiciousFilter(overrides.suspicious_filter);
        // Preserve current unit/jenis/search explicitly to avoid stale closure
        applyFilters({ unit_id: unitId, jenis_filter: jenisFilter, search, view_scope: nextViewScope || undefined, ...overrides });
    };

    // Search otomatis dengan debounce
    React.useEffect(() => {
        if (search === (filters?.search || '')) return;
        const timer = setTimeout(() => applyFilters({ search }), 400);

        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    // Reload saat dataViewMode berubah (tab toggle Kepsek)
    React.useEffect(() => {
        if (dataViewMode === (filters?.view_mode || '')) return;
        applyFilters({ view_mode: dataViewMode || undefined });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dataViewMode]);

    React.useEffect(() => {
        if (confirmStatus) setPersentaseBayar(confirmStatus.persentase_bayar_jam ?? 100);
    }, [confirmStatus]);

    const applyPreset = (mode) => {
        const end = new Date();
        const start = new Date(end);
        if (mode === 'bulan') {
            start.setDate(1);
        } else if (mode === '7hari') {
            start.setDate(end.getDate() - 6);
        } else {
            start.setDate(end.getDate());
        }
        const sd = fmtDateInput(start);
        const ed = fmtDateInput(end);
        // Update state supaya input tanggal & header ikut merefleksikan preset.
        setStartDate(sd);
        setEndDate(ed);
        applyFilters({ start_date: sd, end_date: ed });
    };

    const resetFilters = () => {
        setStartDate('');
        setEndDate('');
        setUnitId('');
        setLemburFilter('');
        setLokasiFilter('');
        setSuspiciousFilter('');
        setStatusFilter('');
        setViewScope('');
        setJadwalFilter('');
        setJenisFilter('');
        setSearch('');
        router.get(route('presensi.index'), {}, { preserveState: true });
    };

    const openAudit = (p) => {
        setAuditPegawai(p.pegawai?.nama_lengkap || '');
        setAuditModal({ show: true, loading: true, data: [], presensi: null });
        fetch(route('presensi.audit', p.id))
            .then((r) => r.json())
            .then((res) => setAuditModal({ show: true, loading: false, data: res.audits || [], presensi: res.presensi || null }))
            .catch(() => setAuditModal({ show: true, loading: false, data: [], presensi: null }));
    };

    const openReview = (p) => {
        setReviewModal({ show: true, loading: true, data: null });
        fetch(route('presensi.review', p.id))
            .then((r) => r.json())
            .then((res) => setReviewModal({ show: true, loading: false, data: res.presensi || null }))
            .catch(() => setReviewModal({ show: true, loading: false, data: null }));
    };

    const openTugasLuar = (p) => {
        setTugasLuarModal({ show: true, loading: true, data: null });
        fetch(route('presensi.review', p.id))
            .then((r) => r.json())
            .then((res) => setTugasLuarModal({ show: true, loading: false, data: res.presensi || null }))
            .catch(() => setTugasLuarModal({ show: true, loading: false, data: null }));
    };

    // Download PDF daftar pegawai yang belum presensi (filter aktif: tanggal, unit, jenis, search).
    const [downloadingPdf, setDownloadingPdf] = React.useState(false);
    const downloadBelumPresensiPdf = async () => {
        setDownloadingPdf(true);
        try {
            const params = new URLSearchParams();
            if (startDate) params.append('start_date', startDate);
            if (endDate) params.append('end_date', endDate);
            if (unitId) params.append('unit_id', unitId);
            if (jenisFilter) params.append('jenis_filter', jenisFilter);
            if (search) params.append('search', search);

            const res = await fetch(`${route('presensi.belum-presensi-pdf')}?${params.toString()}`);
            if (!res.ok) {
                let msg = 'PDF gagal dibuat. Coba lagi atau hubungi administrator.';
                try {
                    const body = await res.json();
                    msg = body.message || msg;
                } catch { /* non-JSON */ }
                alert(msg);
                return;
            }
            const blob = await res.blob();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `Daftar_Belum_Presensi_${startDate || 'hari-ini'}.pdf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(a.href);
        } catch {
            alert('Koneksi terputus saat membuat PDF.');
        } finally {
            setDownloadingPdf(false);
        }
    };

    const s = stats || { total: 0, total_pegawai: 0, hadir: 0, telat: 0, sakit: 0, izin: 0, cuti: 0, alpa: 0, belum_presensi: 0, lembur_pending: 0, perlu_review: 0 };

    const adminStatsCards = [
        { key: 'total', label: 'Total Pegawai', value: s.total_pegawai, sub: 'Aktif, termasuk yang tidak wajib presensi', Icon: Users, iconBg: 'bg-primary/10', iconCls: 'text-primary', filter: { status_filter: '', jadwal_filter: '', lembur_filter: '', lokasi_filter: '', suspicious_filter: '', view_scope: 'all' }, active: viewScope === 'all' },
        { key: 'hadir', label: 'Hadir', value: s.hadir, Icon: CheckCircle2, iconBg: 'bg-emerald-100', iconCls: 'text-emerald-600', filter: { status_filter: 'hadir', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'hadir' },
        { key: 'telat', label: 'Terlambat', value: s.telat, Icon: AlarmClock, iconBg: 'bg-amber-100', iconCls: 'text-amber-600', filter: { status_filter: 'telat', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'telat' },
        { key: 'sakit', label: 'Sakit', value: s.sakit, Icon: HeartPulse, iconBg: 'bg-purple-100', iconCls: 'text-purple-600', filter: { status_filter: 'sakit', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'sakit' },
        { key: 'izin', label: 'Izin', value: s.izin, Icon: FileText, iconBg: 'bg-blue-100', iconCls: 'text-blue-600', filter: { status_filter: 'izin', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'izin' },
        { key: 'cuti', label: 'Cuti', value: s.cuti, Icon: CalendarOff, iconBg: 'bg-cyan-100', iconCls: 'text-cyan-600', filter: { status_filter: 'cuti', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'cuti' },
        { key: 'alpa', label: 'Alpa', value: s.alpa, Icon: UserX, iconBg: 'bg-rose-100', iconCls: 'text-rose-600', filter: { status_filter: 'alpa', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'alpa' },
        { key: 'belum_presensi', label: 'Belum Presensi', value: s.belum_presensi, Icon: UserRoundX, iconBg: 'bg-slate-100', iconCls: 'text-slate-600', filter: { status_filter: 'belum_presensi', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'belum_presensi' },
        { key: 'lembur_pending', label: 'Lembur Pending', value: s.lembur_pending, Icon: AlarmClock, iconBg: 'bg-orange-100', iconCls: 'text-orange-600', filter: { status_filter: '', lembur_filter: 'lembur_pending', lokasi_filter: '', suspicious_filter: '' }, active: lemburFilter === 'lembur_pending' },
        { key: 'perlu_review', label: 'Perlu Review', value: s.perlu_review, Icon: ShieldAlert, iconBg: 'bg-rose-100', iconCls: 'text-rose-600', filter: { status_filter: '', lembur_filter: '', lokasi_filter: 'perlu_review', suspicious_filter: '' }, active: lokasiFilter === 'perlu_review' },
    ];

    const personalStatsCards = [
        { key: 'total', label: 'Hari Tercatat', value: s.total, Icon: CalendarDays, iconBg: 'bg-primary/10', iconCls: 'text-primary', filter: { status_filter: '', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: !statusFilter && !lemburFilter && !lokasiFilter && !suspiciousFilter },
        { key: 'hadir', label: 'Hadir', value: s.hadir, Icon: CheckCircle2, iconBg: 'bg-emerald-100', iconCls: 'text-emerald-600', filter: { status_filter: 'hadir', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'hadir' },
        { key: 'telat', label: 'Terlambat', value: s.telat, Icon: AlarmClock, iconBg: 'bg-amber-100', iconCls: 'text-amber-600', filter: { status_filter: 'telat', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'telat' },
        { key: 'sakit', label: 'Sakit', value: s.sakit, Icon: HeartPulse, iconBg: 'bg-purple-100', iconCls: 'text-purple-600', filter: { status_filter: 'sakit', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'sakit' },
        { key: 'izin', label: 'Izin', value: s.izin, Icon: FileText, iconBg: 'bg-blue-100', iconCls: 'text-blue-600', filter: { status_filter: 'izin', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'izin' },
        { key: 'cuti', label: 'Cuti', value: s.cuti, Icon: CalendarOff, iconBg: 'bg-cyan-100', iconCls: 'text-cyan-600', filter: { status_filter: 'cuti', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'cuti' },
        { key: 'alpa', label: 'Alpa', value: s.alpa, Icon: UserX, iconBg: 'bg-rose-100', iconCls: 'text-rose-600', filter: { status_filter: 'alpa', lembur_filter: '', lokasi_filter: '', suspicious_filter: '' }, active: statusFilter === 'alpa' },
    ];

    const adminSummaryCards = adminStatsCards.filter((card) => ['total', 'hadir', 'telat', 'sakit', 'izin', 'alpa', 'belum_presensi'].includes(card.key));
    const statsCards = is_personal ? personalStatsCards : adminSummaryCards;
    const summaryGridClass = is_personal
        ? 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-7'
        : 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-7';
    const attentionCards = [
        { key: 'perlu_review', label: 'Perlu review', value: s.perlu_review, Icon: ShieldAlert, iconBg: 'bg-amber-50 text-amber-600', filter: { status_filter: '', lembur_filter: '', lokasi_filter: 'perlu_review', suspicious_filter: '' }, active: lokasiFilter === 'perlu_review' },
        { key: 'lembur_pending', label: 'Lembur pending', value: s.lembur_pending, Icon: AlarmClock, iconBg: 'bg-sky-50 text-sky-600', filter: { status_filter: '', lembur_filter: 'lembur_pending', lokasi_filter: '', suspicious_filter: '' }, active: lemburFilter === 'lembur_pending' },
    ];
    const personalExportStatus = ['hadir', 'telat', 'sakit', 'izin', 'cuti', 'alpa'].includes(statusFilter) ? statusFilter : undefined;
    const personalExportParams = {
        start_date: startDate || todayStr,
        end_date: endDate || todayStr,
        ...(personalExportStatus ? { status: personalExportStatus } : {}),
    };
    const canExportPersonal = is_personal && statusFilter !== 'belum_presensi';

    const filterSelect = 'h-11 w-full text-sm';

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">{is_personal ? `Riwayat Absensi${pegawai ? `, ${pegawai.nama_lengkap}` : ''}` : 'Kehadiran Harian'}</h2>}
        >
            <Head title="Presensi" />
            <div className="bg-surface min-h-screen">
                <div className="mx-auto w-full max-w-[1600px] space-y-5">
                    {!is_personal && (
                        <div className="space-y-2">
                            <div className="flex flex-wrap items-end justify-between gap-2">
                                <div>
                                    <h2 className="text-base font-semibold text-text-primary">Perlu perhatian</h2>
                                    <p className="mt-0.5 text-[11px] text-text-secondary">Pilih kategori untuk melihat pegawai yang perlu diperiksa.</p>
                                </div>
                                <span className="text-[10px] font-semibold text-text-muted">Filter cepat</span>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                {attentionCards.map((card) => (
                                    <button key={card.key} type="button" onClick={() => applyStatFilter(card.filter)} className="w-full rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" aria-pressed={card.active}>
                                        <Card className={`flex items-center gap-3 p-4 transition-colors hover:border-primary/30 hover:bg-surface/50 ${card.active ? 'border-primary/40 bg-primary-50/40' : ''}`}>
                                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}>
                                                <card.Icon className="h-4 w-4" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-xl font-semibold tabular-nums text-text-primary">{card.value}</span>
                                                <span className="block text-sm font-medium text-text-primary">{card.label}</span>
                                            </span>
                                            <ChevronRight className="h-4 w-4 text-text-muted" />
                                        </Card>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center justify-between">
                        <h2 className="text-base font-semibold text-text-primary">{is_personal ? 'Ringkasan saya' : 'Ringkasan kehadiran'}</h2>
                        <span className="text-xs text-text-secondary">Total = pegawai aktif · status = catatan pada periode</span>
                    </div>
                    <div className={summaryGridClass}>
                        {statsCards.map(({ key, ...card }) => <StatCard key={key || card.label} compact {...card} onClick={() => applyStatFilter(card.filter)} />)}
                    </div>

                    {is_personal && (
                        <div className="page-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <p className="text-sm font-bold text-text-primary">Laporan Saya</p>
                                <p className="mt-0.5 text-xs text-text-secondary">
                                    Rekap dan rincian presensi pribadi untuk periode yang dipilih.
                                </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {canExportPersonal ? (
                                    <>
                                        <a href={route('presensi.laporan-saya.excel', personalExportParams)} className="btn-secondary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm">
                                            <FileDown className="h-4 w-4" /> Excel
                                        </a>
                                        <a href={route('presensi.laporan-saya.pdf', personalExportParams)} className="btn-primary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm">
                                            <FileText className="h-4 w-4" /> PDF
                                        </a>
                                    </>
                                ) : (
                                    <p className="text-xs font-semibold text-text-secondary">Export tidak tersedia untuk filter Belum Presensi.</p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Kepsek view mode toggle */}
                    {is_pimpinan && (
                        <div className="flex gap-1 rounded-lg bg-surface p-1 w-fit">
                            <button
                                onClick={() => setDataViewMode('all')}
                                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${dataViewMode !== 'self' ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
                            >
                                Semua Bawahan
                            </button>
                            <button
                                onClick={() => setDataViewMode('self')}
                                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${dataViewMode === 'self' ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
                            >
                                Presensi Saya
                            </button>
                        </div>
                    )}

                    {/* Baris ringkas mobile: pencarian + tombol filter */}
                    <div className="flex items-center gap-2 md:hidden">
                        {canManage && (
                            <div className="relative flex-1">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                <Input
                                    type="text"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari nama pegawai..."
                                    className="h-11 pl-9 text-sm"
                                    aria-label="Cari nama pegawai"
                                />
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={() => setFilterSheetOpen(true)}
                            className="flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-text-secondary"
                            aria-expanded={filterSheetOpen}
                        >
                            <Filter className="h-4 w-4" />
                            Filter{activeFilterCount > 0 && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-bold text-white">{activeFilterCount}</span>}
                        </button>
                    </div>

                    {filterSheetOpen && typeof document !== 'undefined' && createPortal(
                        <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setFilterSheetOpen(false)} role="presentation" />,
                        document.body,
                    )}

                    {/* Filter bar: sheet di mobile, kartu biasa di desktop */}
                    <div
                        ref={filterSheetRef}
                        className={`card p-5 ${filterSheetOpen ? 'fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-2xl rounded-b-none !border-b-0 pb-[calc(1.25rem+env(safe-area-inset-bottom))]' : 'hidden'} md:static md:block md:max-h-none md:overflow-visible md:rounded-lg md:border-b md:pb-5`}
                    >
                        <div className="sticky top-0 z-10 -mx-5 -mt-5 mb-4 flex items-center justify-between border-b border-border bg-white/95 px-5 py-3 backdrop-blur-sm md:hidden">
                            <p className="text-sm font-bold text-text-primary">Filter presensi</p>
                            <button type="button" onClick={() => setFilterSheetOpen(false)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary" aria-label="Tutup filter">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        {/* Row 1: Search + Quick Filters */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {canManage && (
                                <div className="relative">
                                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                    <Input
                                    type="text"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari nama pegawai..."
                                    className="h-11 pl-9 text-sm"
                                    aria-label="Cari nama pegawai"
                                />
                                </div>
                            )}
                            <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                <span>Status</span>
                                <Select className={filterSelect} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter status">
                                    <option value="">Semua Status</option>
                                    {Object.entries(STATUS_META).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}
                                </Select>
                            </label>
                            {canManage && auth.permissions?.includes('view_all_units') && (
                                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                    <span>Unit</span>
                                    <Select className={filterSelect} value={unitId} onChange={(e) => setUnitId(e.target.value)} aria-label="Filter unit">
                                        <option value="">Semua Unit</option>
                                        {units?.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
                                    </Select>
                                </label>
                            )}
                            {canManage && (
                                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                    <span>Jenis</span>
                                    <Select className={filterSelect} value={jenisFilter} onChange={(e) => setJenisFilter(e.target.value)} aria-label="Filter jenis pegawai">
                                        <option value="">Semua Jenis</option>
                                        <option value="pendidik">Pendidik</option>
                                        <option value="kependidikan">Tenaga Kependidikan</option>
                                    </Select>
                                </label>
                            )}
                            {canManage && (
                                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                    <span>Jadwal</span>
                                    <Select
                                        className={filterSelect}
                                        value={jadwalFilter}
                                        onChange={(e) => {
                                            const value = e.target.value;
                                            setJadwalFilter(value);
                                            if (value === 'sedang_berlangsung') {
                                                setStartDate('');
                                                setEndDate('');
                                            }
                                        }}
                                        aria-label="Filter jadwal"
                                    >
                                        <option value="">Semua Jadwal</option>
                                        <option value="sedang_berlangsung">Sedang berlangsung</option>
                                    </Select>
                                </label>
                            )}
                            {canManage && (
                                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                    <span>Lembur</span>
                                    <Select className={filterSelect} value={lemburFilter} onChange={(e) => setLemburFilter(e.target.value)} aria-label="Filter lembur">
                                        <option value="">Semua Presensi</option>
                                        <option value="lembur_semua">Semua Lembur</option>
                                        <option value="lembur_pending">Lembur Pending</option>
                                        <option value="lembur_disetujui">Lembur Disetujui</option>
                                        <option value="lembur_ditolak">Lembur Ditolak</option>
                                    </Select>
                                </label>
                            )}
                            {canManage && (
                                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                    <span>Lokasi</span>
                                    <Select className={filterSelect} value={lokasiFilter} onChange={(e) => setLokasiFilter(e.target.value)} aria-label="Filter lokasi">
                                        <option value="">Semua Lokasi</option>
                                        <option value="review_semua">Perlu review</option>
                                        <option value="perlu_review">GPS</option>
                                        <option value="pulang_awal">Pulang awal</option>
                                    </Select>
                                </label>
                            )}
                            {canManage && (
                                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
                                    <span>GPS</span>
                                    <Select className={filterSelect} value={suspiciousFilter} onChange={(e) => setSuspiciousFilter(e.target.value)} aria-label="Filter GPS">
                                        <option value="">Semua GPS</option>
                                        <option value="1">Posisi mencurigakan</option>
                                    </Select>
                                </label>
                            )}
                        </div>

                        {/* Row 3: Periode (preset + rentang custom) + Actions */}
                        <div className="mt-4 flex flex-col gap-4 border-t border-border/60 pt-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4" ref={periodeRef}>
                                <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">Periode</span>

                                {/* Preset periode: chip mobile sudah ada di atas baris tabel */}
                                <div className="hidden rounded-xl border border-border bg-surface p-1 md:inline-flex">
                                    {[{ k: 'hari', label: 'Hari Ini' }, { k: '7hari', label: '7 Hari' }, { k: 'bulan', label: 'Bulan Ini' }].map((p) => {
                                        const active = activePreset === p.k;
                                        return (
                                            <button
                                                key={p.k}
                                                type="button"
                                                onClick={() => applyPreset(p.k)}
                                                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                                                    active ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:text-primary'
                                                }`}
                                            >
                                                {p.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Rentang manual */}
                                <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center sm:gap-2">
                                    <label className="flex flex-col gap-1 sm:flex-row sm:items-center">
                                        <span className="text-[11px] font-semibold text-text-muted sm:hidden">Dari</span>
                                        <input type="date" className="input-field h-11 w-full text-xs sm:w-auto" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Tanggal mulai" />
                                    </label>
                                    <span className="hidden text-xs text-text-secondary sm:inline">–</span>
                                    <label className="flex flex-col gap-1 sm:flex-row sm:items-center">
                                        <span className="text-[11px] font-semibold text-text-muted sm:hidden">Sampai</span>
                                        <input type="date" className="input-field h-11 w-full text-xs sm:w-auto" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label="Tanggal selesai" />
                                    </label>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                {canManage && statusFilter === 'belum_presensi' && (
                                    <button
                                        type="button"
                                        onClick={downloadBelumPresensiPdf}
                                        disabled={downloadingPdf}
                                        className="btn-secondary btn-sm flex items-center gap-1.5"
                                        title="Download PDF daftar pegawai yang belum presensi"
                                    >
                                        {downloadingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                                        Download PDF
                                    </button>
                                )}
                                {hasFilter && (
                                    <Button variant="secondary" size="lg" onClick={() => { resetFilters(); setFilterSheetOpen(false); }} className="px-4">
                                        <RotateCcw className="h-3.5 w-3.5" /> Reset
                                    </Button>
                                )}
                                <Button size="lg" onClick={() => { applyFilters(); setFilterSheetOpen(false); }} disabled={processing} className="px-4">
                                    {processing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Filter className="h-3.5 w-3.5" />}
                                    Terapkan
                                </Button>
                            </div>
                        </div>
                    </div>

                    {/* View mode + periode + Penugasan */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
                            {!is_personal && (
                                <div className="inline-flex rounded-xl border border-border p-1">
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('detail')}
                                        className={`min-h-11 rounded-lg px-3.5 text-xs font-bold transition-colors md:min-h-0 md:py-1.5 ${viewMode === 'detail' ? 'bg-primary text-white' : 'text-text-secondary hover:text-primary'}`}
                                    >
                                        Detail
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('ringkas')}
                                        className={`min-h-11 rounded-lg px-3.5 text-xs font-bold transition-colors md:min-h-0 md:py-1.5 ${viewMode === 'ringkas' ? 'bg-primary text-white' : 'text-text-secondary hover:text-primary'}`}
                                    >
                                        Ringkas
                                    </button>
                                </div>
                            )}

                            {/* Desktop: ringkasan periode */}
                            <p className="hidden items-center gap-2 text-xs font-medium text-text-secondary md:flex">
                                <CalendarDays className="h-4 w-4 text-primary" />
                                {jadwalFilter === 'sedang_berlangsung' ? (
                                    <span className="inline-flex items-center gap-1.5 text-amber-700">
                                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                                        Kelas sedang berlangsung (hari ini)
                                    </span>
                                ) : startDate || endDate
                                    ? `${startDate || '…'} s/d ${endDate || '…'}`
                                    : 'Semua periode'}
                            </p>

                            {/* Mobile: chip periode (44 px), menggantikan teks ringkasan */}
                            <div className="flex w-full items-center gap-2 md:hidden" role="group" aria-label="Periode">
                                <div className="no-scrollbar flex flex-1 gap-2 overflow-x-auto">
                                    {[{ k: 'hari', label: 'Hari ini' }, { k: '7hari', label: '7 hari' }, { k: 'bulan', label: 'Bulan ini' }].map((p) => {
                                        const active = activePreset === p.k;

                                        return (
                                            <button
                                                key={p.k}
                                                type="button"
                                                onClick={() => { applyPreset(p.k); setFilterSheetOpen(false); }}
                                                aria-pressed={active}
                                                className={`min-h-11 shrink-0 rounded-full border px-3 text-[11px] font-bold transition-colors ${active ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary'}`}
                                            >
                                                {p.label}
                                            </button>
                                        );
                                    })}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setFilterSheetOpen(true);
                                            setOpenAtPeriode(true);
                                        }}
                                        aria-pressed={Boolean((startDate || endDate) && !activePreset)}
                                        className={`min-h-11 shrink-0 rounded-full border px-3 text-[11px] font-bold transition-colors ${(startDate || endDate) && !activePreset ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary'}`}
                                    >
                                        Rentang…
                                    </button>
                                </div>
                            </div>
                        </div>
                        {canManage && (
                            <Link href={route('tugas-luar.index')} className="btn-secondary flex min-h-11 items-center gap-1.5 md:min-h-0 md:py-1.5 md:text-xs">
                                <CalendarDays className="h-3.5 w-3.5" /> Kelola Penugasan
                            </Link>
                        )}
                    </div>
                    <p className="text-xs font-medium text-text-secondary md:hidden">
                        {jadwalFilter === 'sedang_berlangsung'
                            ? 'Kelas sedang berlangsung (hari ini)'
                            : startDate || endDate ? `${startDate || '…'} s/d ${endDate || '…'}` : 'Semua periode'}
                    </p>

                    {/* Target fokus + scroll saat berpindah halaman */}
                    <div ref={awalHasilRef} tabIndex={-1} className="scroll-mt-24 focus:outline-none" />

                    {/* ─── ADMIN: Table ─── */}
                    {(() => {
                        // Urutan ditentukan SERVER (sort/dir ikut dikirim di buildParams)
                        // supaya konsisten lintas halaman — sortir di klien cuma mengurutkan
                        // halaman yang sedang tampil.
                        const rows = presensis.data;
                        const toggleSort = (key) => {
                            // Mode ringkas selalu urut nama dari server: header tak menyortir.
                            if (viewMode === 'ringkas') return;
                            const nextDir = sortKey === key && sortDir === 'asc' ? 'desc' : 'asc';
                            setSortKey(key);
                            setSortDir(nextDir);
                            applyFilters({ sort: key, dir: nextDir });
                        };
                        const SortIcon = ({ col }) => {
                            if (sortKey !== col) return <span className="ml-1 text-text-muted">↕</span>;
                            return <span className="ml-1 text-primary">{sortDir === 'asc' ? '↑' : '↓'}</span>;
                        };
                    return isAdmin && !is_personal ? (
                        <Card className="overflow-hidden p-0 shadow-sm">
                            <StatusDistribution stats={s} />
                            <div className="hidden items-center justify-between border-b border-border bg-white px-4 py-3.5 md:flex sm:px-6">
                                <div>
                                    <h2 className="text-base font-semibold text-text-primary">Daftar Presensi</h2>
                                    <p className="mt-0.5 text-[11px] text-text-secondary">
                                        {viewScope === 'all'
                                            ? 'Semua pegawai aktif; pegawai tanpa catatan tetap ditampilkan.'
                                            : viewMode === 'ringkas'
                                                ? `${rows.length} kelompok pegawai/tanggal di halaman ini`
                                                : `${rows.length} baris presensi di halaman ini`}
                                    </p>
                                </div>
                                <span className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-bold text-text-secondary">
                                    {viewMode === 'ringkas' ? 'Ringkas' : 'Detail'}
                                </span>
                            </div>
                            {viewMode === 'ringkas' && (
                                <RingkasCards data={rows} auth={auth} expanded={expanded} setExpanded={setExpanded} openTugasLuar={openTugasLuar} setConfirmStatus={setConfirmStatus} />
                            )}
                            <div className={`overflow-x-auto lg:max-h-[72vh] lg:overflow-y-auto ${viewMode === 'ringkas' ? 'hidden md:block' : ''}`}>
                                <table className="min-w-full divide-y divide-border">
                                    <thead className="sticky top-0 z-10 border-b border-border bg-surface">
                                        <tr>
                                            <th scope="col" onClick={() => toggleSort('nama')} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleSort('nama')} className="px-4 py-3.5 text-left text-xs font-medium text-text-secondary cursor-pointer select-none hover:text-primary">Pegawai & Unit <SortIcon col="nama" /></th>
                                            <th scope="col" onClick={() => toggleSort('tanggal')} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleSort('tanggal')} className="px-4 py-3.5 text-left text-xs font-medium text-text-secondary cursor-pointer select-none hover:text-primary">Tanggal <SortIcon col="tanggal" /></th>
                                            <th scope="col" className="hidden sm:table-cell px-4 py-3.5 text-left text-xs font-medium text-text-secondary">Jadwal</th>
                                            <th scope="col" onClick={() => toggleSort('masuk')} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleSort('masuk')} className="px-4 py-3.5 text-left text-xs font-medium text-text-secondary cursor-pointer select-none hover:text-primary">Masuk <SortIcon col="masuk" /></th>
                                            <th scope="col" onClick={() => toggleSort('keluar')} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleSort('keluar')} className="px-4 py-3.5 text-left text-xs font-medium text-text-secondary cursor-pointer select-none hover:text-primary">Keluar <SortIcon col="keluar" /></th>
                                            <th scope="col" className="hidden md:table-cell px-4 py-3.5 text-left text-xs font-medium text-text-secondary">Foto</th>
                                            <th scope="col" className="hidden lg:table-cell px-4 py-3.5 text-left text-xs font-medium text-text-secondary">Lembur</th>
                                            <th scope="col" className="hidden lg:table-cell px-4 py-3.5 text-left text-xs font-medium text-text-secondary">Penugasan</th>
                                            <th scope="col" onClick={() => toggleSort('status')} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleSort('status')} className="px-4 py-3.5 text-left text-xs font-medium text-text-secondary cursor-pointer select-none hover:text-primary">Status <SortIcon col="status" /></th>
                                            {auth.permissions?.includes('manage_master_data') && <th scope="col" className="px-4 py-3.5 text-right text-xs font-medium text-text-secondary">Lokasi</th>}
                                        </tr>
                                    </thead>
                                    <tbody className={`divide-y divide-border/50 ${processing ? 'opacity-60 pointer-events-none transition-opacity' : ''}`}>
                                        {rows.length === 0 ? null : viewMode === 'ringkas' ? (
                                            <RingkasBody data={rows} auth={auth} now={now} expanded={expanded} setExpanded={setExpanded} openReview={openReview} openAudit={openAudit} openTugasLuar={openTugasLuar} setConfirmStatus={setConfirmStatus} piketHari={piket_hari} pengawasUasHari={pengawas_uas_hari} />
                                        ) : rows.map((p) => {
                                            const durasi = kerjaDurasi(p.jam_masuk, p.jam_keluar);
                                            const flagReview = p.lokasi_perlu_review || p.posisi_mencurigakan || p.motion_suspect;
                                            const nama = p.pegawai?.nama_lengkap || '-';

                                            return (
                                                <tr key={p.id} className={`group transition-colors ${p.status === 'telat' && !p.jadwal_id ? 'bg-amber-50/80 hover:bg-amber-50' : 'even:bg-surface/20 hover:bg-surface/60'}`}>
                                                    <td className="px-4 py-4 whitespace-nowrap">
                                                        <div className="flex items-center gap-3">
                                                            <PegawaiAvatar pegawai={p.pegawai} />
                                                            <div className="min-w-0">
                                                                <div className="text-base font-semibold text-text-primary truncate max-w-[220px] 2xl:max-w-[280px]">{nama}</div>
                                                                <div className="text-[11px] text-text-secondary truncate max-w-[220px] 2xl:max-w-[280px]">
                                                                    {p.pegawai?.jabatans?.some(j => j.is_guru) ? 'Guru' : (p.pegawai?.jabatans?.map(j => j.nama).filter(Boolean).join(', ') || '—')}
                                                                    {' • '}{p.unit_sekolah?.nama || '—'}
                                                                </div>
                                                                {lokasiLabel(p.pegawai) && (
                                                                    <div className="flex items-center gap-1 text-[11px] text-slate-500 max-w-[220px] 2xl:max-w-[280px] truncate">
                                                                        <MapPin className="h-2.5 w-2.5 shrink-0" />
                                                                        <span className="truncate">{lokasiLabel(p.pegawai)}</span>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-4 whitespace-nowrap">
                                                        <div className="text-sm font-semibold text-primary">{format(parseDate(p.tanggal), 'd MMM yyyy', { locale: id })}</div>
                                                        <div className="text-[11px] text-text-secondary">{format(parseDate(p.tanggal), 'EEEE', { locale: id })}</div>
                                                    </td>
                                                    <td className="hidden sm:table-cell px-4 py-4 whitespace-nowrap">
                                                        {p.jadwal ? (
                                                            <div className="text-xs leading-tight">
                            <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center justify-end gap-2 border-t border-border/60 bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 md:static md:mx-0 md:mb-0 md:border-0 md:bg-transparent md:px-0 md:pb-0 md:pt-0">

                                                                    <span className="font-semibold text-primary">{p.jadwal.mata_pelajaran?.nama || 'Jadwal'}</span>
                                                                    <JadwalStatusBadge p={p} now={now} />
                                                                </div>
                                                                <div className="text-text-secondary">{p.jadwal.kelas_label || '—'}</div>
                                                                <div className="font-mono text-[11px] text-text-secondary">{p.jadwal.jam_mulai?.substring(0, 5)}–{p.jadwal.jam_selesai?.substring(0, 5)}</div>
                                                            </div>
                                                        ) : p.is_lembur ? (
                                                            <span className="text-xs font-bold uppercase text-orange-600">Lembur</span>
                                                        ) : p.tipe_presensi === 'kantor' ? (
                                                            <span className="text-xs font-semibold text-text-secondary">Kantor</span>
                                                        ) : <span className="text-xs text-text-secondary">—</span>}
                                                    </td>
                                                    <td className="px-4 py-4 whitespace-nowrap">
                                                        {p.jam_masuk ? (
                                                            <div className="flex flex-col">
                                                                <span className="font-mono text-base font-semibold text-text-primary">{p.jam_masuk.substring(0, 8)}</span>
                                                                {presensiLokasiLabel(p, 'masuk') ? (
                                                                    <span className="text-[11px] lowercase text-slate-500" title={p.foto_masuk && new Date(p.created_at) < new Date('2026-09-23T12:00:00') ? 'Foto overlay mungkin berbeda (data sebelum 23 Sep)' : undefined}>{presensiLokasiLabel(p, 'masuk').toLowerCase()}</span>
                                                                ) : p.jarak_masuk_meter != null ? (
                                                                    <span className="text-[11px] text-text-secondary">{p.jarak_masuk_meter}m</span>
                                                                ) : null}
                                                            </div>
                                                        ) : <span className="text-sm text-text-secondary">—</span>}
                                                    </td>
                                                    <td className="px-4 py-4 whitespace-nowrap">
                                                        {p.jam_keluar ? (
                                                            <div className="flex flex-col">
                                                                <span className="font-mono text-base font-semibold text-text-primary">{p.jam_keluar.substring(0, 8)}</span>
                                                                {presensiLokasiLabel(p, 'keluar') ? (
                                                                    <span className="text-[11px] lowercase text-slate-500" title={p.foto_keluar && new Date(p.created_at) < new Date('2026-09-23T12:00:00') ? 'Foto overlay mungkin berbeda (data sebelum 23 Sep)' : undefined}>{presensiLokasiLabel(p, 'keluar').toLowerCase()}</span>
                                                                ) : durasi ? <span className="text-[11px] font-semibold text-emerald-600">{durasi}</span> : null}
                                                            </div>
                                                        ) : <span className="text-sm text-text-secondary">—</span>}
                                                    </td>
                                                    <td className="hidden md:table-cell px-4 py-4 whitespace-nowrap">
                                                        <div className="flex gap-1.5">
                                                            {p.foto_masuk_url ? (
                                                                <a href={p.foto_masuk_url} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border hover:ring-2 hover:ring-primary transition-shadow" title="Foto masuk">
                                                                    <img src={p.foto_masuk_url} alt="Masuk" className="h-full w-full object-cover" loading="lazy" />
                                                                </a>
                                                            ) : p.foto_masuk_status ? (
                                                                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-[8px] font-semibold uppercase text-slate-400">{p.foto_masuk_status}</span>
                                                            ) : null}
                                                            {p.foto_keluar_url ? (
                                                                <a href={p.foto_keluar_url} target="_blank" rel="noopener noreferrer" className="block h-9 w-9 overflow-hidden rounded-lg border border-border hover:ring-2 hover:ring-primary transition-shadow" title="Foto keluar">
                                                                    <img src={p.foto_keluar_url} alt="Keluar" className="h-full w-full object-cover" loading="lazy" />
                                                                </a>
                                                            ) : p.foto_keluar_status ? (
                                                                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-[8px] font-semibold uppercase text-slate-400">{p.foto_keluar_status}</span>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-4 whitespace-nowrap">
                                                        {p.is_lembur ? (
                                                            <div>
                                                                <LemburBadge status={p.lembur_status} />
                                                                <LemburActions p={p} auth={auth} />
                                                            </div>
                                                        ) : <span className="text-xs text-text-secondary">—</span>}
                                                    </td>
                                                    <TugasLuarCell p={p} openTugasLuar={openTugasLuar} />
                                                    <td className="px-4 py-4 whitespace-nowrap">
                                                        {p.is_sintetis ? (
                                                            <StatusBadge status={p.status} />
                                                        ) : auth.permissions?.includes('manage_master_data') ? (
                                                            <select
                                                                className={`cursor-pointer rounded-full border px-3 py-1 pr-7 text-[11px] font-bold uppercase shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30 ${STATUS_META[p.status]?.badge || 'bg-gray-50 text-gray-700 border-gray-200'}`}
                                                                value={p.status}
                                                                onChange={(e) => setConfirmStatus({ id: p.id, statusLama: p.status, statusBaru: e.target.value })}
                                                            >
                                                                <option value="hadir">Hadir</option>
                                                                <option value="telat">Telat</option>
                                                                <option value="sakit">Sakit</option>
                                                                <option value="izin">Izin</option>
                                                                <option value="cuti">Cuti</option>
                                                                <option value="alpa">Alpa</option>
                                                            </select>
                                                        ) : (
                                                            <StatusBadge status={p.status} />
                                                        )}
                                                    </td>
                                                    {auth.permissions?.includes('manage_master_data') && (
                                                    <td className="px-4 py-4 whitespace-nowrap text-right">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            {flagReview && (
                                                                <button onClick={() => openReview(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-amber-600 transition-colors hover:bg-amber-50 md:min-h-0 md:min-w-0 md:p-1.5" title="Detail review anti-spoof">
                                                                    <ShieldAlert className="h-4 w-4" />
                                                                </button>
                                                            )}
                                                            <button onClick={() => openAudit(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" title="Riwayat perubahan">
                                                                <History className="h-4 w-4" />
                                                            </button>
                                                            {p.jarak_masuk_meter != null && (
                                                                <span className="ml-1 font-mono text-xs font-medium text-text-secondary">{p.jarak_masuk_meter}m</span>
                                                            )}
                                                        </div>
                                                        {(p.lokasi_perlu_review || p.posisi_mencurigakan || p.is_pulang_awal) && (
                                                            <div className="mt-1 flex flex-wrap justify-end gap-1">
                                                                {p.lokasi_perlu_review && <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-bold uppercase text-rose-600"><AlertTriangle className="h-2.5 w-2.5" /> Review</span>}
                                                                {p.posisi_mencurigakan && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold uppercase text-amber-600">Suspek</span>}
                                                                {p.is_pulang_awal && (
                                                                    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase ${p.pulang_awal_diizinkan ? 'bg-emerald-50 text-emerald-600' : 'bg-orange-50 text-orange-600'}`}>
                                                                        <AlarmClock className="h-2.5 w-2.5" /> Pulang Awal {p.menit_pulang_awal}m{p.pulang_awal_diizinkan ? ' · Disetujui' : ''}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                    )}
                                                </tr>
                                            );
                                        })}
                                        {rows.length === 0 && (
                                            <tr>
                                                <td colSpan="10" className="px-6 py-16">
                                                    <EmptyState
                                                        icon={CalendarDays}
                                                        title="Belum ada data presensi"
                                                        description={hasFilter ? 'Tidak ada data yang cocok dengan filter aktif.' : 'Tidak ada data pada periode ini. Coba ubah periode.'}
                                                        action={hasFilter ? (
                                                            <Button variant="secondary" size="sm" onClick={resetFilters}>
                                                                <RotateCcw className="h-3.5 w-3.5" /> Reset Filter
                                                            </Button>
                                                        ) : null}
                                                    />
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </Card>
                    ) : (
                        <div className="space-y-3">
                            {presensis.data.map((p) => (
                                <div key={p.id} className="card p-5 transition-shadow hover:shadow-card-hover">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/5 text-primary">
                                                    <CalendarDays className="h-5 w-5" />
                                                </div>
                                                <div>
                                                    <div className="text-base font-semibold text-text-primary">{format(parseDate(p.tanggal), 'EEEE, d MMMM yyyy', { locale: id })}</div>
                                                    <div className="mt-0.5 flex items-center gap-3 text-xs text-text-secondary">
                                                        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Masuk <b className="font-mono text-primary">{p.jam_masuk?.substring(0, 8) || '—'}</b></span>
                                                        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> Keluar <b className="font-mono text-primary">{p.jam_keluar?.substring(0, 8) || '—'}</b></span>
                                                        {p.tipe_presensi === 'mengajar' && (
                                                            <span className="flex items-center gap-2 text-[11px] text-text-muted">
                                                                {p.jadwal?.mata_pelajaran?.nama || ''}
                                                                <JadwalStatusBadge p={p} now={now} />
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <StatusBadge status={p.status} />
                                            {p.is_lembur && <LemburBadge status={p.lembur_status} />}
                                            {p.is_lembur && <LemburActions p={p} auth={auth} />}
                                        </div>
                                    </div>
                                    {(p.foto_masuk_url || p.foto_keluar_url) && (
                                        <div className="mt-3 flex items-center gap-4 border-t border-border pt-3">
                                            {p.foto_masuk_url && (
                                                <a href={p.foto_masuk_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-xs text-text-secondary transition-colors hover:text-primary">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Foto Masuk
                                                </a>
                                            )}
                                            {p.foto_keluar_url && (
                                                <a href={p.foto_keluar_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-xs text-text-secondary transition-colors hover:text-primary">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> Foto Keluar
                                                </a>
                                            )}
                                        </div>
                                    )}

                                    {(p.foto_kegiatan_urls || []).length > 0 && (
                                        <div className="mt-3 border-t border-border pt-3">
                                            <p className="mb-2 text-xs font-semibold text-text-secondary">Foto Kegiatan ({p.foto_kegiatan_urls.length})</p>
                                            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                                                {p.foto_kegiatan_urls.map((u, i) => (
                                                    <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="block h-16 w-full overflow-hidden rounded-lg border border-border">
                                                        <img src={u} alt={`Bukti ${i + 1}`} className="h-full w-full object-cover" loading="lazy" />
                                                    </a>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                            {presensis.data.length === 0 && (
                                <Card>
                                    <EmptyState
                                        icon={CalendarDays}
                                        title="Belum ada riwayat presensi"
                                        description="Data akan muncul setelah Anda melakukan absen pertama."
                                    />
                                </Card>
                            )}
                        </div>
                    );
                    })()}

                    {/* Pagination */}
                    {presensis.total > 0 && (
                        <div className="flex flex-col gap-3 rounded-xl border border-border bg-white px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
                            <p className="text-xs text-text-secondary" aria-live="polite">
                                {viewMode === 'ringkas' ? (
                                    <>
                                        Menampilkan <b className="text-primary">{jumlahKelompokHalaman}</b> dari <b className="text-primary">{presensis.total}</b> kelompok pegawai/tanggal — halaman <b className="text-primary">{presensis.current_page}</b> dari <b className="text-primary">{presensis.last_page}</b>
                                    </>
                                ) : (
                                    <>
                                        Menampilkan <b className="text-primary">{presensis.from || 0}</b>–<b className="text-primary">{presensis.to || 0}</b> dari <b className="text-primary">{presensis.total}</b> data
                                    </>
                                )}
                                {processing && <span className="ml-2 font-semibold text-primary">Memuat…</span>}
                            </p>
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex items-center gap-2 text-xs text-text-secondary">
                                    <span className="whitespace-nowrap">Per halaman</span>
                                    <div className="w-20 shrink-0">
                                        <Select
                                            value={perPage}
                                            onChange={(e) => {
                                                const nilai = Number(e.target.value);
                                                setPerPage(nilai);
                                                applyFilters({ per_page: nilai });
                                            }}
                                            disabled={processing}
                                            className="h-11 w-full pl-3 pr-8 text-xs font-bold"
                                            aria-label="Jumlah per halaman"
                                        >
                                            <option value={25}>25</option>
                                            <option value={50}>50</option>
                                            <option value={100}>100</option>
                                        </Select>
                                    </div>
                                </div>
                                <div className="min-w-0 sm:flex-1">
                                    <Pagination
                                        links={presensis.links}
                                        pagination={{ current_page: presensis.current_page, last_page: presensis.last_page }}
                                        data={buildParams()}
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ─── MODAL: Riwayat Perubahan ─── */}
                    <Modal show={auditModal.show} onClose={() => setAuditModal({ show: false, loading: false, data: [], presensi: null })} maxWidth="3xl">
                        <div className="p-5 sm:p-6">
                            <div className="mb-5 flex items-center justify-between border-b border-border pb-4">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/5 text-primary ring-1 ring-primary/10">
                                        <History className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <h3 className="text-lg font-bold text-primary">Riwayat Perubahan</h3>
                                        {auditPegawai && <p className="mt-0.5 text-sm text-text-secondary">{auditPegawai}</p>}
                                    </div>
                                </div>
                                <button onClick={() => setAuditModal({ show: false, loading: false, data: [], presensi: null })} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" aria-label="Tutup riwayat perubahan">
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                            {auditModal.presensi && (auditModal.presensi.foto_masuk_url || auditModal.presensi.foto_keluar_url) && (
                                <div className="mb-5 rounded-lg bg-surface p-4">
                                    <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Bukti Foto</p>
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                        {[{ label: 'Foto Masuk', url: auditModal.presensi.foto_masuk_url, status: auditModal.presensi.foto_masuk_status, error: auditModal.presensi.foto_masuk_error, tone: 'bg-emerald-100 text-emerald-700' }, { label: 'Foto Keluar', url: auditModal.presensi.foto_keluar_url, status: auditModal.presensi.foto_keluar_status, error: auditModal.presensi.foto_keluar_error, tone: 'bg-rose-100 text-rose-700' }].map((f, i) => (
                                            f.url && (
                                                <div key={i}>
                                                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-border transition-shadow hover:ring-2 hover:ring-primary" title={`${f.label} — buka di tab baru`}>
                                                        <img src={f.url} alt={f.label} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                                                    </a>
                                                    <div className="mt-1.5 flex items-center justify-between px-0.5">
                                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${f.tone}`}>{f.label}</span>
                                                        {f.status && f.status !== 'success' && <span className="text-[11px] font-semibold text-warning">{f.status}{f.error ? ` — ${f.error}` : ''}</span>}
                                                    </div>
                                                </div>
                                            )
                                        ))}
                                    </div>
                                </div>
                            )}

                            {auditModal.presensi && (auditModal.presensi.foto_kegiatan_urls || []).length > 0 && (
                                <div className="mb-5 rounded-lg bg-surface p-4">
                                    <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Foto Kegiatan ({auditModal.presensi.foto_kegiatan_urls.length})</p>
                                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                        {auditModal.presensi.foto_kegiatan_urls.map((u, i) => (
                                            <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-border transition-shadow hover:ring-2 hover:ring-primary" title="Buka di tab baru">
                                                <img src={u} alt={`Bukti ${i + 1}`} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                                            </a>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {auditModal.loading ? (
                                <div className="space-y-4 py-4">
                                    {[1, 2, 3].map((i) => (
                                        <div key={i} className="flex animate-pulse gap-4">
                                            <div className="mt-2 h-2 w-2 flex-shrink-0 rounded-full bg-border" />
                                            <div className="flex-1 space-y-2">
                                                <div className="h-3 w-24 rounded bg-surface" />
                                                <div className="h-4 w-40 rounded bg-surface" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : auditModal.data.length === 0 ? (
                                <div className="py-12 text-center">
                                    <History className="mx-auto mb-3 h-12 w-12 text-border" />
                                    <p className="text-sm text-text-secondary">Belum ada perubahan.</p>
                                </div>
                            ) : (
                                <div className="relative">
                                    <div className="absolute bottom-2 left-[7px] top-2 w-0.5 bg-border/60" />
                                    <div className="space-y-5">
                                        {auditModal.data.map((a, i) => {
                                            const isStatus = a.field === 'status';
                                            const aksiLabel = a.aksi === 'approve_lembur' ? 'Setujui Lembur'
                                                : a.aksi === 'reject_lembur' ? 'Tolak Lembur'
                                                : a.aksi === 'ubah_status' ? 'Ubah Status'
                                                : a.aksi;
                                            const tone = a.aksi === 'approve_lembur' ? 'bg-emerald-50 text-emerald-700'
                                                : a.aksi === 'reject_lembur' ? 'bg-rose-50 text-rose-700'
                                                : 'bg-amber-50 text-amber-700';
                                            const dotTone = a.aksi === 'approve_lembur' ? 'bg-emerald-400'
                                                : a.aksi === 'reject_lembur' ? 'bg-rose-400'
                                                : 'bg-amber-300';
                                            const badgeOf = (val) => STATUS_META[val]?.badge || 'bg-gray-50 text-gray-700 border-gray-200';

                                            return (
                                                <div key={a.id} className="flex gap-4">
                                                    <div className={`z-10 mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2 ${tone} border-current`}>
                                                        <div className={`h-1.5 w-1.5 rounded-full ${dotTone}`} />
                                                    </div>
                                                    <div className="min-w-0 flex-1 pb-1">
                                                        <div className="mb-1 flex items-center gap-2">
                                                            <span className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-bold uppercase ${tone}`}>{aksiLabel}</span>
                                                            <span className="text-[11px] text-text-secondary">{format(new Date(a.created_at), 'd MMM HH:mm', { locale: id })}</span>
                                                        </div>
                                                        {isStatus && (
                                                            <div className="mt-1.5 flex items-center gap-2">
                                                                <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold ${badgeOf(a.nilai_lama)}`}>{a.nilai_lama?.toUpperCase() || '—'}</span>
                                                                <span className="text-text-secondary">→</span>
                                                                <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold ${badgeOf(a.nilai_baru)}`}>{a.nilai_baru?.toUpperCase() || '—'}</span>
                                                            </div>
                                                        )}
                                                        <div className="mt-1 flex items-center gap-1.5">
                                                            <span className="text-[11px] text-text-secondary">{a.user?.name || '-'}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    </Modal>

                    {/* ─── MODAL: Review Anti-Spoof ─── */}
                    <Modal show={reviewModal.show} onClose={() => setReviewModal({ show: false, loading: false, data: null })} maxWidth="3xl">
                        <div className="p-5 sm:p-6">
                            <div className="mb-5 flex items-center justify-between border-b border-border pb-4">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 ring-1 ring-amber-200">
                                        <ShieldAlert className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <h3 className="text-lg font-bold text-primary">Detail Review Anti-Spoof</h3>
                                        {reviewModal.data && <p className="mt-0.5 text-sm text-text-secondary">{reviewModal.data.pegawai_nama} • {reviewModal.data.tanggal}</p>}
                                    </div>
                                </div>
                                <button onClick={() => setReviewModal({ show: false, loading: false, data: null })} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" aria-label="Tutup detail review">
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                            {reviewModal.loading ? (
                                <div className="space-y-4 py-4">
                                    {[1, 2, 3].map((i) => (
                                        <div key={i} className="flex animate-pulse gap-4">
                                            <div className="flex-1 space-y-2">
                                                <div className="h-3 w-24 rounded bg-surface" />
                                                <div className="h-4 w-40 rounded bg-surface" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : !reviewModal.data ? (
                                <div className="py-12 text-center">
                                    <p className="text-sm text-text-secondary">Data detail tidak tersedia.</p>
                                </div>
                            ) : (() => {
                                const d = reviewModal.data;
                                const flags = [
                                    d.lokasi_perlu_review && { label: 'Lokasi Perlu Review', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
                                    d.posisi_mencurigakan && { label: 'Posisi Mencurigakan', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
                                    d.motion_suspect && { label: 'Motion Suspect (emulator)', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
                                ].filter(Boolean);

                                return (
                                    <div className="space-y-5">
                                        <div className="flex flex-wrap gap-2">
                                            {flags.length ? flags.map((f, i) => (
                                                <span key={i} className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${f.cls}`}>{f.label}</span>
                                            )) : <span className="text-xs text-text-secondary">Tidak ada flag aktif.</span>}
                                        </div>

                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Bukti Foto (overlay nama • waktu • lokasi)</p>
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                {[{ label: 'Foto Masuk', url: d.foto_masuk_url, status: d.foto_masuk_status, error: d.foto_masuk_error, tone: 'bg-emerald-100 text-emerald-700' }, { label: 'Foto Keluar', url: d.foto_keluar_url, status: d.foto_keluar_status, error: d.foto_keluar_error, tone: 'bg-rose-100 text-rose-700' }].map((f, i) => (
                                                    <div key={i}>
                                                        {f.url ? (
                                                            <a href={f.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-border transition-shadow hover:ring-2 hover:ring-primary" title={`${f.label} — buka di tab baru`}>
                                                                <img src={f.url} alt={f.label} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                                                            </a>
                                                        ) : (
                                                            <div className="flex aspect-[3/4] w-full items-center justify-center rounded-lg border border-dashed border-border bg-white">
                                                                <span className="text-xs text-text-secondary">{f.label} tidak tersedia</span>
                                                            </div>
                                                        )}
                                                        <div className="mt-1.5 flex items-center justify-between px-0.5">
                                                            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${f.tone}`}>{f.label}</span>
                                                            {f.status && f.status !== 'success' && <span className="text-[11px] font-semibold text-warning">{f.status}{f.error ? ` — ${f.error}` : ''}</span>}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                            <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">Foto di-burn-in nama, unit, waktu (HH:mm:ss) dan koordinat saat pengambilan. EXIF GPS (jika tersedia) juga dibandingkan di bawah.</p>
                                        </div>

                                        {(d.foto_kegiatan_urls || []).length > 0 && (
                                            <div className="rounded-lg bg-surface p-4">
                                                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Foto Kegiatan ({d.foto_kegiatan_urls.length})</p>
                                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                                    {d.foto_kegiatan_urls.map((u, i) => (
                                                        <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-border transition-shadow hover:ring-2 hover:ring-primary" title="Buka di tab baru">
                                                            <img src={u} alt={`Bukti ${i + 1}`} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                                                        </a>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-text-secondary">Data GPS</p>
                                            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-text-secondary">Akurasi</span>
                                                    <b className="text-primary">{d.akurasi_masuk ?? '-'} m</b>
                                                </div>
                                                <div className="flex items-center justify-between">
                                                    <span className="text-text-secondary">Kecepatan</span>
                                                    <b className="text-primary">{d.kecepatan_masuk ?? '-'} m/s</b>
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between gap-2">
                                                    <span className="text-text-secondary">Koordinat</span>
                                                    {d.latitude_masuk != null && d.longitude_masuk != null ? (
                                                        <a
                                                            href={`https://www.google.com/maps?q=${d.latitude_masuk},${d.longitude_masuk}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title="Buka di Google Maps"
                                                            className="inline-flex items-center gap-1 font-mono text-primary underline decoration-dotted underline-offset-2 transition-colors hover:text-primary/80"
                                                        >
                                                            <MapPin className="h-3.5 w-3.5" />
                                                            {d.latitude_masuk}, {d.longitude_masuk}
                                                        </a>
                                                    ) : (
                                                        <b className="font-mono text-primary">-</b>
                                                    )}
                                                </div>
                                                {d.captured_at && (
                                                    <div className="col-span-2 flex items-center justify-between">
                                                        <span className="text-text-secondary">Waktu Capture</span>
                                                        <b className="text-primary">{format(new Date(d.captured_at), 'dd/MM/yyyy, HH.mm.ss', { locale: id })}</b>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Trajectory (Awal → A → B)</p>
                                            {d.trajectory?.length ? (
                                                <div className="space-y-2">
                                                    {d.trajectory.map((t, i) => (
                                                        <div key={i} className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                                                            <span className="font-bold uppercase text-primary">{t.label || '?'}</span>
                                                            <span className="font-mono text-text-secondary">{t.lat}, {t.lng}</span>
                                                            <span className="text-text-secondary">akurasi {t.accuracy ?? '-'}m</span>
                                                            <span className="text-text-secondary">{t.captured_at ? new Date(t.captured_at).toLocaleTimeString('id-ID') : '-'}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : <p className="text-xs text-text-secondary">Tidak ada data trajectory (client lama / tidak didukung).</p>}
                                        </div>

                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Motion (Accelerometer)</p>
                                            <div className="grid grid-cols-2 gap-3 text-sm">
                                                <div><span className="text-text-secondary">Sample count:</span> <b className="text-primary">{d.motion_sample_count}</b></div>
                                                <div><span className="text-text-secondary">Varians:</span> <b className="text-primary">{d.motion_variance ?? '-'}</b></div>
                                            </div>
                                            {d.motion_suspect && <p className="mt-2 rounded-lg bg-purple-50 px-3 py-2 text-xs text-purple-600">Varians sangat rendah / nol — indikasi emulator atau device virtual.</p>}
                                        </div>

                                        {d.ip_geo && (
                                            <div className="rounded-lg bg-surface p-4">
                                                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">IP Geolocation</p>
                                                <div className="grid grid-cols-2 gap-3 text-sm">
                                                    <div><span className="text-text-secondary">IP:</span> <b className="font-mono text-primary">{d.ip_geo.ip}</b></div>
                                                    <div><span className="text-text-secondary">Lokasi IP:</span> <b className="text-primary">{d.ip_geo.city ? `${d.ip_geo.city}, ${d.ip_geo.country}` : '-'}</b></div>
                                                    <div className="col-span-2"><span className="text-text-secondary">Jarak GPS vs IP:</span> <b className={d.ip_geo.distance_km > 500 ? 'text-danger' : 'text-primary'}>{d.ip_geo.distance_km ?? '-'} km</b></div>
                                                </div>
                                            </div>
                                        )}

                                        {d.exif_meta && (
                                            <div className="rounded-lg bg-surface p-4">
                                                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">EXIF Foto</p>
                                                <div className="grid grid-cols-2 gap-3 text-sm">
                                                    <div><span className="text-text-secondary">EXIF GPS:</span> <b className="font-mono text-primary">{d.exif_meta.gps_lat ? `${d.exif_meta.gps_lat.toFixed(5)}, ${d.exif_meta.gps_lng?.toFixed(5)}` : '-'}</b></div>
                                                    <div><span className="text-text-secondary">DateTimeOriginal:</span> <b className="text-primary">{d.exif_meta.datetime_original || '-'}</b></div>
                                                    {d.exif_meta.mismatch && <div className="col-span-2"><span className="inline-flex items-center gap-1 font-bold text-danger"><AlertTriangle className="h-3 w-3 shrink-0" /> Mismatch {d.exif_meta.mismatch_distance_m}m dengan koordinat reported</span></div>}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </Modal>

                    {/* Modal detail penugasan */}
                    <Modal show={tugasLuarModal.show} onClose={() => setTugasLuarModal({ show: false, loading: false, data: null })} maxWidth="3xl">
                        <div className="p-5 sm:p-6">
                            <div className="mb-5 flex items-center justify-between border-b border-border pb-4">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 text-sky-600 ring-1 ring-sky-200">
                                        <MapPin className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <h3 className="text-lg font-bold text-primary">Detail Penugasan</h3>
                                        {tugasLuarModal.data && <p className="mt-0.5 text-sm text-text-secondary">{tugasLuarModal.data.pegawai_nama} · {tugasLuarModal.data.tanggal}</p>}
                                    </div>
                                </div>
                                <button onClick={() => setTugasLuarModal({ show: false, loading: false, data: null })} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary md:min-h-0 md:min-w-0 md:p-1.5" aria-label="Tutup detail penugasan">
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                            {tugasLuarModal.loading ? (
                                <div className="space-y-4 py-4">
                                    {[1, 2, 3].map((i) => (
                                        <div key={i} className="flex animate-pulse gap-4">
                                            <div className="flex-1 space-y-2">
                                                <div className="h-3 w-24 rounded bg-surface" />
                                                <div className="h-4 w-40 rounded bg-surface" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : !tugasLuarModal.data ? (
                                <div className="py-12 text-center">
                                    <p className="text-sm text-text-secondary">Data detail tidak tersedia.</p>
                                </div>
                            ) : (() => {
                                const d = tugasLuarModal.data;
                                return (
                                    <div className="space-y-5">
                                        {/* Status badge */}
                                        <div className="flex flex-wrap gap-2">
                                            <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${
                                                d.tugas_luar_status === 'disetujui' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : d.tugas_luar_status === 'ditolak' ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                : 'bg-sky-50 text-sky-700 border-sky-200'
                                            }`}>
                                                {d.tugas_luar_status === 'disetujui' ? 'Disetujui' : d.tugas_luar_status === 'ditolak' ? 'Ditolak' : 'Pending'}
                                            </span>
                                        </div>

                                        {/* Tujuan */}
                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Tujuan</p>
                                            <p className="text-sm font-semibold text-primary">{d.tujuan || '-'}</p>
                                        </div>

                                        {/* Keterangan */}
                                        {d.keterangan && (
                                            <div className="rounded-lg bg-surface p-4">
                                                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Keterangan</p>
                                                <p className="text-sm text-primary leading-relaxed">{d.keterangan}</p>
                                            </div>
                                        )}

                                        {/* Foto masuk */}
                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Foto Masuk (Overlay)</p>
                                            {d.foto_masuk_url ? (
                                                <a href={d.foto_masuk_url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-border transition-shadow hover:ring-2 hover:ring-primary">
                                                    <img src={d.foto_masuk_url} alt="Foto masuk" className="aspect-[3/4] w-full max-w-[240px] object-cover" loading="lazy" />
                                                </a>
                                            ) : (
                                                <div className="flex aspect-[3/4] w-full max-w-[240px] items-center justify-center rounded-lg border border-dashed border-border bg-white">
                                                    <span className="text-xs text-text-secondary">Tidak tersedia</span>
                                                </div>
                                            )}
                                        </div>

                                        {/* Foto kegiatan */}
                                        {(d.foto_kegiatan || []).length > 0 && (
                                            <div className="rounded-lg bg-surface p-4">
                                                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-secondary">Foto Kegiatan ({d.foto_kegiatan.length})</p>
                                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                                    {d.foto_kegiatan.map((item, i) => {
                                                        const url = d.foto_kegiatan_urls?.[i];
                                                        return url ? (
                                                            <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-border transition-shadow hover:ring-2 hover:ring-primary" title={item.keterangan || 'Bukti kegiatan'}>
                                                                <img src={url} alt={`Kegiatan ${i + 1}`} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                                                                {item.keterangan && <p className="px-1.5 py-1 text-[11px] leading-tight text-text-secondary">{item.keterangan}</p>}
                                                            </a>
                                                        ) : null;
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {/* GPS */}
                                        <div className="rounded-lg bg-surface p-4">
                                            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-text-secondary">Lokasi</p>
                                            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-text-secondary">Akurasi</span>
                                                    <b className="text-primary">{d.akurasi_masuk ?? '-'} m</b>
                                                </div>
                                                <div className="flex items-center justify-between">
                                                    <span className="text-text-secondary">Kecepatan</span>
                                                    <b className="text-primary">{d.kecepatan_masuk ?? '-'} m/s</b>
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between gap-2">
                                                    <span className="text-text-secondary">Koordinat</span>
                                                    {d.latitude_masuk != null && d.longitude_masuk != null ? (
                                                        <a
                                                            href={`https://www.google.com/maps?q=${d.latitude_masuk},${d.longitude_masuk}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title="Buka di Google Maps"
                                                            className="inline-flex items-center gap-1 font-mono text-primary underline decoration-dotted underline-offset-2 transition-colors hover:text-primary/80"
                                                        >
                                                            <MapPin className="h-3.5 w-3.5" />
                                                            {d.latitude_masuk}, {d.longitude_masuk}
                                                        </a>
                                                    ) : (
                                                        <b className="font-mono text-primary">-</b>
                                                    )}
                                                </div>
                                                {d.captured_at && (
                                                    <div className="col-span-2 flex items-center justify-between">
                                                        <span className="text-text-secondary">Waktu Capture</span>
                                                        <b className="text-primary">{format(new Date(d.captured_at), 'dd/MM/yyyy, HH.mm.ss', { locale: id })}</b>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Tombol approve/reject (jika pending) */}
                                        {d.tugas_luar_status === 'pending' && (
                                            <div className="flex justify-end gap-3 border-t border-border pt-4">
                                                <Button
                                                    variant="secondary"
                                                    onClick={() => {
                                                        router.post(route('presensi.rejectTugasLuar', d.id), {}, { preserveState: true });
                                                        setTugasLuarModal({ show: false, loading: false, data: null });
                                                    }}
                                                    className="border-rose-300 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                                                >
                                                    Tolak
                                                </Button>
                                                <Button
                                                    variant="success"
                                                    onClick={() => {
                                                        router.post(route('presensi.approveTugasLuar', d.id), {}, { preserveState: true });
                                                        setTugasLuarModal({ show: false, loading: false, data: null });
                                                    }}
                                                >
                                                    Setujui
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </Modal>

                    {/* ─── MODAL: Konfirmasi Ubah Status ─── */}
                    <Modal show={confirmStatus !== null} onClose={() => setConfirmStatus(null)} maxWidth="sm">
                        <div className="p-6">
                            <div className="mb-5 flex items-center gap-3">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 ring-1 ring-amber-200">
                                    <AlertTriangle className="h-5 w-5" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold text-primary">Konfirmasi Ubah Status</h3>
                                    <p className="mt-0.5 text-sm text-text-secondary">Pastikan perubahan status presensi sudah sesuai.</p>
                                </div>
                            </div>
                            <div className="mb-6 rounded-lg bg-surface p-4">
                                <div className="flex items-center justify-between">
                                    <div className="text-center">
                                        <div className="mb-1 text-xs uppercase tracking-wide text-text-secondary">Status Saat Ini</div>
                                        <StatusBadge status={confirmStatus?.statusLama} />
                                    </div>
                                    <span className="mx-4 text-text-secondary">→</span>
                                    <div className="text-center">
                                        <div className="mb-1 text-xs uppercase tracking-wide text-text-secondary">Akan Diubah</div>
                                        <StatusBadge status={confirmStatus?.statusBaru} />
                                    </div>
                                </div>
                                {confirmStatus?.statusBaru === 'sakit' && (
                                    <div className="mt-4 border-t border-border pt-4">
                                        <label className="form-label text-xs">Persentase Bayar Jam Sakit</label>
                                        <div className="mt-1 flex gap-2">
                                            {[0, 50, 100].map((v) => (
                                                <button key={v} type="button"
                                                    onClick={() => setPersentaseBayar(v)}
                                                    className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${persentaseBayar === v ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary hover:bg-surface'}`}
                                                >{v}%</button>
                                            ))}
                                        </div>
                                        <p className="form-hint mt-1">Persentase gaji yang tetap dibayarkan untuk hari sakit.</p>
                                    </div>
                                )}
                            </div>
                            <div className="flex justify-end gap-3 border-t border-border pt-4">
                                <Button variant="secondary" onClick={() => setConfirmStatus(null)} className="min-w-[80px]">Batal</Button>
                                <Button
                                    onClick={() => {
                                        router.put(route('presensi.update', confirmStatus.id), { status: confirmStatus.statusBaru, persentase_bayar_jam: persentaseBayar }, { preserveState: false });
                                        setConfirmStatus(null);
                                    }}
                                    className="min-w-[100px]"
                                >
                                    Ya, Ubah
                                </Button>
                            </div>
                        </div>
                    </Modal>
                </div>
            </div>
        </AdminShell>
    );
}
