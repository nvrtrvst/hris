import React from 'react';
import { Link } from '@inertiajs/react';
import { GraduationCap, Layers3, TableProperties, TrendingUp } from 'lucide-react';

const tabs = [
    { label: 'Persiapan TU / Guru', routeName: 'payroll-preparation.index', active: 'payroll-preparation.*', icon: TableProperties },
    { label: 'Komponen gaji', routeName: 'komponen-gaji.index', active: 'komponen-gaji.index', icon: Layers3 },
    { label: 'Pendidikan', routeName: 'education-reference.index', active: 'education-reference.*', icon: GraduationCap },
    { label: 'Nilai berdasarkan data pegawai', routeName: 'reference-types.index', active: 'reference-types.*', icon: TableProperties },
    { label: 'Masa bakti', routeName: 'skala-masa-bakti.index', active: 'skala-masa-bakti.*', icon: TrendingUp },
];

export default function PayrollSettingsTabs() {
    return <nav aria-label="Pengaturan gaji" className="border-b border-border">
        <div className="flex gap-1 overflow-x-auto">
            {tabs.map(({ label, routeName, active, icon: Icon }) => {
                const selected = Boolean(route().current(active));
                return <Link key={routeName} href={route(routeName)} aria-current={selected ? 'page' : undefined}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${selected ? 'border-primary text-primary' : 'border-transparent text-text-secondary hover:border-border hover:text-text-primary'}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />{label}
                </Link>;
            })}
        </div>
    </nav>;
}
