<?php

namespace App\Services;

class PayrollPreparationCalculator
{
    /** Round each component once, to two decimal places; all money stays in decimal strings. */
    public function calculate(array $input): array
    {
        $honor = $this->rounded(bcdiv(bcmul(bcmul((string) $input['workload'], (string) $input['honor_rate'], 8), (string) $input['attendance_percent'], 8), '100', 8));
        $points = bcadd((string) $input['education_points'], (string) $input['tenure_points'], 2);
        $base = $this->rounded(bcmul($points, (string) $input['point_rate'], 8));
        $transport = $this->rounded(bcmul((string) count($input['transport_dates']), (string) $input['transport_rate'], 8));
        $rows = [
            ['name' => 'Honor kerja', 'amount' => $honor, 'formula' => "{$input['workload']} × {$input['honor_rate']} × {$input['attendance_percent']}%"],
            ['name' => 'Pendidikan dan masa bakti', 'amount' => $base, 'formula' => "({$input['education_points']} + {$input['tenure_points']}) × {$input['point_rate']}"],
            ['name' => 'Tunjangan jabatan', 'amount' => (string) $input['position_allowance']],
            ['name' => 'Tunjangan operasional', 'amount' => (string) $input['operational_allowance']],
            ['name' => 'Tunjangan pendidikan tambahan', 'amount' => (string) $input['education_allowance']],
            ['name' => 'Tunjangan wali kelas', 'amount' => (string) $input['homeroom_allowance']],
            ['name' => 'Transport', 'amount' => $transport, 'formula' => count($input['transport_dates'])." hari × {$input['transport_rate']}"],
        ];
        $income = '0.00';
        foreach ($rows as $row) {
            $income = bcadd($income, $row['amount'], 2);
        }

        return ['components' => $rows, 'income' => $income, 'deduction' => (string) $input['other_deduction'], 'net' => bcsub($income, (string) $input['other_deduction'], 2)];
    }

    private function rounded(string $amount): string
    {
        return bcadd($amount, '0.005', 2);
    }
}
