import React, { useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import EmptyState from '@/Components/AdminUI/ui/EmptyState';
import { Button, Card, PageHeader, Select } from '@/Components/AdminUI';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { CalendarRange, Pencil, Plus, Trash2 } from 'lucide-react';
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
    const hariDenganJadwal = HARI.filter((hari) => visiblePengawas.some((item) => item.hari === hari));
    const showTab = (nextTab, periodeId = selectedPeriodId) => router.get(route('pekan-ujian.index'), {
        tab: nextTab,
        ...(nextTab === 'jadwal' && periodeId ? { periode_id: periodeId } : {}),
    }, { preserveScroll: true });

    const form = useForm({
        unit_sekolah_id: units.length === 1 ? String(units[0].id) : '',
        nama: '',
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
        <AdminShell user={auth.user} header={<h2 className="page-title">Pekan UAS</h2>}>
            <Head title="Pekan UAS" />

            <div className="mx-auto w-full space-y-5">
                <PageHeader
                    eyebrow="Penjadwalan"
                    title="Pekan Ujian"
                    description="Atur tanggal ujian dan lihat siapa yang mengawas di setiap ruang."
                    actions={canManageJadwal && tab === 'periode' ?
                        <Button onClick={openCreate}>
                            <Plus className="h-4 w-4" /> Tambah Pekan UAS
                        </Button>
                    : null}
                />

                <nav className="flex gap-2 border-b border-border" aria-label="Tampilan Pekan UAS">
                    {[['periode', 'Periode UAS'], ['jadwal', 'Jadwal Pengawas']].map(([value, label]) => (
                        <button key={value} type="button" aria-pressed={tab === value} onClick={() => showTab(value)}
                            className={`min-h-11 px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${tab === value ? 'border-b-2 border-primary text-primary' : 'text-text-secondary hover:text-primary'}`}>
                            {label}
                        </button>
                    ))}
                </nav>

                {tab === 'jadwal' && (
                    <section aria-label="Jadwal Pengawas" className="space-y-4">
                        {periods.length > 0 && (
                            <div className="max-w-md">
                                <label htmlFor="periode-jadwal" className="mb-1 block text-sm font-semibold text-text-primary">Pekan UAS</label>
                                <Select id="periode-jadwal" value={selectedPeriodId ?? ''} onChange={(event) => showTab('jadwal', event.target.value)}>
                                    {periods.map((period) => <option key={period.id} value={period.id}>{period.unit_sekolah?.singkatan} · {period.nama} ({fmtTanggal(period.tanggal_mulai)}–{fmtTanggal(period.tanggal_selesai)})</option>)}
                                </Select>
                            </div>
                        )}
                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
                            <div>
                                <label htmlFor="cari-pengawas" className="mb-1 block text-sm font-semibold">Cari pengawas atau ruang</label>
                                <input id="cari-pengawas" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ketik nama pengawas atau ruang" className={inputClass} />
                            </div>
                            <div>
                                <label htmlFor="hari-pengawas" className="mb-1 block text-sm font-semibold">Hari</label>
                                <Select id="hari-pengawas" value={selectedDay} onChange={(event) => setSelectedDay(event.target.value)}>
                                    <option value="">Semua hari</option>
                                    {HARI.map((hari) => <option key={hari}>{hari}</option>)}
                                </Select>
                            </div>
                        </div>
                        <p role="status" className="text-sm text-text-secondary">Menampilkan {visiblePengawas.length} dari {pengawas.length} penugasan. Satu penugasan berarti satu pengawas di satu ruang pada jam yang tercantum.</p>
                        {pengawas.length > 0 && visiblePengawas.length === 0 && <Card className="p-5"><p>Tidak ada jadwal yang cocok.</p><button type="button" className="mt-2 min-h-11 font-semibold text-primary underline" onClick={() => { setSearch(''); setSelectedDay(''); }}>Tampilkan semua jadwal</button></Card>}
                        {selectedPeriod && <p className="text-sm text-text-secondary">{pengawas.length} tugas pengawas · {selectedPeriod.unit_sekolah?.nama}. Jadwal berulang tiap hari yang sama selama periode.</p>}
                        {pengawas.length === 0 ? (
                            <Card><EmptyState icon={CalendarRange} title="Belum ada jadwal pengawas" description="Pilih pekan UAS lain atau tambahkan tugas pengawas dari menu Jadwal." /></Card>
                        ) : hariDenganJadwal.map((hari) => (
                            <Card key={hari} className="overflow-hidden p-0">
                                <h2 className="border-b border-border bg-surface px-4 py-3 text-sm font-bold text-text-primary">{hari}</h2>
                                <div className="divide-y divide-border">
                                    <div className="hidden grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_auto] gap-4 bg-surface px-4 py-2 text-sm font-semibold sm:grid"><span>Jam</span><span>Pengawas</span><span>Ruang ujian</span>{canManageJadwal && <span>Ubah</span>}</div>
                                    {visiblePengawas.filter((item) => item.hari === hari).sort((a, b) => a.jam_mulai.localeCompare(b.jam_mulai) || (a.ruang || '').localeCompare(b.ruang || '', 'id', { numeric: true })).map((item) => (
                                        <div key={item.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                                            <span className="font-mono font-semibold text-primary">{item.jam_mulai}–{item.jam_selesai}</span>
                                            <span className="font-semibold text-text-primary">{item.pegawai || 'Pegawai tidak tersedia'}</span>
                                            <span className="text-text-secondary">Ruang {item.ruang || 'belum diisi'}</span>
                                            {canManageJadwal && <Link href={route('jadwal.edit', item.id)} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Edit jadwal</Link>}
                                        </div>
                                    ))}
                                </div>
                            </Card>
                        ))}
                    </section>
                )}

                {tab === 'periode' && <Card className="overflow-hidden">
                    {periods.length === 0 ? (
                        <EmptyState
                            icon={CalendarRange}
                            title="Belum ada pekan UAS"
                            description="Tambah periode per unit supaya jadwal mengajar dinonaktifkan dan jadwal pengawas bisa disusun."
                            action={<Button onClick={openCreate}>Tambah Pekan UAS</Button>}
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
                                                    <p className="text-sm font-bold text-text-primary">{period.nama}</p>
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
                    <h2 className="text-base font-bold text-text-primary">{editing ? 'Edit Pekan UAS' : 'Tambah Pekan UAS'}</h2>
                    <p className="mt-1 text-xs text-text-secondary">
                        Jadwal mengajar unit ini tidak dihitung selama rentang tanggal di bawah.
                    </p>

                    <div className="mt-4 space-y-3">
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
