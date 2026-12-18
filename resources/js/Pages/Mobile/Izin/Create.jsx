import React, { useRef, useState, useMemo } from 'react';
import { Head, Link, useForm, usePage } from '@inertiajs/react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import MobileLayout from '@/Layouts/MobileLayout';
import { Card, MobilePageHeader } from '@/Components/MobileUI';
import { ArrowLeft, Upload, Camera, Info } from 'lucide-react';

const parseLocal = (value) => (value ? new Date(value + 'T00:00:00') : null);

const countWeekdays = (start, end) => {
    const s = parseLocal(start);
    const e = parseLocal(end);
    if (!s || !e || isNaN(s) || isNaN(e) || s > e) return 0;
    let count = 0;
    const cur = new Date(s);
    while (cur <= e) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) count++;
        cur.setDate(cur.getDate() + 1);
    }
    return count;
};

const diffCalendarDays = (start, end) => {
    const s = parseLocal(start);
    const e = parseLocal(end);
    if (!s || !e || isNaN(s) || isNaN(e) || s > e) return 0;
    return Math.round((e - s) / 86400000) + 1;
};

export default function Create({ pegawai }) {
    const { data, setData, post, processing, errors } = useForm({
        jenis_izin: 'sakit',
        tanggal_mulai: '',
        tanggal_selesai: '',
        alasan: '',
        bukti_foto: null,
        dengan_surat_dokter: false,
    });

    const [previewUrl, setPreviewUrl] = useState(null);
    const fileInputRef = useRef(null);

    const handleFileChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setData('bukti_foto', reader.result);
                setPreviewUrl(reader.result);
            };
            reader.readAsDataURL(file);
        }
    };

    const submit = (e) => {
        e.preventDefault();
        post(route('presensi.izin.store'));
    };

    const { auth } = usePage().props;

    const hariKerja = useMemo(() => countWeekdays(data.tanggal_mulai, data.tanggal_selesai), [data.tanggal_mulai, data.tanggal_selesai]);
    const totalHari = useMemo(() => diffCalendarDays(data.tanggal_mulai, data.tanggal_selesai), [data.tanggal_mulai, data.tanggal_selesai]);
    const showPreview = data.jenis_izin === 'cuti' && data.tanggal_mulai && data.tanggal_selesai && parseLocal(data.tanggal_mulai) <= parseLocal(data.tanggal_selesai);
    const melebihiCuti = showPreview && hariKerja > (pegawai.sisa_cuti ?? 0);

    const options = [
        { value: 'sakit', label: 'Sakit' },
        { value: 'izin', label: 'Izin' },
        { value: 'cuti', label: 'Cuti' },
    ];

    return (
        <MobileLayout user={auth.user} adaptToKeyboard>
            <Head title="Buat Pengajuan" />

            <div className="mb-5">
                <Link href={route('presensi.izin.index')} className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary transition-colors active:scale-95">
                    <ArrowLeft className="mr-1 h-4 w-4" />
                    Kembali
                </Link>
                <MobilePageHeader title="Buat pengajuan" description="Pilih jenis pengajuan, tanggal, lalu jelaskan kebutuhan Anda." />
            </div>

            <form onSubmit={submit} className="space-y-4">
                {/* Jenis selector */}
                <div className="grid grid-cols-3 gap-2">
                    {options.map((o) => {
                        const active = data.jenis_izin === o.value;
                        return (
                            <button
                                key={o.value}
                                type="button"
                                onClick={() => setData('jenis_izin', o.value)}
                                aria-pressed={active}
                                className={`min-h-12 rounded-2xl py-3 text-sm font-bold transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${
                                    active ? 'bg-primary text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
                                }`}
                            >
                                {o.label}
                            </button>
                        );
                    })}
                </div>

                {data.jenis_izin === 'sakit' && (
                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-3">
                        <input
                            type="checkbox"
                            checked={data.dengan_surat_dokter}
                            onChange={(e) => setData('dengan_surat_dokter', e.target.checked)}
                            className="mt-0.5 h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary"
                        />
                        <span className="text-sm">
                            <span className="font-bold text-primary">Ada surat dokter.</span>
                            <span className="text-slate-600"> Saya melampirkan bukti surat dokter (hari sakit dibayar penuh).</span>
                        </span>
                    </label>
                )}

                {data.jenis_izin === 'cuti' && (
                    <div className="flex items-start gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-3">
                        <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                        <div>
                            <p className="text-sm font-bold text-primary">Sisa Cuti Tahunan: <span>{pegawai.sisa_cuti} Hari</span></p>
                            <p className="mt-0.5 text-xs text-primary">Pastikan rentang hari tidak melebihi sisa cuti Anda.</p>
                        </div>
                    </div>
                )}

                <Card className="space-y-4 py-4">
                    <div className="grid gap-4 min-[420px]:grid-cols-2">
                        <div>
                            <label htmlFor="izin-tanggal-mulai" className="mb-1 block text-sm font-semibold text-slate-700">Tanggal mulai</label>
                            <input
                                id="izin-tanggal-mulai"
                                type="date"
                                value={data.tanggal_mulai}
                                onChange={(e) => setData('tanggal_mulai', e.target.value)}
                                className="block w-full rounded-2xl border-slate-200 bg-slate-50 px-3 py-3 text-sm shadow-sm focus:border-emerald-500 focus:ring-emerald-500"
                            />
                            {errors.tanggal_mulai && <p className="mt-1 text-xs font-medium text-rose-600">{errors.tanggal_mulai}</p>}
                        </div>
                        <div>
                            <label htmlFor="izin-tanggal-selesai" className="mb-1 block text-sm font-semibold text-slate-700">Tanggal selesai</label>
                            <input
                                id="izin-tanggal-selesai"
                                type="date"
                                value={data.tanggal_selesai}
                                onChange={(e) => setData('tanggal_selesai', e.target.value)}
                                className="block w-full rounded-2xl border-slate-200 bg-slate-50 px-3 py-3 text-sm shadow-sm focus:border-emerald-500 focus:ring-emerald-500"
                            />
                            {errors.tanggal_selesai && <p className="mt-1 text-xs font-medium text-rose-600">{errors.tanggal_selesai}</p>}
                        </div>
                    </div>

                    {showPreview && (
                        <div className={`rounded-2xl border p-3 text-sm ${melebihiCuti ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-100 bg-emerald-50 text-emerald-800'}`}>
                            <p className="font-semibold">
                                {format(parseLocal(data.tanggal_mulai), 'd MMM', { locale: id })} – {format(parseLocal(data.tanggal_selesai), 'd MMM', { locale: id })}:
                                {' '}{hariKerja} hari kerja
                                {totalHari !== hariKerja && ` (dari ${totalHari} hari kalender, Sabtu–Minggu tidak dihitung)`}
                            </p>
                            <p className="mt-0.5">
                                {melebihiCuti
                                    ? `Melebihi sisa cuti Anda (${pegawai.sisa_cuti} hari).`
                                    : `Akan mengurangi sisa cuti Anda (${pegawai.sisa_cuti} hari).`}
                            </p>
                        </div>
                    )}

                    <div>
                        <label htmlFor="izin-alasan" className="mb-1 block text-sm font-semibold text-slate-700">Alasan Lengkap</label>
                        <textarea
                            id="izin-alasan"
                            rows="3"
                            value={data.alasan}
                            onChange={(e) => setData('alasan', e.target.value)}
                            className="block w-full rounded-2xl border-slate-200 bg-slate-50 px-3 py-3 text-sm shadow-sm focus:border-emerald-500 focus:ring-emerald-500"
                            placeholder="Tuliskan alasan pengajuan Anda secara detail..."
                        ></textarea>
                        {errors.alasan && <p className="mt-1 text-xs font-medium text-rose-600">{errors.alasan}</p>}
                    </div>
                </Card>

                {/* Bukti */}
                <div>
                    <label className="mb-1 block text-sm font-semibold text-slate-700">
                        Bukti / Surat Dokter
                    </label>
                    <div
                        onClick={() => fileInputRef.current.click()}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed p-6 text-center transition-all active:scale-[0.98] ${
                            previewUrl ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-300 bg-white hover:border-emerald-400'
                        }`}
                    >
                        {previewUrl ? (
                            <div className="space-y-2">
                                <img src={previewUrl} alt="Preview" className="mx-auto max-h-44 rounded-2xl object-contain shadow-md" />
                                <p className="text-xs font-semibold text-primary">Klik untuk mengganti foto</p>
                            </div>
                        ) : (
                            <div className="flex flex-col items-center space-y-2">
                                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                                    <Camera className="h-6 w-6" />
                                </div>
                                <p className="text-sm text-slate-500">Ambil foto atau pilih dari galeri</p>
                            </div>
                        )}
                    </div>
                    <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleFileChange} />
                    {errors.bukti_foto && <p className="mt-1 text-xs font-medium text-rose-600">{errors.bukti_foto}</p>}
                </div>

                <button
                    type="submit"
                    disabled={processing}
                    className="mt-2 min-h-14 w-full rounded-xl bg-primary px-4 py-4 font-bold text-white transition-transform active:scale-[0.99] disabled:opacity-60"
                >
                    {processing ? 'Mengirim…' : 'Kirim Pengajuan'}
                </button>
            </form>
        </MobileLayout>
    );
}
