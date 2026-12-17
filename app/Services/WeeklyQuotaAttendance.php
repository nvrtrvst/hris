<?php

namespace App\Services;

use App\Constants\PresensiStatus;
use App\Models\UnitPresensiModeHistory;
use Carbon\Carbon;

/** Summarize flexible office days without assigning an arbitrary absence date. */
class WeeklyQuotaAttendance
{
    /**
     * @param  array<int, array<string, mixed>>  $weeks  Output of HariKerja::mingguKerjaGuru()
     * @param  array<string, string>  $statuses  One effective attendance status per date
     * @return array{alpa_kuota: int, alpa_jadwal: int, extra_hari_kerja: int, weeks: array<int, array<string, mixed>>}
     */
    public static function summarize(array $weeks, array $statuses, ?Carbon $today = null, ?Carbon $periodStart = null, ?Carbon $periodEnd = null): array
    {
        $today ??= Carbon::today();
        $result = ['alpa_kuota' => 0, 'alpa_jadwal' => 0, 'extra_hari_kerja' => 0, 'weeks' => []];

        $startDate = $periodStart?->toDateString();
        $endDate = $periodEnd?->toDateString();
        $inPeriod = static fn (string $date): bool => ($startDate === null || $date >= $startDate)
            && ($endDate === null || $date <= $endDate);

        foreach ($weeks as $week) {
            $from = Carbon::parse($week['from']);
            $to = Carbon::parse($week['to']);
            $complete = $from->isMonday() && $to->isSunday() && $to->lt($today);
            $charged = $complete && $inPeriod($to->toDateString());

            foreach ($week['segments'] as $segment) {
                if (($segment['mode'] ?? null) !== UnitPresensiModeHistory::MODE_HANYA_JADWAL || (int) ($segment['target'] ?? 0) <= 0) {
                    continue;
                }

                $scheduled = array_fill_keys($segment['scheduled_dates'], true);
                $eligible = array_fill_keys(array_unique([
                    ...$segment['scheduled_dates'], ...$segment['work_dates'],
                ]), true);
                $attended = 0;
                foreach ($statuses as $date => $status) {
                    if (isset($eligible[$date]) && in_array($status, PresensiStatus::TERHITUNG_HARI_KERJA, true)) {
                        $attended++;
                    }
                }

                $missingScheduled = 0;
                foreach ($scheduled as $date => $_) {
                    if ($date < $today->toDateString()
                        && ! in_array($statuses[$date] ?? null, PresensiStatus::TERHITUNG_HARI_KERJA, true)) {
                        $missingScheduled++;
                        if ($inPeriod($date)) {
                            $result['alpa_jadwal']++;
                        }
                    }
                }

                $required = max(count($scheduled), (int) $segment['hari_kerja']);
                $shortfall = $charged ? max(0, $required - $attended - $missingScheduled) : 0;
                $result['alpa_kuota'] += $shortfall;
                if ($charged) {
                    $outsideChoices = 0;
                    foreach ($statuses as $date => $status) {
                        if (! isset($eligible[$date]) || isset($scheduled[$date])
                            || ! in_array($status, PresensiStatus::TERHITUNG_HARI_KERJA, true)) {
                            continue;
                        }
                        if (! $inPeriod($date)) {
                            $outsideChoices++;
                        }
                    }
                    $result['extra_hari_kerja'] += max(0, $required - count($scheduled) - $outsideChoices);
                }
                $result['weeks'][] = [
                    'from' => $segment['from'],
                    'to' => $segment['to'],
                    'target' => (int) $segment['target'],
                    'terpenuhi' => $attended,
                    'choice_dates' => array_values(array_diff($segment['work_dates'], $segment['scheduled_dates'])),
                    'required' => $required,
                    'alpa_kuota' => $shortfall,
                    'final' => $complete,
                    'charged' => $charged,
                ];
            }
        }

        return $result;
    }
}
