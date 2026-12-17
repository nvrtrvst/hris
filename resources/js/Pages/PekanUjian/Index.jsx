import React, { useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import EmptyState from '@/Components/AdminUI/ui/EmptyState';
import { Button, Card, PageHeader, Select } from '@/Components/AdminUI';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { CalendarDays, CalendarRange, Clock3, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import Modal from '@/Components/Modal';

const STATUS = {
    aktif: { label: 'Aktif', tone: 'bg-emerald-50 text-emerald-700' },
    akan_datang: { label: 'Akan datang', tone: 'bg-sky-50 text-sky-700' },
    selesai: { label: 'Selesai', tone: 'bg-slate-100 text-slate-600' },
};

const inputClass =
    'w-full rounded-button border border-border bg-white px-3 py-2 text-sm text-text-primary shadow-sm transition-colors placeholder:text-text-muted focus:border-primary focus:ring-2 focus:ring-primary/20';

const fmtTanggal = (iso) => {
    if (!iso) return '-';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};

const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export default function Index({ auth, periods, units, tab = 'periode', selectedPeriodId = null, pengawas = [], canManageJadwal = false }) {
    const [showModal, setShowModal] = useState(false);
    const [editing, setEditing] = useState(null);
    const [search, setSearch] = useState('');
    const [selectedDay, setSelectedDay] = useState('');
    const visiblePengawas = React.useMemo(() => {
        const query = search.trim().toLocaleLowerCase('id');
        return pengawas.filter((item) => (!selectedDay || item.hari === selectedDay)
            && (!query || `${item.pegawai || ''} ${item.ruang || ''}`.toLocaleLowerCase('id').includes(query)));
    }, [pengawas, search, selectedDay]);
    const selectedPeriod = periods.find((period) => period.id === Number(selectedPeriodId));
    const jadwalTerurut = React.useMemo(() => [...visiblePengawas].sort((a, b) => HARI.indexOf(a.hari) - HARI.indexOf(b.hari)
        || a.jam_mulai.localeCompare(b.jam_mulai)
        || (a.ruang || '').localeCompare(b.ruang || '', 'id', { numeric: true })
        || (a.pegawai || '').localeCompare(b.pegawai || '', 'id')), [visiblePengawas]);
    const hariTerjadwal = new Set(pengawas.map((item) => item.hari)).size;
    const pengawasUnik = new Set(pengawas.map((item) => item.pegawai).filter(Boolean)).size;
    const showTab = (nextTab, periodeId = selectedPeriodId) => router.get(route('pekan-ujian.index'), {
        tab: nextTab,
        ...(nextTab === 'jadwal' && periodeId ? { periode_id: periodeId } : {}),
    }, { preserveScroll: true });

    const form = useForm({
        unit_sekolah_id: units.length === 1 ? String(units[0].id) : '',
        nama: '',
        jenis_kegiatan: 'uas',
        jam_masuk: '',
        jam_pulang: '',
        tanggal_mulai: '',
        tanggal_selesai: '',
        keterangan: '',
    });

    const openCreate = () => {
        form.reset();
        form.clearErrors();
        if (units.length === 1) form.setData('unit_sekolah_id', String(units[0].id));
        setEditing(null);
        setShowModal(true);
    };

    const openEdit = (period) => {
        form.setData({
            unit_sekolah_id: period.unit_sekolah ? String(period.unit_sekolah.id) : '',
            nama: period.nama,
            jenis_kegiatan: period.jenis_kegiatan || 'uas',
            jam_masuk: period.jam_masuk || '',
            jam_pulang: period.jam_pulang || '',
            tanggal_mulai: period.tanggal_mulai,
            tanggal_selesai: period.tanggal_selesai,
            keterangan: period.keterangan || '',
        });
        form.clearErrors();
        setEditing(period);
        setShowModal(true);
    };

    const submit = (event) => {
        event.preventDefault();
        if (editing) {
            form.put(route('pekan-ujian.update', editing.id), {
                preserveScroll: true,
                onSuccess: () => setShowModal(false),
            });
            return;
        }

        form.post(route('pekan-ujian.store'), {
            preserveScroll: true,
            onSuccess: () => setShowModal(false),
        });
    };

    const destroy = (period) => {
        if (!confirm(`Hapus ${period.nama} (${fmtTanggal(period.tanggal_mulai)} - ${fmtTanggal(period.tanggal_selesai)})?`)) return;
        form.delete(route('pekan-ujian.destroy', period.id), { preserveScroll: true });
    };

    return (
        <AdminShell user={auth.user} header={<h2 className="page-title">Periode Kegiatan</h2>}>
            <Head title="Periode Kegiatan" />

            <div className="mx-auto w-full space-y-5">
                <PageHeader
                    eyebrow="Penjadwalan"
                    title="Periode Kegiatan Sekolah"
                    description="Atur masa UAS, remedial, dan pengolahan rapor beserta jam kerja khususnya."
                    actions={canManageJadwal && tab === 'periode' ?
                        <Button onClick={openCreate}>
                            <Plus className="h-4 w-4" /> Tambah Periode Kegiatan
                        </Button>
                    : null}
                />

                <nav className="flex gap-2 border-b border-border" aria-label="Tampilan Periode Kegiatan">
                    {[['periode', 'Periode kegiatan'], ['jadwal', 'Jadwal Pengawas']].map(([value, label]) => (
                        <button key={value} type="button" aria-pressed={tab === value} onClick={() => showTab(value)}
                            className={`min-h-11 px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${tab === value ? 'border-b-2 border-primary text-primary' : 'text-text-secondary hover:text-primary'}`}>
                            {label}
                        </button>
                    ))}
                </nav>

                {tab === 'jadwal' && (
                    <section aria-label="Jadwal Pengawas" className="space-y-5">
                        <Card className="overflow-hidden p-0">
                            <div className="flex flex-col gap-4 border-b border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                                <div>
                                    <label htmlFor="periode-jadwal" className="block text-xs font-bold uppercase tracking-wide text-text-secondary">Pekan ujian</label>
                                    {periods.length > 0 && <Select id="periode-jadwal" value={selectedPeriodId ?? ''} onChange={(event) => showTab('jadwal', event.target.value)} className="mt-1 min-w-64 border-0 px-0 text-lg font-bold shadow-none focus:ring-0">
                                        {periods.filter(period => period.jenis_kegiatan !== 'kantor').map((period) => <option key={period.id} value={period.id}>{period.unit_sekolah?.singkatan || period.unit_sekolah?.nama} · {period.nama}</option>)}
                                    </Select>}
                                    {selectedPeriod && <p className="mt-1 text-sm text-text-secondary">{selectedPeriod.unit_sekolah?.nama} <span aria-hidden="true">·</span> {fmtTanggal(selectedPeriod.tanggal_mulai)}–{fmtTanggal(selectedPeriod.tanggal_selesai)}</p>}
                                </div>
                                <p className="max-w-sm text-sm leading-5 text-text-secondary">Jadwal berlaku pada hari dan jam yang tertera selama pekan ujian.</p>
                            </div>
                            {pengawas.length > 0 && <div className="grid grid-cols-3 divide-x divide-border border-b border-border bg-surface/60">
                                {[[Users, pengawas.length, 'Penugasan'], [CalendarDays, hariTerjadwal, 'Hari ujian'], [Users, pengawasUnik, 'Pengawas']].map(([Icon, value, label]) => <div key={label} className="flex items-center gap-2 px-3 py-3 sm:gap-3 sm:px-6">
                                    <Icon className="hidden h-5 w-5 shrink-0 text-primary sm:block" aria-hidden="true" />
                                    <div><p className="text-lg font-bold leading-5 text-text-primary">{value}</p><p className="mt-1 text-xs text-text-secondary">{label}</p></div>
                                </div>)}
                            </div>}
                            <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_13rem] sm:px-6">
                                <div className="relative">
                                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                                    <label htmlFor="cari-pengawas" className="sr-only">Cari nama pengawas atau ruang</label>
                                    <input id="cari-pengawas" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama pengawas atau ruang" className={`${inputClass} pl-9`} />
                                </div>
                                <div className="flex gap-2">
                                    <label htmlFor="hari-pengawas" className="sr-only">Filter hari</label>
                                    <Select id="hari-pengawas" value={selectedDay} onChange={(event) => setSelectedDay(event.target.value)} className="flex-1">
                                        <option value="">Semua hari</option>
                                        {HARI.map((hari) => <option key={hari}>{hari}</option>)}
                                    </Select>
                                    {(search || selectedDay) && <button type="button" onClick={() => { setSearch(''); setSelectedDay(''); }} aria-label="Hapus pencarian dan filter" className="grid h-10 w-10 shrink-0 place-items-center rounded-button border border-border text-text-secondary hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><X className="h-4 w-4" /></button>}
                                </div>
                            </div>
                            {pengawas.length === 0 ? <div className="p-6"><EmptyState icon={CalendarRange} title="Belum ada jadwal pengawas" description="Pilih pekan UAS lain atau tambahkan tugas pengawas dari menu Jadwal." /></div>
                                : visiblePengawas.length === 0 ? <div className="p-6 text-center"><p className="font-semibold text-text-primary">Jadwal tidak ditemukan</p><p className="mt-1 text-sm text-text-secondary">Ubah kata pencarian atau pilih hari lain.</p></div>
                                    : <>
                                        <p role="status" className="px-4 pt-3 text-xs text-text-secondary sm:px-6">Menampilkan {visiblePengawas.length} dari {pengawas.length} penugasan</p>
                                        <div className="divide-y divide-border sm:hidden">
                                            {jadwalTerurut.map((item) => <article key={item.id} className="px-4 py-3">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-bold uppercase tracking-wide text-primary">{item.hari} <span aria-hidden="true">·</span> {item.jam_mulai}–{item.jam_selesai}</p>
                                                        <p className="mt-1 truncate text-sm font-semibold text-text-primary">{item.pegawai || 'Pegawai tidak tersedia'}</p>
                                                        <p className="mt-0.5 text-sm text-text-secondary">{item.ruang ? `Ruang ${item.ruang}` : 'Ruang belum ditentukan'}</p>
                                                    </div>
                                                    {canManageJadwal && <Link href={route('jadwal.edit', item.id)} className="inline-flex min-h-10 shrink-0 items-center rounded-button px-2 text-sm font-semibold text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Ubah</Link>}
                                                </div>
                                            </article>)}
                                        </div>
                                        <div className="hidden overflow-x-auto sm:block">
                                            <table className="w-full min-w-[680px] border-separate border-spacing-0 text-left">
                                                <thead className="sticky top-0 z-10 bg-surface text-xs font-bold uppercase tracking-wide text-text-secondary shadow-[0_1px_0_#d8dee8]">
                                                    <tr><th scope="col" className="px-5 py-3">Hari</th><th scope="col" className="px-5 py-3">Jam ujian</th><th scope="col" className="px-5 py-3">Pengawas</th><th scope="col" className="px-5 py-3">Ruang ujian</th>{canManageJadwal && <th scope="col" className="px-5 py-3 text-right">Aksi</th>}</tr>
                                                </thead>
                                                <tbody className="divide-y divide-border">
                                                    {jadwalTerurut.map((item, index) => {
                                                        const newDay = index === 0 || jadwalTerurut[index - 1].hari !== item.hari;
                                                        return <tr key={item.id} className={`group border-b border-border ${newDay ? 'border-t-2 border-t-border' : ''} hover:bg-surface/50`}>
                                                            <th scope="row" className="whitespace-nowrap px-5 py-3 text-sm font-bold text-primary">{newDay ? item.hari : <span className="sr-only">{item.hari}</span>}</th>
                                                            <td className="whitespace-nowrap px-5 py-3"><span className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-text-primary"><Clock3 className="h-4 w-4 text-text-muted" aria-hidden="true" />{item.jam_mulai}–{item.jam_selesai}</span></td>
                                                            <td className="px-5 py-3 text-sm font-semibold text-text-primary">{item.pegawai || 'Pegawai tidak tersedia'}</td>
                                                            <td className="px-5 py-3 text-sm text-text-secondary">{item.ruang ? `Ruang ${item.ruang}` : 'Belum ditentukan'}</td>
                                                            {canManageJadwal && <td className="whitespace-nowrap px-5 py-2 text-right"><Link href={route('jadwal.edit', item.id)} className="inline-flex min-h-9 items-center rounded-button px-3 text-sm font-semibold text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Ubah jadwal</Link></td>}
                                                        </tr>;
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </>}
                        </Card>
                    </section>
                )}
                {tab === 'periode' && <Card className="overflow-hidden">
                    {periods.length === 0 ? (
                        <EmptyState
                            icon={CalendarRange}
                            title="Belum ada pekan UAS"
                            description="Tambah periode per unit supaya jadwal mengajar dinonaktifkan dan jadwal pengawas bisa disusun."
                            action={<Button onClick={openCreate}>Tambah Periode Kegiatan</Button>}
                        />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-border">
                                <thead className="bg-surface">
                                    <tr>
                                        <th className="px-5 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-secondary">Unit</th>
                                        <th className="px-5 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-secondary">Nama</th>
                                        <th className="px-5 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-secondary">Rentang</th>
                                        <th className="px-5 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-secondary">Status</th>
                                        <th className="px-5 py-3 text-right text-xs font-bold uppercase tracking-wider text-text-secondary">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border bg-white">
                                    {periods.map((period) => {
                                        const status = STATUS[period.status] || STATUS.selesai;

                                        return (
                                            <tr key={period.id} className="transition-colors hover:bg-surface/60">
                                                <td className="whitespace-nowrap px-5 py-4 text-sm font-semibold text-text-primary">
                                                    {period.unit_sekolah?.singkatan || period.unit_sekolah?.nama || '-'}
                                                </td>
                                                <td className="px-5 py-4">
                                                    <p className="text-sm font-bold text-text-primary">{period.nama}</p><p className="mt-1 text-xs text-text-secondary">{period.jenis_kegiatan === 'kantor' ? 'Remedial / rapor · Target mengikuti unit' : 'UAS · Penugasan pengawas'}{period.jam_masuk && ` · ${period.jam_masuk}–${period.jam_pulang}`}</p>
                                                    {period.keterangan && <p className="mt-0.5 text-xs text-text-secondary">{period.keterangan}</p>}
                                                </td>
                                                <td className="whitespace-nowrap px-5 py-4 font-mono text-sm text-text-secondary">
                                                    {fmtTanggal(period.tanggal_mulai)} - {fmtTanggal(period.tanggal_selesai)}
                                                </td>
                                                <td className="whitespace-nowrap px-5 py-4">
                                                    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${status.tone}`}>
                                                        {status.label}
                                                    </span>
                                                </td>
                                                <td className="whitespace-nowrap px-5 py-4">
                                                    {canManageJadwal && <div className="flex items-center justify-end gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => openEdit(period)}
                                                            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
                                                            aria-label={`Edit ${period.nama}`}
                                                            title="Edit"
                                                        >
                                                            <Pencil className="h-4 w-4" />
                                                        </button>
                                                        {period.status === 'akan_datang' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => destroy(period)}
                                                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-rose-600 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200"
                                                                aria-label={`Hapus ${period.nama}`}
                                                                title="Hapus"
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </button>
                                                        )}
                                                    </div>}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>}
            </div>

            <Modal show={showModal} onClose={() => setShowModal(false)} maxWidth="lg">
                <form onSubmit={submit} className="p-5 sm:p-6">
                    <h2 className="text-base font-bold text-text-primary">{editing ? 'Edit Periode Kegiatan' : 'Tambah Periode Kegiatan'}</h2>
                    <p className="mt-1 text-xs text-text-secondary">
                        Jadwal mengajar unit ini tidak dihitung selama rentang tanggal di bawah.
                    </p>

                    <div className="mt-4 space-y-3">
                        <label className="block text-sm">Jenis kegiatan
                            <select className={inputClass} value={form.data.jenis_kegiatan} onChange={e => form.setData('jenis_kegiatan', e.target.value)}>
                                <option value="uas">UAS — penugasan pengawas</option>
                                <option value="kantor">Setelah UAS — remedial / rapor</option>
                            </select>
                        </label>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {['jam_masuk', 'jam_pulang'].map(field => <label key={field} className="block text-sm">
                                {field === 'jam_masuk' ? 'Jam masuk' : 'Jam pulang'}
                                <input type="time" className={inputClass} value={form.data[field]} onChange={e => form.setData(field, e.target.value)} required={form.data.jenis_kegiatan === 'kantor'} />
                                {form.errors[field] && <span className="text-xs text-rose-700">{form.errors[field]}</span>}
                            </label>)}
                        </div>
                        <p className="text-xs text-text-secondary">Jam khusus berlaku selama periode ini. Untuk UAS, kosongkan keduanya jika mengikuti jam kantor unit.</p>
                        <div>
                            <label htmlFor="pekan-unit" className="mb-1 block text-xs font-bold text-text-secondary">Unit</label>
                            <Select
                                id="pekan-unit"
                                value={form.data.unit_sekolah_id}
                                onChange={(e) => form.setData('unit_sekolah_id', e.target.value)}
                                disabled={units.length === 1}
                            >
                                <option value="">Pilih unit</option>
                                {units.map((unit) => (
                                    <option key={unit.id} value={unit.id}>{unit.nama}</option>
                                ))}
                            </Select>
                            {form.errors.unit_sekolah_id && <p className="mt-1 text-[11px] font-semibold text-rose-600">{form.errors.unit_sekolah_id}</p>}
                        </div>

                        <div>
                            <label htmlFor="pekan-nama" className="mb-1 block text-xs font-bold text-text-secondary">Nama periode</label>
                            <input
                                id="pekan-nama"
                                type="text"
                                value={form.data.nama}
                                onChange={(e) => form.setData('nama', e.target.value)}
                                placeholder="Contoh: UAS Ganjil 2026/2027"
                                className={inputClass}
                            />
                            {form.errors.nama && <p className="mt-1 text-[11px] font-semibold text-rose-600">{form.errors.nama}</p>}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label htmlFor="pekan-mulai" className="mb-1 block text-xs font-bold text-text-secondary">Tanggal mulai</label>
                                <input
                                    id="pekan-mulai"
                                    type="date"
                                    value={form.data.tanggal_mulai}
                                    onChange={(e) => form.setData('tanggal_mulai', e.target.value)}
                                    className={inputClass}
                                />
                                {form.errors.tanggal_mulai && <p className="mt-1 text-[11px] font-semibold text-rose-600">{form.errors.tanggal_mulai}</p>}
                            </div>
                            <div>
                                <label htmlFor="pekan-selesai" className="mb-1 block text-xs font-bold text-text-secondary">Tanggal selesai</label>
                                <input
                                    id="pekan-selesai"
                                    type="date"
                                    value={form.data.tanggal_selesai}
                                    onChange={(e) => form.setData('tanggal_selesai', e.target.value)}
                                    className={inputClass}
                                />
                                {form.errors.tanggal_selesai && <p className="mt-1 text-[11px] font-semibold text-rose-600">{form.errors.tanggal_selesai}</p>}
                            </div>
                        </div>

                        <div>
                            <label htmlFor="pekan-keterangan" className="mb-1 block text-xs font-bold text-text-secondary">Keterangan (opsional)</label>
                            <textarea
                                id="pekan-keterangan"
                                value={form.data.keterangan}
                                onChange={(e) => form.setData('keterangan', e.target.value)}
                                rows={3}
                                className={inputClass}
                            />
                            {form.errors.keterangan && <p className="mt-1 text-[11px] font-semibold text-rose-600">{form.errors.keterangan}</p>}
                        </div>
                    </div>

                    <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
                        <Button type="button" variant="secondary" onClick={() => setShowModal(false)}>Batal</Button>
                        <Button type="submit" disabled={form.processing}>
                            {form.processing ? 'Menyimpan...' : 'Simpan'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </AdminShell>
    );
}
