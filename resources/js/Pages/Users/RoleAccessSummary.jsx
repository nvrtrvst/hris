import React from 'react';

export default function RoleAccessSummary({ role, directPermissions = [] }) {
    const rolePermissions = role?.permissions?.map((permission) => permission.name) || [];
    const additional = directPermissions.filter((name) => !rolePermissions.includes(name));

    return (
        <div className="mt-4 rounded-lg border border-border bg-surface p-4 text-sm">
            <p className="font-semibold text-primary">Akses dari role {role?.name?.replaceAll('_', ' ') || 'belum dipilih'}</p>
            {role?.name === 'superadmin' ? (
                <p className="mt-1 text-text-secondary">Akses penuh ke seluruh modul.</p>
            ) : rolePermissions.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-2" aria-label="Daftar akses role">
                    {rolePermissions.map((name) => (
                        <li key={name} className="rounded-md border border-border bg-white px-2 py-1 text-xs text-text-secondary">
                            {name.replaceAll('_', ' ')}
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="mt-1 text-text-secondary">Role ini belum memiliki izin modul.</p>
            )}
            {additional.length > 0 && (
                <p className="mt-3 text-text-secondary">Akun ini punya {additional.length} izin tambahan di luar role.</p>
            )}
        </div>
    );
}
