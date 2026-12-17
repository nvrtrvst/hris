<?php

namespace Tests\Unit;

use App\Models\UnitPresensiModeHistory;
use App\Services\WeeklyQuotaAttendance;
use Carbon\Carbon;
use PHPUnit\Framework\TestCase;

class WeeklyQuotaAttendanceTest extends TestCase
{
    public function test_each_period_boundary_can_be_used_on_its_own(): void
    {
        $week = ['from' => '2026-12-07', 'to' => '2026-12-13'];
        $weeks = [$week + ['segments' => [$week + [
            'mode' => UnitPresensiModeHistory::MODE_HANYA_JADWAL,
            'target' => 3,
            'hari_kerja' => 3,
            'scheduled_dates' => ['2026-12-07', '2026-12-10'],
            'work_dates' => ['2026-12-08'],
        ]]]];
        $today = Carbon::parse('2026-12-14');
        $boundary = Carbon::parse('2026-12-09');
        $statuses = ['2026-12-08' => 'hadir'];

        $after = WeeklyQuotaAttendance::summarize($weeks, $statuses, $today, $boundary);
        self::assertSame(1, $after['alpa_jadwal']);
        self::assertSame(0, $after['extra_hari_kerja']);
        self::assertTrue($after['weeks'][0]['charged']);

        $before = WeeklyQuotaAttendance::summarize($weeks, $statuses, $today, null, $boundary);
        self::assertSame(1, $before['alpa_jadwal']);
        self::assertFalse($before['weeks'][0]['charged']);
    }
}
