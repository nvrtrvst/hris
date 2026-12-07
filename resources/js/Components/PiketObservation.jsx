import { useForm, usePage } from '@inertiajs/react';

const results = { setujui: 'Laporan sesuai', tolak: 'Salah pencatatan', klarifikasi: 'Perlu klarifikasi' };

export function PiketEvidence({ entry, presence = true }) {
    const evidence = entry.konflik_presensi;
    const needsCheck = evidence?.perlu_cek ?? entry.validasi === 'perlu_cek';
    return <div className="mt-2 space-y-1 text-sm leading-relaxed">
        {entry.jadwal_label && <p className="text-slate-700">Jadwal: {entry.jadwal_label}</p>}
        {needsCheck && <p className="text-amber-800">{evidence?.catatan || entry.validasi_catatan}</p>}
        {presence && !entry.guru_pegawai_id && <p className="text-slate-600">Nama manual belum terhubung dengan pegawai. Presensi belum dapat dibandingkan.</p>}
        {entry.guru_pegawai_id && evidence?.diperiksa && !needsCheck && <p className="text-slate-600">Belum ditemukan presensi masuk yang sesuai dengan unit atau jadwal catatan ini. Ini belum membuktikan guru tidak hadir.</p>}
        {entry.verified ? <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">
            <p className="font-semibold">{results[entry.verified] || entry.verified}</p>
            {entry.review_reason && <p>{entry.review_reason}</p>}
            <p className="text-xs">{entry.reviewer_name || 'Pemeriksa'} · {entry.reviewed_at || entry.verified_at}</p>
            <p className="mt-1 text-xs">Hasil pemeriksaan ini tidak mengubah presensi.</p>
        </div> : needsCheck && <p className="font-semibold text-amber-800">Menunggu pemeriksaan admin</p>}
        {entry.review_history?.length > 1 && <details><summary className="min-h-11 cursor-pointer py-2 font-semibold">Riwayat pemeriksaan</summary>
            <ul className="space-y-2">{entry.review_history.map((review, i) => <li key={i}>{results[review.hasil]} — {review.alasan}<br /><span className="text-xs">{review.oleh} · {review.waktu}</span></li>)}</ul>
        </details>}
    </div>;
}

export function PiketReview({ lapId, entry, index, kode = 'cek_absen' }) {
    const { auth } = usePage().props;
    const form = useForm({ kode, entry_index: index, aksi: '', alasan: '' });
    const allowed = auth?.permissions?.includes('view_presensi');
    return <div>
        <PiketEvidence entry={entry} presence={kode !== 'insiden'} />
        {allowed && (kode === 'cek_absen' || !entry.verified_at) && <details className="mt-2">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-primary">{entry.verified_at ? 'Perbarui hasil pemeriksaan' : 'Periksa laporan'}</summary>
            <form className="space-y-3 rounded-xl border border-slate-200 bg-white p-3" onSubmit={(event) => {
                event.preventDefault();
                form.post(route('laporan-piket.validasi', lapId), { preserveScroll: true, onSuccess: () => form.reset('aksi', 'alasan') });
            }}>
                <label className="block text-sm font-semibold">Hasil pemeriksaan
                    <select required value={form.data.aksi} onChange={e => form.setData('aksi', e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border-slate-300 text-base">
                        <option value="">Pilih hasil</option>
                        {Object.entries(results).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <label className="block text-sm font-semibold">Alasan pemeriksaan
                    <textarea required minLength={5} maxLength={1000} value={form.data.alasan} onChange={e => form.setData('alasan', e.target.value)} rows={3} className="mt-1 w-full rounded-lg border-slate-300 text-base" placeholder="Jelaskan hasil pengecekan atau hal yang perlu dikonfirmasi." />
                </label>
                {Object.keys(form.errors).length > 0 && <div role="alert" className="text-sm text-rose-700">{Object.values(form.errors).join(' ')}</div>}
                <p className="text-xs text-slate-600">Catatan petugas tetap tersimpan. Presensi guru tidak otomatis berubah.</p>
                <button disabled={form.processing} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">{form.processing ? 'Menyimpan…' : 'Simpan hasil pemeriksaan'}</button>
            </form>
        </details>}
    </div>;
}
