<?php

namespace Tests\Unit;

use App\Services\PayrollPreparationCalculator;
use PHPUnit\Framework\TestCase;

class PayrollPreparationCalculatorTest extends TestCase
{
    private function input(array $overrides = []): array
    {
        return array_merge([
            'workload' => '32', 'honor_rate' => '35000', 'attendance_percent' => '100',
            'education_points' => '13', 'tenure_points' => '13', 'point_rate' => '35000',
            'transport_dates' => array_map(fn ($day) => sprintf('2026-11-%02d', $day), range(1, 20)),
            'transport_rate' => '3000', 'position_allowance' => '600000',
            'operational_allowance' => '0', 'education_allowance' => '0',
            'homeroom_allowance' => '0', 'other_deduction' => '0',
        ], $overrides);
    }

    public function test_heri_matches_manual_payroll_without_multiplying_weekly_load_by_four(): void
    {
        $result = (new PayrollPreparationCalculator)->calculate($this->input());
        $this->assertSame('1120000.00', $result['components'][0]['amount']);
        $this->assertSame('910000.00', $result['components'][1]['amount']);
        $this->assertSame('2690000.00', $result['net']);
    }

    public function test_yusra_matches_manual_payroll_without_old_attendance_deduction(): void
    {
        $result = (new PayrollPreparationCalculator)->calculate($this->input([
            'workload' => '48', 'honor_rate' => '15000', 'attendance_percent' => '96',
            'tenure_points' => '3', 'position_allowance' => '1100000', 'operational_allowance' => '1400000',
            'transport_rate' => '10000',
        ]));
        $this->assertSame('691200.00', $result['components'][0]['amount']);
        $this->assertSame('3951200.00', $result['net']);
    }

    public function test_rounding_and_explicit_deduction(): void
    {
        $result = (new PayrollPreparationCalculator)->calculate($this->input([
            'workload' => '0.0001', 'honor_rate' => '35000', 'attendance_percent' => '33.3333',
            'other_deduction' => '100.25',
        ]));
        $this->assertSame('1.17', $result['components'][0]['amount']);
        $this->assertSame(bcsub($result['income'], '100.25', 2), $result['net']);
    }
}
