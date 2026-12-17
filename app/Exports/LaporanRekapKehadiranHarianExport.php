<?php

namespace App\Exports;

use App\Constants\BobotKehadiran;
use App\Models\Pegawai;
use App\Models\Presensi;
use App\Models\UnitPresensiModeHistory;
use App\Models\UnitSekolah;
use App\Services\LaporanPdfService;
use App\Services\WeeklyQuotaAttendance;
use App\Support\HariKerja;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithCustomStartCell;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;
use Maatwebsite\Excel\Events\AfterSheet;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Color;
use PhpOffice\PhpSpreadsheet\Style\Fill;

/**
 * Rekapitulasi kehadiran harian (matriks): 1 pegawai = 1 baris,
 * 1 kolom per tanggal. Sel = 1 status per hari, dedup priority sama
 * dengan rekap agregat (LaporanRekapKehadiranExport::dedupStatusPerTanggal).
 * Rentang maksimal 31 hari — dijaga LaporanGenerateRequest.
 */
class LaporanRekapKehadiranHarianExport implements FromCollection, ShouldAutoSize, WithCustomStartCell, WithEvents, WithHeadings, WithMapping
{
    use FormulaEscapable;

    /** Satu huruf per status (sel matriks). */
    private const LETTERS = ['hadir' => 'H', 'telat' => 'T', 'sakit' => 'S', 'izin' => 'I', 'cuti' => 'C', 'alpa' => 'A'];

    /** Warna fill Excel per huruf (soft, agar mudah discan). */
    private const FILLS = [
        'H' => 'FFD1FAE5',
        'T' => 'FFFEF3C7',
        'S' => 'FFE0E7FF',
        'I' => 'FFE0F2FE',
        'C' => 'FFEDE9FE',
        'A' => 'FFFEE2E2',
        'B' => 'FFF1F5F9',
        'P' => 'FFECFDF5',
        'L' => 'FFF2F4F7',
    ];

    protected $start_date;

    protected $end_date;

    protected $unit_id;

    protected $jenis;

    protected $search;

    protected $status;

    protected ?array $employeeIds;

    /** @var string[] Daftar tanggal periode (semua hari, termasuk weekend). */
    protected $dates = [];

    /** @var Collection<int, array{pegawai: Pegawai, cells: array<string, string>, hadir: int, telat: int, sakit: int, izin: int, cuti: int, alpa: int, hariKerja: int}> */
    protected $rekap;

    public function __construct($start_date, $end_date, $unit_id = null, $jenis = null, $search = null, $status = null, ?array $employeeIds = null)
    {
        $this->start_date = $start_date;
        $this->end_date = $end_date;
        $this->unit_id = $unit_id;
        $this->jenis = $jenis;
        $this->search = $search;
        $this->status = $status;
        $this->employeeIds = $employeeIds;

        $cursor = Carbon::parse($start_date);
        $end = Carbon::parse($end_date);
        while ($cursor <= $end) {
            $this->dates[] = $cursor->toDateString();
            $cursor->addDay();
        }

        $this->buildMatrix();
    }

    private function buildMatrix(): void
    {
        $start = Carbon::parse($this->start_date);
        $end = Carbon::parse($this->end_date);

        $query = Presensi::with(['pegawai.jabatans', 'pegawai.units'])
            ->when($this->employeeIds !== null, fn ($q) => $q->whereIn('pegawai_id', $this->employeeIds))
            ->whereBetween('tanggal', [$this->start_date, $this->end_date])
            ->where('is_lembur', false);

        if ($this->unit_id) {
            $query->where('unit_sekolah_id', $this->unit_id);
        }

        if ($this->jenis === 'pendidik') {
            $query->whereHas('pegawai', fn ($q) => $q->guru());
        } elseif ($this->jenis === 'kependidikan') {
            $query->whereHas('pegawai', fn ($q) => $q->nonGuru());
        }

        if ($this->search !== null && $this->search !== '') {
            $query->whereHas('pegawai', fn ($q) => $q->where('nama_lengkap', 'like', '%'.$this->search.'%'));
        }

        $rows = $query->get(['pegawai_id', 'tanggal', 'status', 'jadwal_id', 'unit_sekolah_id']);

        $roster = Pegawai::query()->where('status_aktif', 'aktif')->whereHas('units');
        if ($this->employeeIds !== null) {
            $roster->whereIn('id', $this->employeeIds);
        }
        if ($this->unit_id) {
            $roster->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $this->unit_id));
        }
        if ($this->jenis === 'pendidik') {
            $roster->guru();
        } elseif ($this->jenis === 'kependidikan') {
            $roster->nonGuru();
        }
        if ($this->search !== null && $this->search !== '') {
            $roster->where('nama_lengkap', 'like', '%'.$this->search.'%');
        }
        $rosterIds = $roster->pluck('id');

        // 1 pegawai per tanggal = 1 status (aturan sama dengan rekap agregat).
        $byPegawai = $rows->groupBy('pegawai_id')->map(fn ($pegawaiRows) => LaporanRekapKehadiranExport::dedupStatusPerTanggal($pegawaiRows));
        foreach ($rosterIds as $pegawaiId) {
            $byPegawai[$pegawaiId] ??= collect();
        }

        $pegawaiMap = Pegawai::whereIn('id', $byPegawai->keys()->all())
            ->with(['jabatans', 'mapels', 'jadwals', 'units.presensiModeHistories'])
            ->get()
            ->keyBy('id');
        $quotaStart = $start->copy()->startOfWeek(Carbon::MONDAY);
        $quotaEnd = $end->copy()->endOfWeek(Carbon::SUNDAY);
        $quotaByPegawai = Presensi::whereIn('pegawai_id', $byPegawai->keys()->all())
            ->whereBetween('tanggal', [$quotaStart->toDateString(), $quotaEnd->toDateString()])
            ->where('is_lembur', false)
            ->get(['pegawai_id', 'tanggal', 'status', 'jadwal_id'])
            ->groupBy('pegawai_id')
            ->map(fn ($pegawaiRows) => LaporanRekapKehadiranExport::dedupStatusPerTanggal($pegawaiRows)
                ->mapWithKeys(fn ($row) => [Carbon::parse($row->tanggal)->toDateString() => $row->status])->all());

        $unitIds = array_unique(array_merge(
            $this->unit_id ? [$this->unit_id] : [],
            $rows->pluck('unit_sekolah_id')->filter()->unique()->all(),
            $pegawaiMap->flatMap(fn ($pegawai) => $pegawai->units->pluck('id'))->unique()->all(),
        ));
        $holidayMap = LaporanRekapKehadiranExport::buildHolidayWeekdayMap($unitIds, $quotaStart, $quotaEnd);
        $dates = $this->dates;
        $sakitRanges = BobotKehadiran::sakitRanges($byPegawai->keys()->all(), $start, $end);

        $this->rekap = $byPegawai->map(function ($deduped, $pegawaiId) use ($pegawaiMap, $start, $end, $quotaStart, $quotaEnd, $quotaByPegawai, $holidayMap, $dates, $sakitRanges) {
            $pegawai = $pegawaiMap->get($pegawaiId);
            $unit = $this->unit_id
                ? $pegawai?->units->firstWhere('id', $this->unit_id)
                : $pegawai?->unitUtama();
            $unitId = $unit?->id;
            $workingDays = $unit ? Pegawai::hariKerjaUnit($unit) : ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
            $holidayDates = array_flip($unitId !== null
                ? ($holidayMap['unit_holiday_dates'][$unitId] ?? array_keys($holidayMap['national_dates'] ?? []))
                : array_keys($holidayMap['national_dates'] ?? []));
            $weeks = $pegawai && $unit
                ? HariKerja::mingguKerjaGuru($pegawai, $unit, $quotaStart, $quotaEnd, $holidayMap)
                : [];
            $hariKerja = $pegawai && $unit
                ? HariKerja::hariKerjaGuru($pegawai, $unit, $start, $end, $holidayMap, false)
                : LaporanRekapKehadiranExport::computeUniformWorkingDays(
                    $start,
                    $end,
                    $holidayMap,
                    $unitId ? (int) $unitId : null,
                    $workingDays,
                );
            $recordDateSet = [];
            $scheduledDateSet = [];
            $modeByDate = [];
            foreach ($weeks as $week) {
                foreach ($week['segments'] as $segment) {
                    foreach ($segment['work_dates'] as $date) {
                        $recordDateSet[$date] = true;
                        $modeByDate[$date] = $segment['mode'];
                    }
                    foreach ($segment['scheduled_dates'] as $date) {
                        $recordDateSet[$date] = true;
                        $scheduledDateSet[$date] = true;
                    }
                }
            }
            if ($weeks === []) {
                foreach ($dates as $date) {
                    $dayName = Carbon::parse($date)->locale('id')->translatedFormat('l');
                    if (in_array($dayName, $workingDays, true) && ! isset($holidayDates[$date])) {
                        $recordDateSet[$date] = true;
                        $modeByDate[$date] = UnitPresensiModeHistory::MODE_KANTOR;
                    }
                }
            }
            $deduped = $deduped->filter(function ($presensi) use ($recordDateSet) {
                $date = Carbon::parse($presensi->tanggal)->toDateString();

                return isset($recordDateSet[$date]);
            })->values();
            $statusesByDate = $quotaByPegawai->get($pegawaiId, []);
            $quotaSummary = WeeklyQuotaAttendance::summarize($weeks, $statusesByDate, null, $start, $end);
            $hariKerja += $quotaSummary['extra_hari_kerja'];
            $choiceState = [];
            foreach ($quotaSummary['weeks'] as $weekQuota) {
                foreach ($weekQuota['choice_dates'] as $date) {
                    $choiceState[$date] = $weekQuota['terpenuhi'] >= $weekQuota['required'] ? 'B' : 'P';
                }
            }
            $cells = [];
            $counts = ['hadir' => 0, 'telat' => 0, 'sakit' => 0, 'izin' => 0, 'cuti' => 0, 'alpa' => 0];
            $wajibTugas = $unit?->sakitWajibTugas() ?? false;
            $rangePegawai = $sakitRanges->get($pegawaiId, []);
            $rangeSakit = $wajibTugas ? ($rangePegawai['lengkap'] ?? []) : ($rangePegawai['surat'] ?? []);
            $inSuratRange = function (string $d) use ($rangeSakit): bool {
                foreach ($rangeSakit as $r) {
                    if ($d >= $r[0] && $d <= $r[1]) {
                        return true;
                    }
                }

                return false;
            };

            foreach ($deduped as $p) {
                $tanggal = $p->tanggal instanceof \DateTimeInterface ? $p->tanggal->format('Y-m-d') : (string) $p->tanggal;
                if ($p->status === 'sakit' && $inSuratRange($tanggal)) {
                    $cells[$tanggal] = 'S*';
                } else {
                    $cells[$tanggal] = self::LETTERS[$p->status] ?? '-';
                }
                if (isset($counts[$p->status])) {
                    $counts[$p->status]++;
                }
            }

            // Hari kantor tambahan bebas dipilih; jangan tetapkan tanggal alpa buatan.
            foreach ($dates as $ds) {
                if (isset($cells[$ds])) {
                    continue;
                }
                if (! isset($recordDateSet[$ds]) || isset($holidayDates[$ds])) {
                    $cells[$ds] = 'L';
                } elseif (($modeByDate[$ds] ?? null) === UnitPresensiModeHistory::MODE_HANYA_JADWAL
                    && ! isset($scheduledDateSet[$ds])) {
                    $cells[$ds] = $choiceState[$ds] ?? 'L';
                } else {
                    $cells[$ds] = 'A';
                }
            }

            $sakitDates = collect($deduped)->where('status', 'sakit')
                ->map(fn ($p) => $p->tanggal instanceof \DateTimeInterface ? $p->tanggal->format('Y-m-d') : (string) $p->tanggal);
            $split = BobotKehadiran::splitSakit($sakitDates, $rangePegawai, $wajibTugas);

            $bobot = $unit?->bobotHadiran() ?? BobotKehadiran::DEFAULTS;
            $hadirEq = BobotKehadiran::hadirEq($counts['hadir'], $counts['telat'], $split['surat'], $split['tanpa'], $counts['izin'], 0, $counts['cuti'], $bobot);

            return [
                'pegawai' => $pegawai,
                'cells' => $cells,
                'hadir' => $counts['hadir'],
                'telat' => $counts['telat'],
                'sakit' => $counts['sakit'],
                'sakit_surat' => $split['surat'],
                'sakit_tanpa_surat' => $split['tanpa'],
                'izin' => $counts['izin'],
                'cuti' => $counts['cuti'],
                'alpa' => count(array_filter($cells, fn ($cell) => $cell === 'A')) + $quotaSummary['alpa_kuota'],
                'alpa_kuota' => $quotaSummary['alpa_kuota'],
                'quota_weeks' => $quotaSummary['weeks'],
                'hariKerja' => $hariKerja,
                'persen' => BobotKehadiran::persenBerbobot($hadirEq, $hariKerja),
            ];
        })->sortBy(fn ($r) => mb_strtolower($r['pegawai']?->nama_lengkap ?? ''))->values();

        if ($this->status !== null && $this->status !== '') {
            $status = $this->status;
            // Sama dengan rekap agregat: alpa = rumus alpa, bukan status manual.
            $this->rekap = $this->rekap
                ->filter(fn ($r) => $status === 'alpa' ? $r['alpa'] > 0 : ($r[$status] ?? 0) > 0)
                ->values();
        }
    }

    public function collection(): Collection
    {
        return $this->rekap ?? collect();
    }

    /**
     * Data matriks untuk grid FE: tanggal + sel per pegawai.
     */
    public function matrixData(Collection $rows): array
    {
        return [
            'dates' => $this->dates,
            'rows' => $rows->map(fn ($d) => [
                'id' => $d['pegawai']?->id,
                'nama' => $d['pegawai']?->nama_lengkap ?? '-',
                'cells' => $d['cells'],
                'alpa_kuota' => $d['alpa_kuota'],
                'quota_weeks' => $d['quota_weeks'],
            ])->values()->all(),
        ];
    }

    public function summaryData(): array
    {
        $rekap = $this->rekap ?? collect();
        $total = $rekap->count();
        $avgPersen = $total > 0
            ? (int) round($rekap->sum(fn ($r) => $r['persen']) / $total)
            : 0;

        return [
            'totalPegawai' => $total,
            'avgKehadiran' => $avgPersen,
            'alpaKuota' => $rekap->sum('alpa_kuota'),
        ];
    }

    public function map($d): array
    {
        $hariKerja = $d['hariKerja'];
        $persen = $hariKerja > 0 ? min(100, $d['persen']) : 0;

        $pegawai = $d['pegawai'];

        $row = [
            $pegawai?->nama_lengkap ?? '-',
            $pegawai?->nuptk ?? '-',
            $pegawai ? $pegawai->jenisPegawaiLabel() : '-',
        ];
        foreach ($this->dates as $ds) {
            $row[] = $d['cells'][$ds] ?? '-';
        }
        $row[] = $d['hadir'];
        $row[] = $d['telat'];
        $row[] = $d['sakit_surat'];
        $row[] = $d['sakit_tanpa_surat'];
        $row[] = $d['izin'];
        $row[] = $d['cuti'];
        $row[] = $d['alpa'];
        $row[] = $d['alpa_kuota'];
        $row[] = $hariKerja;
        $row[] = $persen.'%';

        return array_map([self::class, 'escapeFormula'], $row);
    }

    public function headings(): array
    {
        $heads = ['Nama Pegawai', 'NIP/Nuptk', 'Jenis'];
        foreach ($this->dates as $ds) {
            $heads[] = Carbon::parse($ds)->format('d/m');
        }

        return array_merge($heads, [
            'Hadir', 'Telat', 'Sakit Lengkap', 'Sakit Belum Lengkap', 'Izin', 'Cuti', 'Alpa', 'Alpa Kuota Mingguan',
            'Hari Kerja', '% Kehadiran',
        ]);
    }

    public function startCell(): string
    {
        return 'A6';
    }

    public function registerEvents(): array
    {
        $dates = $this->dates;
        $rekap = $this->rekap ?? collect();
        $dateCount = count($dates);
        $lastCol = Coordinate::stringFromColumnIndex(3 + $dateCount + 10);

        return [
            AfterSheet::class => function (AfterSheet $event) use ($lastCol, $dates, $rekap, $dateCount) {
                $sheet = $event->sheet->getDelegate();

                $kopUnit = $this->unit_id ? UnitSekolah::find($this->unit_id) : UnitSekolah::where('nama', 'like', 'Yayasan%')->first();
                $namaUnit = $kopUnit?->nama ?? 'Semua Unit Sekolah';
                $periodeStr = Carbon::parse($this->start_date)->format('d/m/Y').' s/d '.Carbon::parse($this->end_date)->format('d/m/Y');

                $sheet->mergeCells("A1:{$lastCol}1");
                $kop = app(LaporanPdfService::class)->kopData($this->unit_id)['kop'];
                $sheet->setCellValue('A1', $kop['organization']);
                $sheet->getStyle('A1')->getFont()->setBold(true)->setSize(16);
                $sheet->getStyle('A1')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);

                $sheet->mergeCells("A2:{$lastCol}2");
                $sheet->setCellValue('A2', 'LAPORAN REKAPITULASI KEHADIRAN HARIAN');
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

                $sheet->mergeCells("A5:{$lastCol}5");
                $sheet->setCellValue('A5', 'H Hadir, T Telat, S Sakit, S* Sakit bersurat, I Izin, C Cuti, A Alpa jadwal/kantor, P Pilihan hari kantor (kuota belum penuh), B Bebas (kuota penuh), L Libur. Alpa Kuota Mingguan dihitung setelah minggu penuh berakhir, tanpa menetapkan tanggal pilihan.');
                $sheet->getStyle('A5')->getFont()->setSize(9)->setColor(new Color('FF6B7280'));
                $sheet->getStyle('A5')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);

                $sheet->getStyle("A6:{$lastCol}6")->applyFromArray([
                    'font' => ['bold' => true, 'color' => ['argb' => 'FFFFFFFF']],
                    'fill' => [
                        'fillType' => Fill::FILL_SOLID,
                        'startColor' => ['argb' => 'FF0F3D3E'],
                    ],
                ]);

                // Freeze nama kolom + header (grid lebar).
                $sheet->freezePane('B7');

                // Warna sel per status.
                foreach ($rekap as $i => $d) {
                    $excelRow = 7 + $i;
                    foreach ($dates as $j => $ds) {
                        $letter = $d['cells'][$ds] ?? null;
                        if ($letter !== null && isset(self::FILLS[$letter])) {
                            $coord = Coordinate::stringFromColumnIndex(4 + $j).$excelRow;
                            $sheet->getStyle($coord)->getFill()
                                ->setFillType(Fill::FILL_SOLID)
                                ->setStartColor(new Color(self::FILLS[$letter]));
                        }
                    }
                }

                // Footer: % (H+T) per tanggal terhadap pegawai yang terekam.
                if ($rekap->count() > 0 && $dateCount > 0) {
                    $footerRow = 7 + $rekap->count();
                    $sheet->setCellValue("A{$footerRow}", '% Hadir (H+T) per tanggal');
                    $sheet->getStyle("A{$footerRow}")->getFont()->setBold(true)->setItalic(true);
                    foreach ($dates as $j => $ds) {
                        $terekam = 0;
                        $present = 0;
                        foreach ($rekap as $d) {
                            $letter = $d['cells'][$ds] ?? '-';
                            if (in_array($letter, ['-', 'L', 'P', 'B'], true)) {
                                continue;
                            }
                            $terekam++;
                            if ($letter === 'H' || $letter === 'T') {
                                $present++;
                            }
                        }
                        $coord = Coordinate::stringFromColumnIndex(4 + $j).$footerRow;
                        $sheet->setCellValue($coord, $terekam > 0 ? round($present / $terekam * 100).'%' : '-');
                        $sheet->getStyle($coord)->getFont()->setBold(true)->setItalic(true);
                    }
                }
            },
        ];
    }
}
