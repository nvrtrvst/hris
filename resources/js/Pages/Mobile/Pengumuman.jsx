import React from 'react';
import { Head } from '@inertiajs/react';
import MobileLayout from '@/Layouts/MobileLayout';
import { Card, Empty } from '@/Components/MobileUI';
import { Megaphone, PinIcon, Clock3, Paperclip } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';

export default function Pengumuman({ auth, pengumuman }) {
    return (
        <MobileLayout user={auth.user}>
            <Head title="Pengumuman" />
            <div className="mb-5">
                <h1 className="text-2xl font-extrabold tracking-tight text-slate-800">Pengumuman</h1>
                <p className="mt-0.5 text-sm text-slate-500">{pengumuman.length} pengumuman</p>
            </div>

            {pengumuman.length === 0 ? (
                <Empty icon={Megaphone} title="Belum ada pengumuman" subtitle="Pengumuman yayasan akan muncul di sini." />
            ) : (
                <div className="space-y-3">
                    {pengumuman.map((a) => (
                        <Card key={a.id} press={false} className={`p-4 ${a.is_pinned ? 'border-primary/30 bg-primary/[0.02]' : ''}`}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        {a.is_pinned && <PinIcon className="h-4 w-4 shrink-0 text-primary" />}
                                        <h2 className={`min-w-0 text-sm font-bold leading-snug [overflow-wrap:anywhere] ${a.is_pinned ? 'text-primary' : 'text-slate-900'}`}>
                                            {a.title}
                                        </h2>
                                    </div>
                                    {a.image_url && (
                                        <img src={a.image_url} alt={a.title} className="mt-2 h-auto w-full rounded-lg border border-slate-200" />
                                    )}
                                    {a.file_url && (
                                        <a href={a.file_url} target="_blank" rel="noopener noreferrer"
                                            className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-primary">
                                            <Paperclip className="h-3.5 w-3.5" /> Unduh lampiran
                                        </a>
                                    )}
                                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600 [overflow-wrap:anywhere]">{a.body}</p>
                                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 [overflow-wrap:anywhere]">
                                        <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{a.published_at ? format(parseISO(a.published_at), 'd MMM yyyy, HH:mm', { locale: idLocale }) : '-'}</span>
                                        {a.creator && <span>{a.creator.name}</span>}
                                    </div>
                                </div>
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </MobileLayout>
    );
}
