<?php

namespace App\Exports;

use Carbon\Carbon;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\WithCustomStartCell;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMultipleSheets;
use Maatwebsite\Excel\Concerns\WithTitle;

class RekapTuExport implements WithMultipleSheets
{
    public function __construct(private readonly array $employees, private readonly array $context = []) {}

    public function sheets(): array
    {
        $attendance = array_map(fn ($employee) => [
            $employee['nama'], $employee['hari_kerja'], $employee['hadir'], $employee['telat'],
            $employee['sakit'], $employee['izin'], $employee['cuti'], $employee['alpa'],
            $employee['persen'], $employee['summary']['belum_pulang'],
        ], $this->employees);
        $teaching = [];
        $attendanceDates = [];
        $exams = [];
        $pickets = [];
        $reports = [];
        foreach ($this->employees as $employee) {
            foreach ($employee['pelajaran'] as $group) {
                $teaching[] = [$employee['nama'], $group['mata_pelajaran'], $group['kelas'], round($group['jadwal_jp'], 2), round($group['hadir_jp'], 2)];
            }
            foreach (['hadir' => 'Hadir tepat waktu', 'telat' => 'Terlambat', 'sakit' => 'Sakit', 'izin' => 'Izin', 'cuti' => 'Cuti', 'alpa' => 'Belum ada absen masuk', 'belum_pulang' => 'Tidak absen pulang'] as $key => $label) {
                foreach ($employee['tanggal_kehadiran'][$key] as $date) {
                    $attendanceDates[] = [$employee['nama'], $label, Carbon::parse($date)->locale('id')->translatedFormat('l, d F Y')];
                }
            }
            foreach ($employee['detail'] as $day) {
                foreach ($day['pengawasan'] as $task) {
                    $exams[] = [$employee['nama'], $day['tanggal'], $day['hari'], $task['kegiatan'], $task['label'], $task['mulai'], $task['selesai'], $task['masuk'] ?: 'Tidak tercatat', $task['status']];
                }
                foreach ($day['piket'] as $task) {
                    $linked = collect($employee['laporan_piket'])->filter(fn ($report) => $report['tanggal'] === $day['tanggal'] && ((! empty($task['sesi_id']) && $report['sesi_id'] === $task['sesi_id']) || (! empty($task['jadwal_id']) && $report['jadwal_id'] === $task['jadwal_id'])));
                    $pickets[] = [$employee['nama'], $day['tanggal'], $day['hari'], $task['label'], $task['jadwal_mulai'], $task['jadwal_selesai'], in_array($task['state'], ['ok', 'telat'], true) ? 'Ada bukti kehadiran' : 'Belum ada bukti kehadiran piket', $linked->contains('terkirim', true) ? 'Sudah dikirim' : 'Belum ada laporan terkirim yang terhubung'];
                }
            }
            foreach ($employee['laporan_piket'] as $report) {
                $reports[] = [$employee['nama'], $report['tanggal'], $report['area'] ?: 'Piket', $report['terkirim'] ? 'Sudah dikirim' : 'Belum dikirim', $report['waktu_kirim'] ?: '-'];
            }
        }
        $duties = array_map(fn ($employee) => [
            $employee['nama'],
            $employee['summary']['pengawasan_terjadwal'], $employee['summary']['pengawasan_hadir'],
            $employee['summary']['piket_terjadwal'], $employee['summary']['piket_hadir'],
        ], $this->employees);
        $summary = array_map(fn ($employee) => [
            $employee['nama'],
            ($employee['hadir'] + $employee['telat']).' dari '.$employee['hari_kerja'].' hari kerja; '.$employee['telat'].' hari terlambat',
            'Sakit '.$employee['sakit'].' hari; izin '.$employee['izin'].' hari; cuti '.$employee['cuti'].' hari; tanpa kehadiran '.$employee['alpa'].' hari',
            $employee['summary']['belum_pulang'].' hari tanpa presensi pulang',
            'Hadir '.round($employee['summary']['jp_hadir'], 2).' dari '.round($employee['summary']['jp_terjadwal'], 2).' JP',
            $employee['summary']['pengawasan_terjadwal'] ? 'Hadir '.$employee['summary']['pengawasan_hadir'].' dari '.$employee['summary']['pengawasan_terjadwal'].' sesi' : 'Tidak ada jadwal',
            $employee['summary']['piket_terjadwal'] ? 'Hadir '.$employee['summary']['piket_hadir'].' dari '.$employee['summary']['piket_terjadwal'].' sesi' : 'Tidak ada jadwal',
        ], $this->employees);
        $detail = [];
        foreach ($this->employees as $employee) {
            foreach ($employee['detail'] as $day) {
                $detail[] = [
                    $employee['nama'], $day['tanggal'], $day['hari'], $day['status_label'],
                    $day['masuk'] ?: '-', $day['belum_pulang'] ? 'Belum presensi pulang' : ($day['pulang'] ?: '-'),
                    collect($day['mengajar'])->sum('planned_jp'), collect($day['mengajar'])->sum('masuk_jp'),
                    count($day['pengawasan']), count(array_filter($day['pengawasan'], fn ($item) => $item['status'] === 'Hadir')),
                    count($day['piket']), count(array_filter($day['piket'], fn ($item) => in_array($item['state'], ['ok', 'telat'], true))),
                ];
            }
        }

        $sessions = [];
        $formulas = [];
        foreach ($this->employees as $employee) {
            $bobot = $employee['rumus']['bobot'];
            $formulas[] = [$employee['nama'], $employee['rumus']['hari_berbobot'], $employee['hari_kerja'], $employee['persen'], $bobot['sakit_surat'], $bobot['sakit_tanpa_surat'], $bobot['izin'], $bobot['cuti']];
            foreach ($employee['detail'] as $day) {
                foreach ($day['mengajar'] as $slot) {
                    $sessions[] = [$employee['nama'], $day['tanggal'], $day['hari'], $slot['mata_pelajaran'], $slot['kelas'], $slot['jadwal_mulai'], $slot['jadwal_selesai'], $slot['presensi_masuk'] ?: 'Tidak tercatat', $slot['izin_disetujui'] ? ucfirst($slot['izin_disetujui']).' disetujui' : ($slot['status_sumber'] ?: 'Belum ada absen mengajar'), $slot['durasi_jp'], $slot['hadir_jp'], round($slot['masuk_min'], 4), round($slot['masuk_jp'], 4), $slot['perlu_periksa'] ? 'Perlu dicek: waktu absen tidak sesuai status' : '-', $slot['sumber_absen'] ?: '-'];
                }
            }
        }

        return [
            new RekapTuSheet('Petunjuk', ['Keterangan', 'Nilai'], [
                ['Unit', $this->context['unit'] ?? '-'],
                ['Periode', ($this->context['start_date'] ?? '-').' s/d '.($this->context['end_date'] ?? '-')],
                ['Dibuat', now()->format('d-m-Y H:i:s')],
                ['JP dihadiri', 'Bobot JP jadwal dengan presensi hadir/telat dan jam masuk terisi.'],
                ['Durasi diperhitungkan', 'Menit dari presensi masuk sampai jadwal selesai, dibatasi durasi jadwal, dibagi menit per JP unit. Detik disertakan.'],
                ['Kehadiran berbobot', 'Jumlah hari berbobot dibagi hari kerja, dikali 100; dibulatkan dan dibatasi 100%. Tanpa hari kerja: 0%.'],
                ['Tidak presensi pulang', 'Hanya hari dengan presensi masuk kantor hadir/telat yang sah; tidak mengurangi persentase.'],
                ['Piket hadir', 'Presensi tugas atau presensi kantor hadir/telat sesuai aturan laporan piket; bukan bukti laporan piket telah dikirim.'],
            ], $this->context),
            new RekapTuSheet('Ringkasan Pegawai', ['Pegawai', 'Kehadiran', 'Ketidakhadiran', 'Presensi Pulang', 'Mengajar', 'Pengawasan Ujian', 'Piket'], $summary, $this->context),
            new RekapTuSheet('Kehadiran Harian', ['Pegawai', 'Hari Kerja', 'Hadir Tepat Waktu (Hari)', 'Hadir Terlambat (Hari)', 'Sakit (Hari)', 'Izin (Hari)', 'Cuti (Hari)', 'Tanpa Kehadiran (Hari)', 'Nilai Kehadiran Sesuai Aturan Unit (%)', 'Tanpa Presensi Pulang (Hari)'], $attendance, $this->context),
            new RekapTuSheet('Mengajar per Pelajaran', ['Pegawai', 'Mata Pelajaran', 'Kelas', 'Jadwal (JP)', 'Hadir (JP)'], $teaching, $this->context),
            new RekapTuSheet('Tanggal Kehadiran', ['Pegawai', 'Keterangan', 'Hari dan Tanggal'], $attendanceDates, $this->context),
            new RekapTuSheet('Pengawasan Ujian', ['Pegawai', 'Tanggal', 'Hari', 'Ujian', 'Ruang', 'Mulai', 'Selesai', 'Absen', 'Keterangan'], $exams, $this->context),
            new RekapTuSheet('Kehadiran Piket', ['Pegawai', 'Tanggal', 'Hari', 'Piket', 'Mulai', 'Selesai', 'Kehadiran', 'Laporan'], $pickets, $this->context),
            new RekapTuSheet('Laporan Piket', ['Pegawai', 'Tanggal', 'Area', 'Laporan', 'Jam Kirim'], $reports, $this->context),
            new RekapTuSheet('Pengawasan dan Piket', ['Pegawai', 'Jadwal Pengawasan (Sesi)', 'Hadir Pengawasan (Sesi)', 'Jadwal Piket (Sesi)', 'Hadir Piket (Sesi)'], $duties, $this->context),
            new RekapTuSheet('Perhitungan Mengajar', ['Pegawai', 'Tanggal', 'Hari', 'Mata Pelajaran', 'Kelas', 'Mulai Jadwal', 'Selesai Jadwal', 'Absen Mengajar', 'Status Tercatat', 'Menit per JP', 'Hadir (JP)', 'Waktu Mengajar (Menit)', 'Waktu Mengajar Setelah Pengurangan (JP)', 'Perlu Dicek', 'Catatan Absen'], $sessions, $this->context),
            new RekapTuSheet('Rumus Kehadiran', ['Pegawai', 'Hari Berbobot', 'Hari Kerja', 'Persen Kehadiran', 'Bobot Sakit Lengkap', 'Bobot Sakit Belum Lengkap', 'Bobot Izin', 'Bobot Cuti'], $formulas, $this->context),
            new RekapTuSheet('Rincian Harian', ['Pegawai', 'Tanggal', 'Hari', 'Status', 'Masuk', 'Pulang', 'JP Terjadwal', 'JP Tercatat', 'Pengawasan Terjadwal', 'Pengawasan Hadir', 'Piket Terjadwal', 'Piket Hadir'], $detail, $this->context),
        ];
    }
}

class RekapTuSheet implements FromArray, WithCustomStartCell, WithEvents, WithHeadings, WithTitle
{
    use FormulaEscapable;
    use HasLaporanLetterhead;

    public function __construct(private readonly string $title, private readonly array $headings, private readonly array $rows, array $context = [])
    {
        $kop = $context['kop'] ?? [];
        $meta = 'Periode: '.($context['start_date'] ?? '-').' s/d '.($context['end_date'] ?? '-').' | Unit: '.($context['unit'] ?? '');
        $this->setLaporanLetterhead($kop, 'REKAP KERJA PEGAWAI - '.$title, $meta);
    }

    public function title(): string
    {
        return $this->title;
    }

    public function headings(): array
    {
        return $this->headings;
    }

    public function array(): array
    {
        return array_map(fn ($row) => array_map([self::class, 'escapeFormula'], $row), $this->rows);
    }
}
