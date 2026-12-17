<?php

namespace App\Services;

use App\Models\Jadwal;
use App\Models\Pegawai;
use App\Models\PekanUjian;
use App\Support\HariKerja;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * Calendar of per-unit UAS obligations for educators.
 * Missing supervisor assignment during an active exam period requires office attendance.
 */
class UasDutyCalendar
{
    public const KANTOR = 'kantor';

    public const KANTOR_PILIHAN = 'kantor_pilihan';

    public const MENGAWAS = 'mengawas';

    /**
     * Build UAS day states for a group of employees and units with bounded queries.
     * A date is included only while its unit has an active exam period.
     *
     * @param  Collection<int, Pegawai>  $pegawais
     * @param  array<int>  $unitIds
     * @return array<string, array<string, array<string, string>>> employee ID => unit ID => date => state
     */
    public function forEmployees(Collection $pegawais, array $unitIds, Carbon $start, Carbon $end): array
    {
        $teachers = $pegawais->filter(fn (Pegawai $pegawai) => $pegawai->isPendidik())->keyBy('id');
        $unitIds = array_values(array_unique(array_map('intval', $unitIds)));

        if ($teachers->isEmpty() || $unitIds === [] || $start->gt($end)) {
            return [];
        }

        $periods = PekanUjian::query()
            ->whereIn('unit_sekolah_id', $unitIds)
            ->whereDate('tanggal_mulai', '<=', $end->toDateString())
            ->whereDate('tanggal_selesai', '>=', $start->toDateString())
            ->get(['id', 'unit_sekolah_id', 'tanggal_mulai', 'tanggal_selesai', 'jenis_kegiatan']);

        if ($periods->isEmpty()) {
            return [];
        }

        $supervisorSchedules = Jadwal::query()
            ->whereIn('pegawai_id', $teachers->keys())
            ->whereIn('unit_sekolah_id', $unitIds)
            ->whereIn('pekan_ujian_id', $periods->pluck('id'))
            ->where('jenis_jadwal', 'pengawas_ujian')
            ->get(['pegawai_id', 'unit_sekolah_id', 'pekan_ujian_id', 'hari']);

        $assigned = $supervisorSchedules->groupBy(fn (Jadwal $jadwal) => implode('|', [
            $jadwal->pegawai_id,
            $jadwal->unit_sekolah_id,
            $jadwal->pekan_ujian_id,
            $jadwal->hari,
        ]));

        $periodsByUnit = $periods->groupBy('unit_sekolah_id');
        $states = [];

        foreach ($teachers as $pegawai) {
            $pegawaiUnitIds = $pegawai->relationLoaded('units')
                ? $pegawai->units->pluck('id')->map(fn ($id) => (int) $id)->all()
                : $unitIds;
            foreach ($unitIds as $unitId) {
                if (! in_array($unitId, $pegawaiUnitIds, true)) {
                    continue;
                }
                $unitPeriods = $periodsByUnit->get($unitId, collect());
                if ($unitPeriods->isEmpty()) {
                    continue;
                }

                for ($date = $start->copy()->startOfDay(); $date->lte($end); $date->addDay()) {
                    $activePeriod = $unitPeriods->first(fn (PekanUjian $period) => $period->tanggal_mulai->toDateString() <= $date->toDateString()
                        && $period->tanggal_selesai->toDateString() >= $date->toDateString()
                    );

                    if (! $activePeriod) {
                        continue;
                    }

                    if ($activePeriod->jenis_kegiatan === 'kantor') {
                        $states[(string) $pegawai->id][(string) $unitId][$date->toDateString()] = self::KANTOR_PILIHAN;

                        continue;
                    }
                    $hari = HariKerja::hariIndo($date);
                    $hasAssignment = $assigned->has(implode('|', [
                        $pegawai->id,
                        $unitId,
                        $activePeriod->id,
                        $hari,
                    ]));

                    $states[(string) $pegawai->id][(string) $unitId][$date->toDateString()] = $hasAssignment
                        ? self::MENGAWAS
                        : self::KANTOR;
                }
            }
        }

        return $states;
    }

    /** @param array<string, array<string, array<string, string>>> $calendar */
    public static function state(?array $calendar, int|string $pegawaiId, int|string $unitId, Carbon|string $date): ?string
    {
        $tanggal = Carbon::parse($date)->toDateString();

        return $calendar[(string) $pegawaiId][(string) $unitId][$tanggal] ?? null;
    }
}
