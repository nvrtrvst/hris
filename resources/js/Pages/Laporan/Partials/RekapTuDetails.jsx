import { useMemo } from 'react';
import AttendanceFormula from './AttendanceFormula';
import TeachingCalculation from './TeachingCalculation';

const number = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const dateLabel = (date) => new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const cell = 'px-3 py-3 text-left align-top';
const empty = 'Tidak ada jadwal';
const seconds = (time) => {
    const parts = String(time || '0:0:0').split(':').map(Number);
    return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
};

function DayEvidence({ day }) {
    if (!day) return <p>Rincian tanggal belum tersedia.</p>;
    return <div className="space-y-1 py-2 text-sm">
        <p>{day.status_label}</p>
        <p>Absen masuk kantor: {day.masuk || 'Belum tercatat'}. Absen pulang: {day.pulang || (day.belum_pulang ? 'Belum tercatat' : 'Tidak ada catatan pulang')}.</p>
        <p className="text-text-secondary">Catatan kantor: {day.status_kantor}. Absen mengajar dan pengawasan ditampilkan di bagiannya masing-masing.</p>
    </div>;
}

function AttendanceDates({ person }) {
    const days = useMemo(() => new Map(person.detail.map((day) => [day.tanggal, day])), [person.detail]);
    const categories = [
        ['hadir', 'Hadir tepat waktu'], ['telat', 'Terlambat'], ['sakit', 'Sakit'],
        ['izin', 'Izin'], ['cuti', 'Cuti'], ['alpa', 'Belum ada absen masuk'], ['belum_pulang', 'Tidak absen pulang'],
    ];
    return <section aria-labelledby={`attendance-${person.id}`}>
        <h3 id={`attendance-${person.id}`} className="text-base font-bold">Kehadiran harian</h3>
        <p className="my-2 text-sm">Hadir {person.hadir + person.telat} dari {person.hari_kerja} hari kerja. Klik tanggal untuk melihat catatannya.</p>
        <div className="divide-y divide-border rounded-lg border border-border bg-white">
            {categories.map(([key, label]) => {
                const dates = person.tanggal_kehadiran[key] || [];
                const renderDate = (date) => <details key={date} className="py-1"><summary className="cursor-pointer text-primary">{dateLabel(date)}</summary><DayEvidence day={days.get(date)} /></details>;
                return <div key={key} className="grid gap-2 p-3 md:grid-cols-[14rem_1fr]">
                    <p className="text-sm font-semibold">{label}: {dates.length ? `${dates.length} hari` : 'Tidak ada'}</p>
                    <div className="text-sm">{dates.slice(0, 3).map(renderDate)}{dates.length > 3 && <details><summary className="cursor-pointer py-2 font-semibold text-primary">Lihat {dates.length - 3} tanggal lainnya</summary>{dates.slice(3).map(renderDate)}</details>}</div>
                </div>;
            })}
        </div>
        <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold text-primary">Nilai kehadiran sesuai aturan unit: {person.persen}%</summary><p className="my-2">Nilai ini dapat memasukkan sakit, izin, dan cuti sesuai aturan unit. Jumlah hari hadir tetap ditampilkan terpisah.</p><AttendanceFormula person={person} /></details>
    </section>;
}

function Teaching({ person }) {
    return <section aria-labelledby={`teaching-${person.id}`}>
        <h3 id={`teaching-${person.id}`} className="text-base font-bold">Mengajar per mata pelajaran dan kelas</h3>
        <p className="my-2 text-sm">JP adalah jam pelajaran.{person.pelajaran[0]?.sessions[0] && ` Di unit ini, 1 JP = ${person.pelajaran[0].sessions[0].durasi_jp} menit.`} Hadir mencakup absen tepat waktu dan terlambat.</p>
        {!person.pelajaran.length && <p className="text-sm">{empty} mengajar pada periode ini.</p>}
        <div className="space-y-3">{person.pelajaran.map((group) => <details key={group.key} className="rounded-lg border border-border bg-white">
            <summary className="cursor-pointer p-3"><span className="font-semibold">{group.mata_pelajaran} · {group.kelas}</span><span className="ml-3 text-sm">Hadir {number(group.hadir_jp)} dari {number(group.jadwal_jp)} JP</span><span className="ml-3 text-sm text-primary">Lihat tanggal</span></summary>
            <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm">
                <thead className="bg-surface"><tr>{['Hari dan tanggal', 'Jadwal mengajar', 'Absen mengajar', 'Keterangan'].map((label) => <th key={label} scope="col" className={cell}>{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">{group.sessions.map((slot) => {
                    const delay = slot.presensi_masuk ? Math.max(0, seconds(slot.presensi_masuk) - seconds(slot.jadwal_mulai)) : 0;
                    const message = slot.hadir_jp > 0 ? (delay ? `Absen terlambat ${Math.floor(delay / 60)} menit ${delay % 60} detik` : 'Hadir tepat waktu')
                        : (slot.izin_disetujui ? ({ sakit: 'Sakit disetujui', izin: 'Izin disetujui', cuti: 'Cuti disetujui' }[slot.izin_disetujui]) : ({ sakit: 'Sakit tercatat', izin: 'Izin tercatat', cuti: 'Cuti tercatat', alpa: 'Alpa tercatat; tidak dihitung hadir' }[slot.status_sumber] || 'Belum ada absen mengajar'));
                    return <tr key={`${slot.tanggal}-${slot.jadwal_id}`}>
                        <td className={cell}>{dateLabel(slot.tanggal)}</td><td className={cell}>{slot.jadwal_mulai}–{slot.jadwal_selesai}<span className="block">{number(slot.planned_jp)} JP</span></td>
                        <td className={cell}>{slot.presensi_masuk || 'Tidak tercatat'}</td><td className={cell}><p>{message}</p>{slot.sumber_absen && <p className="mt-1 text-xs text-text-secondary">Catatan absen: {slot.sumber_absen}</p>}{slot.perlu_periksa && <p className="mt-1 font-semibold text-warning">Perlu dicek: waktu absen tidak sesuai status.</p>}</td>
                    </tr>;
                })}</tbody>
            </table></div>
            <div className="border-t border-border p-3"><TeachingCalculation sessions={group.sessions} /></div>
        </details>)}</div>
        {person.pelajaran.length > 0 && <p className="mt-3 text-sm font-semibold">Total: hadir {number(person.summary.jp_hadir)} dari {number(person.summary.jp_terjadwal)} JP.</p>}
    </section>;
}

function Duties({ person }) {
    const exams = person.detail.flatMap((day) => day.pengawasan.map((task) => ({ ...task, tanggal: day.tanggal })));
    const pickets = person.detail.flatMap((day) => day.piket.map((task) => ({ ...task, tanggal: day.tanggal })));
    return <>
        <section><h3 className="text-base font-bold">Pengawasan ujian</h3>
            <p className="my-2 text-sm">{exams.length ? `Hadir ${person.summary.pengawasan_hadir} dari ${exams.length} sesi.` : empty}</p>
            {exams.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface"><tr>{['Hari dan tanggal', 'Ujian dan ruang', 'Jadwal', 'Absen', 'Keterangan'].map((label) => <th scope="col" key={label} className={cell}>{label}</th>)}</tr></thead><tbody>{exams.map((task, index) => <tr key={index} className="border-b border-border"><td className={cell}>{dateLabel(task.tanggal)}</td><td className={cell}>{task.kegiatan} · {task.label}</td><td className={cell}>{task.mulai}–{task.selesai}</td><td className={cell}>{task.masuk || 'Tidak tercatat'}</td><td className={cell}>{task.status}</td></tr>)}</tbody></table></div>}
        </section>
        <section><h3 className="text-base font-bold">Piket</h3>
            <p className="my-2 text-sm">{pickets.length ? `Hadir ${person.summary.piket_hadir} dari ${pickets.length} jadwal piket.` : empty}</p>
            <p className="mb-2 text-sm">Kehadiran petugas dan laporan yang dikirim dicatat terpisah. Absen kantor dapat menjadi bukti kehadiran piket sesuai aturan unit.</p>
            {pickets.map((task, index) => {
                const reports = person.laporan_piket.filter((report) => report.tanggal === task.tanggal && ((task.sesi_id && report.sesi_id === task.sesi_id) || (task.jadwal_id && report.jadwal_id === task.jadwal_id)));
                return <div key={index} className="border-b border-border py-3 text-sm"><p className="font-semibold">{dateLabel(task.tanggal)} · {task.label}</p><p>Jadwal {task.jadwal_mulai}–{task.jadwal_selesai}. {['ok', 'telat'].includes(task.state) ? 'Ada bukti kehadiran.' : 'Belum ada bukti kehadiran piket.'}</p>{task.catatan && <p>{task.catatan}</p>}<p>{reports.some((report) => report.terkirim) ? 'Laporan sudah dikirim.' : 'Belum ada laporan terkirim yang terhubung ke jadwal ini.'}</p></div>;
            })}
            <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold text-primary">Daftar laporan piket: {person.laporan_piket.filter((report) => report.terkirim).length} terkirim</summary>
                {!person.laporan_piket.length && <p className="py-2">Belum ada laporan piket pada periode ini.</p>}
                {person.laporan_piket.map((report) => <p key={report.id} className="border-b border-border py-2">{dateLabel(report.tanggal)} · {report.area || 'Piket'} · {report.terkirim ? `Sudah dikirim${report.waktu_kirim ? ` pukul ${report.waktu_kirim}` : ''}` : 'Belum dikirim'}</p>)}
            </details>
        </section>
    </>;
}

export default function RekapTuDetails({ person }) {
    return <div className="space-y-6 p-2 text-text-primary sm:p-4"><p className="text-sm font-semibold">Rincian {person.nama}</p><AttendanceDates person={person} /><Teaching person={person} /><Duties person={person} /></div>;
}
