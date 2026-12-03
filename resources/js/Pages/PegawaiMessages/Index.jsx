import { useEffect, useMemo, useState } from 'react';
import { Head, router, useForm } from '@inertiajs/react';
import { AlertCircle, CheckCircle2, Clock3, FileText, Mail, MessageCircle, Paperclip, Search, Send, Trash2, Users, X, XCircle } from 'lucide-react';
import AdminShell from '@/Layouts/AdminShell';
import { PageHeader } from '@/Components/AdminUI';
const statusLabel = {
    pending: 'Menunggu antrean', sending: 'Sedang diproses', queued: 'Diterima gateway',
    sent: 'Diterima penyedia', failed: 'Gagal', unknown: 'Hasil belum pasti', skipped: 'Dilewati',
};
function humanError(item) {
    const raw = item.error || '';
    if (!raw) return 'Tidak ada keterangan tambahan.';
    if (/smtp|brevo|connection could not be established/i.test(raw)) return 'Server tidak dapat tersambung ke SMTP. Periksa akses jaringan dan konfigurasi SMTP Brevo.';
    if (/api.?key|unauthorized|401/i.test(raw)) return 'Gateway menolak autentikasi. Periksa API key GOWA pada konfigurasi server.';
    if (/device|connected|connection/i.test(raw)) return 'Perangkat WhatsApp gateway belum tersambung. Periksa status device di gateway.';
    if (/persetujuan/i.test(raw)) return 'Persetujuan WhatsApp tidak tercatat saat pengiriman diproses.';
    return raw;
}
function Status({ value }) {
    const tones = {
        sent: 'border-emerald-200 bg-emerald-50 text-emerald-800', failed: 'border-red-200 bg-red-50 text-red-800',
        unknown: 'border-amber-200 bg-amber-50 text-amber-900', skipped: 'border-slate-200 bg-slate-50 text-slate-700',
        pending: 'border-amber-200 bg-amber-50 text-amber-900', sending: 'border-sky-200 bg-sky-50 text-sky-800',
        queued: 'border-blue-200 bg-blue-50 text-blue-800',
    };
    const Icon = value === 'sent' ? CheckCircle2 : value === 'failed' ? XCircle : value === 'skipped' ? AlertCircle : Clock3;
    return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tones[value] || tones.pending}`}><Icon className="h-3.5 w-3.5" />{statusLabel[value] || value}</span>;
}
export default function Index({ messages, units, signatures = [] }) {
    const { data, setData, processing } = useForm({ subject: '', body: '', signature: '', send_email: true, send_whatsapp: false, target_all: true, unit_ids: [], pegawai_ids: [], attachments: [] });
    const [preview, setPreview] = useState(null);
    const [busy, setBusy] = useState(false);
    const [detail, setDetail] = useState(null);
    const [detailMessageId, setDetailMessageId] = useState(null);
    const [search, setSearch] = useState('');
    const [searching, setSearching] = useState(false);
    const [results, setResults] = useState([]);
    const [problem, setProblem] = useState('');
    const [consentPerson, setConsentPerson] = useState(null);
    const [consentSource, setConsentSource] = useState('');
    const [signatureName, setSignatureName] = useState('');
    const selectedPeople = useMemo(() => [...new Map(results.map((person) => [person.id, person])).values()], [results]);
    useEffect(() => {
        if (search.trim().length < 2 || data.unit_ids.length === 0 || data.target_all) { setResults([]); setSearching(false); return undefined; }
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const response = await window.axios.get(route('pegawai-messages.pegawai.search'), { params: { search: search.trim(), unit_ids: data.unit_ids }, signal: controller.signal });
                setResults(response.data);
            } catch (error) {
                if (error.name !== 'CanceledError' && error.name !== 'AbortError') setProblem('Pencarian pegawai gagal. Periksa koneksi lalu coba kembali.');
            } finally { if (!controller.signal.aborted) setSearching(false); }
        }, 250);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [search, data.unit_ids, data.target_all]);
    const payload = () => {
        const form = new FormData();
        for (const [key, value] of Object.entries(data)) {
            if (Array.isArray(value)) value.forEach((item) => form.append(`${key}[]`, item));
            else form.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : value);
        }
        return form;
    };
    const check = async (event) => {
        event.preventDefault(); setBusy(true); setProblem(''); setPreview(null);
        try {
            const response = await window.axios.post(route('pegawai-messages.preview'), payload());
            setPreview(response.data);
        } catch (error) {
            const response = error.response;
            setProblem(Object.values(response?.data?.errors || {}).flat().join(' ') || response?.data?.message || `Pratinjau gagal${response?.status ? ` (HTTP ${response.status})` : ''}. Periksa isian dan coba lagi.`);
        } finally { setBusy(false); }
    };
    const send = () => {
        setProblem('');
        router.post(route('pegawai-messages.store'), payload(), { forceFormData: true, onError: (validation) => setProblem(Object.values(validation).join(' ')), onSuccess: () => setPreview(null) });
    };
    const [detailLoading, setDetailLoading] = useState(false);
    const openDetail = async (message, page = 1) => {
        setProblem('');
        setDetailMessageId(message.id);
        setDetailLoading(true);
        try {
            const response = await window.axios.get(route('pegawai-messages.show', message.id), { params: { page } });
            setDetail({ id: message.id, ...response.data });
        } catch (error) { setProblem(error.response?.data?.message || `Rincian gagal dimuat${error.response?.status ? ` (HTTP ${error.response.status})` : ''}. Muat ulang halaman dan coba lagi.`); }
        finally { setDetailLoading(false); }
    };
    const saveSignature = async () => {
        setProblem('');
        try {
            await window.axios.post(route('pegawai-messages.signatures.store'), { name: signatureName, content: data.signature });
            router.reload({ only: ['signatures'], preserveScroll: true });
            setSignatureName('');
        } catch (error) {
            setProblem(Object.values(error.response?.data?.errors || {}).flat().join(' ') || error.response?.data?.message || 'Signature gagal disimpan.');
        }
    };
    const deleteSignature = async (signature) => {
        setProblem('');
        try {
            await window.axios.delete(route('pegawai-messages.signatures.destroy', signature.id));
            router.reload({ only: ['signatures'], preserveScroll: true });
        } catch (error) {
            setProblem(error.response?.data?.message || 'Signature gagal dihapus.');
        }
    };
    const removeAttachment = (index) => {
        setData('attachments', data.attachments.filter((_, itemIndex) => itemIndex !== index));
        setPreview(null);
    };
    const addRecipient = (person) => {
        if (!data.pegawai_ids.includes(person.id)) setData('pegawai_ids', [...data.pegawai_ids, person.id]);
        setPreview(null);
    };
    const removeRecipient = (id) => { setData('pegawai_ids', data.pegawai_ids.filter((value) => value !== id)); setPreview(null); };
    const toggleUnit = (id) => { const next = data.unit_ids.includes(id) ? data.unit_ids.filter((value) => value !== id) : [...data.unit_ids, id]; setData((current) => ({ ...current, unit_ids: next, pegawai_ids: [] })); setSearch(''); setResults([]); setPreview(null); };
    const selectAllUnits = () => { setData((current) => ({ ...current, unit_ids: units.map((unit) => unit.id), pegawai_ids: [] })); setSearch(''); setResults([]); setPreview(null); };
    const clearUnits = () => { setData((current) => ({ ...current, unit_ids: [], pegawai_ids: [] })); setSearch(''); setResults([]); setPreview(null); };
    const applyTemplate = () => { setData('body', 'Selamat pagi {nama-pegawai}, {unit-masing-masing}'); setPreview(null); };
    return <AdminShell header={<h2 className="page-title">Pesan Pegawai</h2>}>
        <Head title="Pesan Pegawai" />
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
            <PageHeader title="Pesan Pegawai" description="Kirim informasi lewat email atau WhatsApp. Periksa daftar penerima sebelum mengirim." />
            {problem && <div role="alert" className="flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><p>{problem}</p></div>}
            <form onSubmit={check} noValidate className="overflow-hidden rounded-xl border border-line bg-white">
                <div className="border-b border-line px-4 py-4 sm:px-6"><h3 className="font-semibold text-slate-900">Buat pesan</h3><p className="mt-1 text-sm text-slate-600">Tulis satu kali, lalu pilih kanal dan cakupan penerima.</p></div>
                <div className="grid gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
                    <div className="space-y-5">
                        <fieldset><legend className="mb-2 text-sm font-semibold text-slate-800">Kanal pengiriman</legend><div className="grid gap-3 sm:grid-cols-2">
                            <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${data.send_email ? 'border-primary bg-primary/5' : 'border-line'}`}><input type="checkbox" checked={data.send_email} onChange={(event) => { setData('send_email', event.target.checked); setPreview(null); }} /><Mail className="h-5 w-5 shrink-0 text-primary" /><span><span className="block text-sm font-semibold">Email</span><span className="block text-xs text-slate-600">Dikirim langsung saat konfirmasi</span></span></label>
                            <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${data.send_whatsapp ? 'border-emerald-700 bg-emerald-50' : 'border-line'}`}><input type="checkbox" checked={data.send_whatsapp} onChange={(event) => { setData('send_whatsapp', event.target.checked); setPreview(null); }} /><MessageCircle className="h-5 w-5 shrink-0 text-emerald-700" /><span><span className="block text-sm font-semibold">WhatsApp</span><span className="block text-xs text-slate-600">Masuk antrean gateway</span></span></label>
                        </div></fieldset>
                        {data.send_email && <label className="block text-sm font-semibold">Subjek email<input value={data.subject} maxLength={255} onChange={(event) => { setData('subject', event.target.value); setPreview(null); }} className="mt-1.5 block min-h-11 w-full rounded-lg border border-line px-3 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" placeholder="Contoh: Informasi kegiatan yayasan" /></label>}
                        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">Isi pesan</span><button type="button" onClick={applyTemplate} className="min-h-9 rounded-md border border-line px-3 text-sm font-semibold hover:bg-slate-50">Gunakan template sapaan</button></div>
                        <label className="block text-sm font-semibold"><span className="sr-only">Isi pesan</span><textarea value={data.body} maxLength={data.send_whatsapp ? 4096 : 5000} onChange={(event) => { setData('body', event.target.value); setPreview(null); }} className="mt-1.5 block min-h-36 w-full rounded-lg border border-line p-3 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" placeholder="Tulis pesan untuk pegawai…" /><span className="mt-1 block text-right text-xs font-normal text-slate-600">{data.body.length}/{data.send_whatsapp ? 4096 : 5000} karakter</span></label>
                        <div className="flex flex-wrap gap-2 text-xs"><span className="self-center text-slate-700">Personalisasi:</span><button type="button" onClick={() => { setData('body', `${data.body}{nama-pegawai}`); setPreview(null); }} className="min-h-8 rounded border border-line px-2.5 font-mono hover:bg-slate-50">{'{nama-pegawai}'}</button><button type="button" onClick={() => { setData('body', `${data.body}{unit-masing-masing}`); setPreview(null); }} className="min-h-8 rounded border border-line px-2.5 font-mono hover:bg-slate-50">{'{unit-masing-masing}'}</button><span className="self-center text-slate-600">Diisi otomatis untuk tiap pegawai.</span></div>
                        {data.send_email && <div className="space-y-2"><label className="block text-sm font-semibold">Signature / penutup<textarea value={data.signature} maxLength={1000} onChange={(event) => { setData('signature', event.target.value); setPreview(null); }} className="mt-1.5 block min-h-20 w-full rounded-lg border border-line p-3 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" placeholder={'Hormat kami,\nYayasan …'} /></label><div className="flex flex-col gap-2 sm:flex-row"><select value="" onChange={(event) => { const signature = signatures.find((item) => String(item.id) === event.target.value); if (signature) setData('signature', signature.content); setPreview(null); }} className="min-h-10 min-w-0 flex-1 rounded-lg border border-line px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><option value="">Pakai signature tersimpan…</option>{signatures.map((signature) => <option key={signature.id} value={signature.id}>{signature.name}</option>)}</select><input value={signatureName} onChange={(event) => setSignatureName(event.target.value)} maxLength={80} className="min-h-10 min-w-0 flex-1 rounded-lg border border-line px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" placeholder="Nama signature untuk disimpan" /><button type="button" onClick={saveSignature} disabled={!signatureName.trim() || !data.signature.trim()} className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-50">Simpan signature</button></div>{signatures.length > 0 && <ul className="space-y-1">{signatures.map((signature) => <li key={signature.id} className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2 text-sm"><span className="min-w-0 truncate">{signature.name}</span><div className="flex shrink-0 gap-1"><button type="button" onClick={() => { setData('signature', signature.content); setPreview(null); }} className="min-h-9 rounded px-2 font-medium hover:bg-slate-200">Pakai</button><button type="button" onClick={() => deleteSignature(signature)} aria-label={`Hapus signature ${signature.name}`} className="min-h-9 min-w-9 rounded text-red-800 hover:bg-red-100"><Trash2 className="mx-auto h-4 w-4" /></button></div></li>)}</ul>}</div>}
                        <fieldset><legend className="mb-2 text-sm font-semibold">1. Pilih unit penerima</legend><p className="mb-2 text-sm text-slate-600">Pilih unit dulu. Daftar pegawai lalu dibatasi ke unit pilihan.</p><div className="mb-2 flex flex-wrap gap-2">{units.length > 1 && <button type="button" onClick={selectAllUnits} className="min-h-9 rounded-md border border-line px-3 text-sm font-semibold">Pilih semua unit</button>}<button type="button" onClick={clearUnits} className="min-h-9 rounded-md border border-line px-3 text-sm font-semibold">Hapus pilihan</button></div><div className="grid gap-x-4 rounded-lg border border-line p-3 sm:grid-cols-2">{units.map((unit) => <label key={unit.id} className="inline-flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={data.unit_ids.includes(unit.id)} onChange={() => toggleUnit(unit.id)} />{unit.nama}</label>)}</div></fieldset>
                        {data.unit_ids.length > 0 && <div className="rounded-lg border border-line p-3"><h4 className="mb-2 text-sm font-semibold">2. Pilih pegawai</h4><div className="flex flex-wrap gap-x-5 gap-y-2"><label className="inline-flex min-h-10 items-center gap-2 text-sm"><input type="radio" checked={data.target_all} onChange={() => { setData('target_all', true); setPreview(null); }} /> Semua pegawai aktif di unit terpilih</label><label className="inline-flex min-h-10 items-center gap-2 text-sm"><input type="radio" checked={!data.target_all} onChange={() => { setData('target_all', false); setPreview(null); }} /> Pilih pegawai tertentu</label></div>
                            {!data.target_all && <div className="mt-3 space-y-3"><label className="relative block"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" /><input value={search} onChange={(event) => setSearch(event.target.value)} className="min-h-11 w-full rounded-lg border border-line pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" placeholder="Cari nama atau email (min. 2 karakter)" /></label><div className="max-h-48 overflow-auto rounded-lg border border-line" aria-live="polite">{searching ? <p className="p-3 text-sm text-slate-600">Mencari pegawai…</p> : search.trim().length < 2 ? <p className="p-3 text-sm text-slate-600">Pilih unit, lalu ketik minimal 2 karakter.</p> : results.length === 0 ? <p className="p-3 text-sm text-slate-600">Pegawai aktif tidak ditemukan di unit terpilih.</p> : results.map((person) => <div key={person.id} className="flex items-center justify-between gap-3 border-b border-line p-3 last:border-0"><div className="min-w-0"><p className="truncate text-sm font-medium">{person.nama_lengkap}</p><p className="truncate text-xs text-slate-600">{person.email || person.no_hp || 'Belum ada kontak'}</p></div><button type="button" disabled={data.pegawai_ids.includes(person.id)} onClick={() => addRecipient(person)} className="min-h-9 shrink-0 rounded-md border border-line px-3 text-sm font-semibold hover:bg-slate-50 disabled:cursor-default disabled:text-slate-500">{data.pegawai_ids.includes(person.id) ? 'Dipilih' : 'Pilih'}</button></div>)}</div>
                                    {data.pegawai_ids.length > 0 && <div className="space-y-1"><p className="text-xs font-semibold text-slate-700">Dipilih: {data.pegawai_ids.length}</p>{selectedPeople.filter((person) => data.pegawai_ids.includes(person.id)).map((person) => <div key={person.id} className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2 text-sm"><span className="truncate">{person.nama_lengkap}</span><button type="button" onClick={() => removeRecipient(person.id)} aria-label={`Hapus ${person.nama_lengkap}`} className="min-h-8 min-w-8 rounded text-slate-700 hover:bg-slate-200">×</button></div>)}</div>}
                                </div>}
                        </div>}
                        <label className="block text-sm font-semibold">Lampiran<span className="ml-2 font-normal text-slate-600">hingga 3 gambar atau PDF, maks. 5 MB per file</span><span className="mt-2 flex min-h-12 items-center gap-2 rounded-lg border border-dashed border-slate-400 px-3 text-sm font-normal"><Paperclip className="h-4 w-4" /><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple onChange={(event) => { setData('attachments', Array.from(event.target.files || [])); setPreview(null); }} className="min-w-0 flex-1" /></span></label>
                        {data.attachments.length > 0 && <ul className="-mt-3 space-y-1 text-xs text-slate-700">{data.attachments.map((file, index) => <li key={`${file.name}-${file.size}`} className="flex items-center gap-2"><FileText className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</span><button type="button" onClick={() => removeAttachment(index)} aria-label={`Hapus lampiran ${file.name}`} className="min-h-9 min-w-9 rounded text-red-800 hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><X className="mx-auto h-4 w-4" /></button></li>)}</ul>}
                    </div>
                    <aside className="h-fit rounded-lg bg-slate-50 p-4"><h4 className="text-sm font-semibold">Sebelum dikirim</h4><ul className="mt-3 space-y-3 text-sm text-slate-700"><li className="flex gap-2"><Users className="h-4 w-4 shrink-0 text-slate-500" />{data.target_all ? 'Pegawai aktif dalam unit terpilih' : `${data.pegawai_ids.length} pegawai dipilih`}</li>{data.send_email && <li className="flex gap-2"><Mail className="h-4 w-4 shrink-0 text-slate-500" />Email dikirim langsung</li>}{data.send_whatsapp && <li className="flex gap-2"><MessageCircle className="h-4 w-4 shrink-0 text-slate-500" />WhatsApp antre sesuai interval gateway</li>}<li className="flex gap-2"><Paperclip className="h-4 w-4 shrink-0 text-slate-500" />Lampiran dikirim privat</li></ul><button type="submit" disabled={busy || processing} className="mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 font-semibold text-white hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"><Send className="h-4 w-4" />{busy ? 'Memeriksa penerima…' : 'Pratinjau penerima'}</button></aside>
                </div>
            </form>
            {consentPerson && <section className="rounded-xl border border-line bg-white p-4"><h3 className="font-semibold">Catat persetujuan WhatsApp: {consentPerson.nama_lengkap}</h3><p className="mt-1 text-sm text-slate-700">Isi sumber persetujuan yang sudah diberikan pegawai.</p><label className="mt-3 block text-sm font-medium">Sumber persetujuan<input value={consentSource} onChange={(event) => setConsentSource(event.target.value)} maxLength={255} className="mt-1 min-h-11 w-full rounded-lg border border-line px-3" placeholder="Contoh: formulir tertulis, 30 November 2026" /></label><div className="mt-3 flex gap-2"><button type="button" disabled={!consentSource.trim()} className="min-h-10 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-50" onClick={() => router.post(route('pegawai-messages.consent', consentPerson.id), { consent: true, source: consentSource }, { onSuccess: () => { setConsentPerson(null); setConsentSource(''); setPreview(null); } })}>Simpan persetujuan</button><button type="button" className="min-h-10 rounded-lg px-4" onClick={() => setConsentPerson(null)}>Batal</button></div></section>}
            {preview && <section className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-6" aria-live="polite"><div><h3 className="font-semibold">Periksa penerima</h3><p className="mt-1 text-sm text-slate-700">Ditemukan {preview.pegawai} pegawai aktif dalam cakupan ini.</p></div>{(data.body.includes('{nama-pegawai}') || data.body.includes('{unit-masing-masing}')) ? <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950"><p className="font-semibold">Contoh hasil personalisasi</p><p className="mt-2 whitespace-pre-wrap">{data.body.replaceAll('{nama-pegawai}', data.target_all ? 'Nama pegawai' : selectedPeople.find((person) => data.pegawai_ids.includes(person.id))?.nama_lengkap || 'Nama pegawai').replaceAll('{unit-masing-masing}', units.find((unit) => data.unit_ids.includes(unit.id))?.nama || 'Unit terpilih')}{data.signature ? `\n\n${data.signature}` : ''}</p></div> : null}<div className="grid gap-3 sm:grid-cols-2">{data.send_email && <div className="rounded-lg border border-line p-4"><p className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" />Email</p><p className="mt-2 text-2xl font-semibold">{preview.email}</p><p className="text-sm text-slate-600">siap dikirim · {preview.email_dilewati} dilewati</p>{preview.email_dilewati_sample?.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Lihat alasan penerima dilewati</summary><ul className="mt-2 space-y-1 text-slate-700">{preview.email_dilewati_sample.map((item, index) => <li key={`${item.nama}-${index}`}><strong>{item.nama}:</strong> {item.alasan}</li>)}</ul>{preview.email_sisa_sample > 0 && <p className="mt-1 text-xs">dan {preview.email_sisa_sample} lainnya.</p>}</details>}</div>}{data.send_whatsapp && <div className="rounded-lg border border-line p-4"><p className="flex items-center gap-2 text-sm font-semibold"><MessageCircle className="h-4 w-4" />WhatsApp</p><p className="mt-2 text-2xl font-semibold">{preview.whatsapp}</p><p className="text-sm text-slate-600">siap masuk antrean · {preview.whatsapp_dilewati} dilewati</p>{preview.whatsapp_dilewati_sample?.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Lihat alasan penerima dilewati</summary><ul className="mt-2 space-y-1 text-slate-700">{preview.whatsapp_dilewati_sample.map((item, index) => <li key={`${item.nama}-${index}`}><strong>{item.nama}:</strong> {item.alasan}</li>)}</ul>{preview.whatsapp_sisa_sample > 0 && <p className="mt-1 text-xs">dan {preview.whatsapp_sisa_sample} lainnya.</p>}</details>}</div>}</div><div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-slate-700">Pengiriman email berjalan langsung. WhatsApp diproses antrean gateway sesuai interval.</p><div className="flex gap-2"><button type="button" onClick={() => setPreview(null)} className="min-h-11 rounded-lg border border-line px-4 font-semibold">Kembali edit</button><button type="button" onClick={send} disabled={processing || preview.email + preview.whatsapp === 0} className="min-h-11 rounded-lg bg-primary px-5 font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:bg-slate-400">{processing ? 'Mengirim…' : `Kirim ke ${preview.email + preview.whatsapp} tujuan`}</button></div></div>{preview.email + preview.whatsapp === 0 && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Tidak ada tujuan yang siap menerima. Periksa alasan yang dilewati, alamat email, nomor WhatsApp, dan persetujuan.</p>}</section>}
            <section className="space-y-3"><div><h3 className="font-semibold">Riwayat pengiriman</h3><p className="text-sm text-slate-600">Status tiap pesan dan kanal penerima.</p></div>{messages.data.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center"><Mail className="mx-auto h-8 w-8 text-slate-500" /><p className="mt-2 font-medium">Belum ada pesan</p><p className="mt-1 text-sm text-slate-600">Pesan yang dikirim akan muncul di sini beserta statusnya.</p></div> : messages.data.map((message) => <article key={message.id} className="rounded-xl border border-line bg-white p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h4 className="break-words font-semibold">{message.subject || message.body.slice(0, 90)}</h4><p className="mt-1 text-xs text-slate-600">{message.creator?.name} · {new Date(message.created_at).toLocaleString('id-ID')}</p></div><button type="button" aria-expanded={detailMessageId === message.id} className="min-h-10 shrink-0 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" onClick={() => { if (detailMessageId === message.id) { setDetail(null); setDetailMessageId(null); } else { openDetail(message); } }}>{detailMessageId === message.id ? 'Tutup rincian' : 'Lihat rincian'}</button></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm"><span className="text-emerald-800">Terkirim {message.sent_count}</span><span className="text-red-800">Gagal {message.failed_count}</span><span className="text-amber-900">Menunggu {message.pending_count}</span></div>{message.pending_count > 0 && <p className="mt-2 flex gap-2 text-sm text-amber-900"><Clock3 className="h-4 w-4 shrink-0" />WhatsApp menunggu antrean gateway. Pastikan worker WhatsApp aktif.</p>}{message.failed_count > 0 && <p className="mt-2 flex gap-2 text-sm text-red-800"><AlertCircle className="h-4 w-4 shrink-0" />Ada tujuan gagal. Buka rincian untuk melihat penyebab dan langkah perbaikan.</p>}{detailMessageId === message.id && <div className="mt-4 border-t border-line pt-4" aria-live="polite">{detailLoading ? <p className="rounded-lg bg-slate-50 p-4 text-sm">Memuat rincian…</p> : detail ? <><div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h5 className="font-semibold">Tujuan pengiriman</h5><span className="text-sm text-slate-600">{detail.total} tujuan · halaman {detail.current_page}/{detail.last_page}</span></div><div className="space-y-3">{detail.data.map((item) => <div key={item.id} className="rounded-lg border border-line p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{item.pegawai?.nama_lengkap || 'Pegawai'}</p><p className="break-all text-sm text-slate-700">{item.channel === 'email' ? 'Email' : 'WhatsApp'} · {item.destination || 'tujuan kosong'}</p></div><Status value={item.status} /></div>{item.error && <div className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-900"><p className="font-semibold">Keterangan</p><p className="mt-1">{humanError(item)}</p>{item.status === 'failed' && item.channel === 'email' && <button type="button" className="mt-2 min-h-9 rounded-md border border-red-300 px-3 font-semibold hover:bg-red-100" onClick={() => router.post(route('pegawai-messages.retry', item.id), {}, { onSuccess: () => openDetail(message, detail.current_page) })}>Coba kirim email lagi</button>}</div>}{item.status === 'queued' && <p className="mt-2 text-sm text-blue-900">Gateway menerima pesan untuk antrean. Status akhir belum tersedia.</p>}{item.status === 'unknown' && <p className="mt-2 text-sm text-amber-900">Hasil belum pasti. Periksa gateway sebelum mencoba ulang.</p>}</div>)}</div><div className="mt-3 flex items-center justify-between"><button type="button" disabled={!detail.prev_page_url} onClick={() => openDetail(message, detail.current_page - 1)} className="min-h-10 rounded border border-line px-3 text-sm font-semibold disabled:opacity-40">Sebelumnya</button><span className="text-sm text-slate-600">{detail.current_page}/{detail.last_page}</span><button type="button" disabled={!detail.next_page_url} onClick={() => openDetail(message, detail.current_page + 1)} className="min-h-10 rounded border border-line px-3 text-sm font-semibold disabled:opacity-40">Berikutnya</button></div></> : <p className="text-sm text-slate-700">Rincian belum tersedia.</p>}</div>}</article>)}</section>
        </div>
    </AdminShell>;
}
