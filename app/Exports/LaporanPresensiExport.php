<?php

namespace App\Exports;

use App\Models\Presensi;
use App\Models\UnitSekolah;
use App\Services\LaporanPdfService;
use Carbon\Carbon;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithCustomStartCell;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;
use Maatwebsite\Excel\Events\AfterSheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Color;
use PhpOffice\PhpSpreadsheet\Style\Fill;

class LaporanPresensiExport implements FromCollection, ShouldAutoSize, WithCustomStartCell, WithEvents, WithHeadings, WithMapping
{
    use FormulaEscapable;

    protected $start_date;

    protected $end_date;

    protected $unit_id;

    protected $jenis;

    protected $tipe;

    protected $search;

    protected $status;

    protected $jadwalJenis;

    protected $pegawai_id;

    public function __construct($start_date, $end_date, $unit_id = null, $jenis = null, $tipe = null, $search = null, $status = null, $jadwalJenis = null, $pegawai_id = null)
    {
        $this->start_date = $start_date;
        $this->end_date = $end_date;
        $this->unit_id = $unit_id;
        $this->jenis = $jenis;
        $this->tipe = $tipe;
        $this->search = $search;
        $this->status = $status;
        $this->jadwalJenis = $jadwalJenis;
        $this->pegawai_id = $pegawai_id;
    }

    public function collection()
    {
        // Eager-load jabatans + jadwal.mapel untuk kolom Jenis & Tipe (hindari N+1 di map()).
        $query = Presensi::with(['pegawai.jabatans', 'unitSekolah', 'jadwal.pegawaiMapel.mataPelajaran'])
            ->whereBetween('tanggal', [$this->start_date, $this->end_date]);

        if ($this->pegawai_id) {
            $query->where('pegawai_id', $this->pegawai_id);
        }

        if ($this->unit_id) {
            $query->where('unit_sekolah_id', $this->unit_id);
        }

        $this->applyJenisFilter($query);
        $this->applyTipeFilter($query);

        if ($this->jadwalJenis !== null && $this->jadwalJenis !== '') {
            $jenisJadwal = $this->jadwalJenis;
            $query->whereHas('jadwal', fn ($q) => $q->where('jenis_jadwal', $jenisJadwal));
        }

        if ($this->status !== null && $this->status !== '') {
            $query->where('status', $this->status);
        }

        if ($this->search !== null && $this->search !== '') {
            $query->whereHas('pegawai', fn ($q) => $q->where('nama_lengkap', 'like', '%'.$this->search.'%'));
        }

        $rows = $query->orderBy('tanggal', 'asc')
            ->orderByRaw('LOWER(nama_lengkap) asc')
            ->join('pegawai', 'pegawai.id', '=', 'presensi.pegawai_id')
            ->get([
                // Kolom eksplisit (prefixed — ada join pegawai): hindari transfer
                // blob JSON (motion/trajectory/exif) yang tak dipakai export.
                // Tanpa `id`: duplikat dari 2 tabel, `$p->id` = pegawai.id (PDO last-wins).
                'presensi.pegawai_id', 'presensi.unit_sekolah_id', 'presensi.jadwal_id',
                'presensi.tanggal', 'presensi.jam_masuk', 'presensi.jam_keluar',
                'presensi.status', 'presensi.tipe_presensi', 'presensi.is_lembur',
                'presensi.is_tugas_luar', 'presensi.keterangan',
            ]);

        // Mode kantor: 1 baris per pegawai per tanggal — utk hari ber-jadwal
        // dengan alpa, tampilkan ketidakhadiran harian (finalize-alpa membuatnya
        // per JP). Bila ada baris non-alpa di tanggal sama, baris itulah yang
        // menang (kehadiran harian > alpa per JP).
        if ($this->tipe === 'kantor') {
            $rows = $rows
                ->groupBy(fn ($p) => $p->pegawai_id.'|'.$p->tanggal->format('Y-m-d'))
                ->map(fn ($group) => $group->firstWhere('status', '!=', 'alpa') ?? $group->first())
                ->values();
        }

        return $rows;
    }

    /** Ambil pratinjau terbatas; total dan ringkasan dihitung oleh database. */
    public function previewData(int $limit = 500): array
    {
        if ($this->tipe === 'kantor') {
            $rows = $this->collection();

            return ['data' => $rows->take($limit), 'total' => $rows->count(), 'counts' => $rows->countBy('status')];
        }

        $query = Presensi::query()->whereBetween('tanggal', [$this->start_date, $this->end_date]);
        if ($this->pegawai_id) {
            $query->where('pegawai_id', $this->pegawai_id);
        }
        if ($this->unit_id) {
            $query->where('unit_sekolah_id', $this->unit_id);
        }
        $this->applyJenisFilter($query);
        $this->applyTipeFilter($query);
        if ($this->jadwalJenis !== null && $this->jadwalJenis !== '') {
            $query->whereHas('jadwal', fn ($q) => $q->where('jenis_jadwal', $this->jadwalJenis));
        }
        if ($this->status !== null && $this->status !== '') {
            $query->where('status', $this->status);
        }
        if ($this->search !== null && $this->search !== '') {
            $query->whereHas('pegawai', fn ($q) => $q->where('nama_lengkap', 'like', '%'.$this->search.'%'));
        }

        $total = (clone $query)->count();
        $counts = (clone $query)->selectRaw('status, COUNT(*) as aggregate')->groupBy('status')->pluck('aggregate', 'status');
        $rows = (clone $query)->orderBy('tanggal', 'asc')
            ->join('pegawai', 'pegawai.id', '=', 'presensi.pegawai_id')
            ->orderByRaw('LOWER(nama_lengkap) asc')
            ->limit($limit)
            ->with(['pegawai.jabatans', 'unitSekolah', 'jadwal.pegawaiMapel.mataPelajaran'])
            ->get([
                'presensi.pegawai_id', 'presensi.unit_sekolah_id', 'presensi.jadwal_id',
                'presensi.tanggal', 'presensi.jam_masuk', 'presensi.jam_keluar',
                'presensi.status', 'presensi.tipe_presensi', 'presensi.is_lembur',
                'presensi.is_tugas_luar', 'presensi.keterangan',
            ]);

        return ['data' => $rows, 'total' => $total, 'counts' => $counts];
    }

    /**
     * Filter tipe presensi: kantor = kehadiran harian (tanpa jadwal —
     * termasuk row izin/cuti/sakit, termasuk legacy yang tipe_presensi-nya
     * salah 'mengajar' dari default kolom lama), mengajar = presensi per JP.
     * Null = semua.
     */
    protected function applyTipeFilter($query): void
    {
        if ($this->tipe === 'kantor') {
            // Kantor = kehadiran harian: baris tanpa jadwal ATAU alpa apa pun
            // (alpa ber-jadwal dari finalize-alpa tetap ketidakhadiran harian).
            $query->where(function ($q) {
                $q->whereNull('jadwal_id')->orWhere('status', 'alpa');
            });
        } elseif ($this->tipe === 'mengajar') {
            $query->whereNotNull('jadwal_id')->where('tipe_presensi', 'mengajar');
        }
    }

    /**
     * Filter jenis pegawai (Dapodik-style): pendidik = punya jabatan guru,
     * kependidikan = tidak punya jabatan guru sama sekali.
     */
    protected function applyJenisFilter($query): void
    {
        if ($this->jenis === 'pendidik') {
            $query->whereHas('pegawai', fn ($q) => $q->guru());
        } elseif ($this->jenis === 'kependidikan') {
            $query->whereHas('pegawai', fn ($q) => $q->nonGuru());
        }
    }

    /**
     * Tipe presensi untuk laporan: fallback infer untuk row lama yang
     * tipe_presensi-nya NULL (sebelum migrasi kolom ada) atau salah
     * 'mengajar' padahal tanpa jadwal (default kolom lama menimpa row
     * izin/cuti/sakit dari generatePresensi).
     */
    protected function tipePresensiLabel($presensi): string
    {
        if ($presensi->jadwal?->jenis_jadwal === 'pengawas_ujian') {
            return 'Pengawasan';
        }

        if ($this->tipe === 'kantor' && $presensi->status === 'alpa') {
            return 'Kantor';
        }

        $tipe = $presensi->tipe_presensi;

        if (! $tipe || ($tipe === 'mengajar' && ! $presensi->jadwal_id)) {
            if ($presensi->is_lembur) {
                return 'Lembur';
            }
            if ($presensi->is_tugas_luar) {
                return 'Penugasan';
            }

            return $presensi->jadwal_id ? 'Mengajar' : 'Kantor';
        }

        if ($tipe === 'mengajar' && $presensi->jadwal_id) {
            return 'Mengajar';
        }

        if ($tipe === 'tugas_luar') {
            return 'Penugasan';
        }

        return ucfirst(str_replace('_', ' ', $tipe));
    }

    protected function jenisJadwalLabel(?string $jenis): string
    {
        if (! $jenis) {
            return '-';
        }

        return $jenis === 'pengawas_ujian'
            ? 'Pengawas UAS'
            : ucfirst(str_replace('_', ' ', $jenis));
    }

    public function map($presensi): array
    {
        $pegawai = $presensi->pegawai;

        $tipeLabel = $this->tipePresensiLabel($presensi);

        $row = [
            $presensi->tanggal->format('d/m/Y'),
            $pegawai?->nama_lengkap ?? '-',
            $pegawai?->nuptk ?? '-',
            $pegawai ? $pegawai->jenisPegawaiLabel() : '-',
            $tipeLabel,
            $this->jenisJadwalLabel($presensi->jadwal?->jenis_jadwal),
        ];

        // Kolom Mapel/Kelas hanya relevan untuk presensi mengajar —
        // laporan tipe kantor (harian) menyembunyikannya.
        if ($this->tipe !== 'kantor') {
            $mapel = '-';
            $kelas = '-';
            if ($presensi->jadwal) {
                $mapel = $presensi->jadwal->mata_pelajaran?->nama ?? '-';
                $kelas = $presensi->jadwal->kelas_label ?? '-';
            }
            $row[] = $mapel;
            $row[] = $kelas;
        }

        $row[] = $presensi->unitSekolah?->nama ?? '-';
        $row[] = $presensi->jam_masuk ?? '-';
        $row[] = $presensi->jam_keluar ?? '-';
        $row[] = ucfirst($presensi->status);
        $row[] = $presensi->keterangan ?? '-';

        return array_map([self::class, 'escapeFormula'], $row);
    }

    public function headings(): array
    {
        $heads = [
            'Tanggal',
            'Nama Pegawai',
            'NIP',
            'Jenis',
            'Tipe Presensi',
            'Jenis Jadwal',
        ];

        if ($this->tipe !== 'kantor') {
            $heads[] = 'Mata Pelajaran';
            $heads[] = 'Kelas / Ruang';
        }

        $heads[] = 'Unit Sekolah';
        $heads[] = 'Jam Masuk';
        $heads[] = 'Jam Keluar';
        $heads[] = 'Status';
        $heads[] = 'Keterangan';

        return $heads;
    }

    public function startCell(): string
    {
        return 'A6';
    }

    public function registerEvents(): array
    {
        // Kolom terakhir menyesuaikan jumlah headings (kantor = 11, lainnya = 13).
        $lastCol = chr(ord('A') + count($this->headings()) - 1);

        return [
            AfterSheet::class => function (AfterSheet $event) use ($lastCol) {
                $sheet = $event->sheet->getDelegate();

                // Kop: unit terpilih → data unit; semua unit → unit induk
                // "Yayasan"; fallback config.
                $kopUnit = $this->unit_id ? UnitSekolah::find($this->unit_id) : UnitSekolah::where('nama', 'like', 'Yayasan%')->first();
                $namaUnit = $kopUnit?->nama ?? 'Semua Unit Sekolah';

                $periodeStr = Carbon::parse($this->start_date)->format('d/m/Y').' s/d '.Carbon::parse($this->end_date)->format('d/m/Y');

                // Kop Yayasan/Unit
                $sheet->mergeCells("A1:{$lastCol}1");
                $kop = app(LaporanPdfService::class)->kopData($this->unit_id)['kop'];
                $sheet->setCellValue('A1', $kop['organization']);
                $sheet->getStyle('A1')->getFont()->setBold(true)->setSize(16);
                $sheet->getStyle('A1')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);

                $sheet->mergeCells("A2:{$lastCol}2");
                $sheet->setCellValue('A2', 'LAPORAN REKAPITULASI PRESENSI PEGAWAI');
                $sheet->getStyle('A2')->getFont()->setBold(true)->setSize(14);
                $sheet->getStyle('A2')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);

                $sheet->mergeCells("A3:{$lastCol}3");
                $sheet->setCellValue('A3', 'Periode: '.$periodeStr.' | Unit: '.$namaUnit);
                $sheet->getStyle('A3')->getFont()->setItalic(true);
                $sheet->getStyle('A3')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);
                $sheet->mergeCells("A4:{$lastCol}4");
                $sheet->setCellValue('A4', $kop['contact_line']);
                $sheet->getStyle('A4')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);
                $sheet->getStyle('A4')->getFont()->setSize(9)->setColor(new Color('FF6B7280'));

                // Styling for Headings
                $sheet->getStyle("A6:{$lastCol}6")->applyFromArray([
                    'font' => ['bold' => true, 'color' => ['argb' => 'FFFFFFFF']],
                    'fill' => [
                        'fillType' => Fill::FILL_SOLID,
                        'startColor' => ['argb' => 'FF0F3D3E'], // Primary color Yayasan
                    ],
                ]);
            },
        ];
    }
}
