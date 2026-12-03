<?php

namespace App\Http\Controllers;

use App\Http\Requests\SendPegawaiMessageRequest;
use App\Jobs\SendPegawaiMessageDelivery;
use App\Models\Pegawai;
use App\Models\PegawaiMessage;
use App\Models\PegawaiMessageDelivery;
use App\Models\PegawaiMessageSignature;
use App\Models\UnitSekolah;
use App\Services\GowaClient;
use App\Services\PegawaiMessageRecipients;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class PegawaiMessageController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        $global = $user->can('view_all_units');
        $messages = PegawaiMessage::with('creator:id,name')
            ->withCount(['deliveries as sent_count' => fn ($q) => $q->where('status', 'sent'),
                'deliveries as failed_count' => fn ($q) => $q->where('status', 'failed'),
                'deliveries as pending_count' => fn ($q) => $q->whereIn('status', ['pending', 'sending', 'queued'])])
            ->when(! $global, fn ($q) => $q->where('created_by', $user->id))
            ->latest()->paginate(15);
        $units = UnitSekolah::query()->when(! $global, fn ($q) => $q->whereKey($user->unit_sekolah_id))
            ->orderBy('nama')->get(['id', 'nama']);
        $signatures = $user->pegawaiMessageSignatures()->orderByDesc('updated_at')->get(['id', 'name', 'content']);

        return inertia('PegawaiMessages/Index', compact('messages', 'units', 'signatures'));
    }

    public function searchPegawai(Request $request)
    {
        $user = $request->user();
        $global = $user->can('view_all_units');
        $validated = $request->validate([
            'search' => ['required', 'string', 'min:2', 'max:100'],
            'unit_ids' => ['required', 'array', 'min:1'],
            'unit_ids.*' => ['integer', 'distinct', 'exists:unit_sekolah,id'],
        ]);
        if (! $global && array_diff(array_map('intval', $validated['unit_ids']), [(int) $user->unit_sekolah_id])) {
            throw ValidationException::withMessages(['unit_ids' => 'Unit berada di luar cakupan akun Anda.']);
        }
        $term = trim($validated['search']);
        $people = Pegawai::query()->where('status_aktif', 'aktif')
            ->when(! $global, fn ($q) => $q->forUnit($user->unit_sekolah_id))
            ->whereHas('units', fn ($q) => $q->whereIn('unit_sekolah.id', $validated['unit_ids']))
            ->where(function ($q) use ($term) {
                $q->where('nama_lengkap', 'like', "%{$term}%")
                    ->orWhere('email', 'like', "%{$term}%")
                    ->orWhereHas('user', fn ($userQuery) => $userQuery->where('email', 'like', "%{$term}%"));
            })
            ->with('user:id,email')->orderBy('nama_lengkap')
            ->limit(20)->get(['id', 'user_id', 'nama_lengkap', 'email', 'no_hp', 'whatsapp_consent_at']);

        return response()->json($people->map(fn ($person) => [
            'id' => $person->id,
            'nama_lengkap' => $person->nama_lengkap,
            'email' => $person->email ?: $person->user?->email,
            'no_hp' => $person->no_hp,
            'whatsapp_consent_at' => $person->whatsapp_consent_at,
        ])->values());
    }

    public function preview(SendPegawaiMessageRequest $request, PegawaiMessageRecipients $recipients)
    {
        $people = $recipients->resolve($request->user(), $request->validated());
        $email = $request->boolean('send_email');
        $whatsapp = $request->boolean('send_whatsapp');
        $emailReady = $email ? $people->filter(fn ($p) => filter_var($p->email ?: $p->user?->email, FILTER_VALIDATE_EMAIL)) : collect();
        $whatsappReady = $whatsapp ? $people->filter(fn ($p) => $p->whatsapp_consent_at && $recipients->phone($p->no_hp)) : collect();
        $emails = $emailReady->count();
        $phones = $whatsappReady->count();
        $emailSkipped = $email ? $people->reject(fn ($p) => filter_var($p->email ?: $p->user?->email, FILTER_VALIDATE_EMAIL)) : collect();
        $whatsappSkipped = $whatsapp ? $people->reject(fn ($p) => $p->whatsapp_consent_at && $recipients->phone($p->no_hp)) : collect();

        return response()->json([
            'pegawai' => $people->count(),
            'email' => $email ? $emails : 0,
            'whatsapp' => $whatsapp ? $phones : 0,
            'email_dilewati' => $email ? $people->count() - $emails : 0,
            'whatsapp_dilewati' => $whatsapp ? $people->count() - $phones : 0,
            'email_dilewati_sample' => $emailSkipped->take(8)->map(fn ($p) => ['nama' => $p->nama_lengkap, 'alasan' => 'Alamat email kosong atau formatnya tidak valid.'])->values(),
            'whatsapp_dilewati_sample' => $whatsappSkipped->take(8)->map(fn ($p) => ['nama' => $p->nama_lengkap, 'alasan' => $p->whatsapp_consent_at ? 'Nomor WhatsApp kosong atau tidak valid.' : 'Persetujuan WhatsApp belum tercatat.'])->values(),
            'email_sisa_sample' => max(0, $emailSkipped->count() - 8),
            'whatsapp_sisa_sample' => max(0, $whatsappSkipped->count() - 8),
        ]);
    }

    public function store(SendPegawaiMessageRequest $request, PegawaiMessageRecipients $recipients)
    {
        $data = $request->validated();
        $people = $recipients->resolve($request->user(), $data);
        if ($people->isEmpty()) {
            throw ValidationException::withMessages(['pegawai_ids' => 'Tidak ada pegawai aktif dalam cakupan.']);
        }
        if (! $people->contains(fn ($person) => ($request->boolean('send_email') && filter_var($person->email ?: $person->user?->email, FILTER_VALIDATE_EMAIL)) ||
            ($request->boolean('send_whatsapp') && $person->whatsapp_consent_at && $recipients->phone($person->no_hp))
        )) {
            throw ValidationException::withMessages(['pegawai_ids' => 'Tidak ada penerima dengan kontak dan persetujuan yang valid.']);
        }

        $attachments = [];
        try {
            foreach ($request->file('attachments', []) as $file) {
                $path = $file->storeAs('pegawai-messages', Str::uuid().'.'.$file->extension(), 'local');
                if (! $path) {
                    throw new \RuntimeException('Lampiran gagal disimpan.');
                }
                $attachments[] = ['path' => $path, 'name' => $file->getClientOriginalName(), 'mime' => $file->getMimeType()];
            }

            $message = DB::transaction(function () use ($request, $data, $people, $recipients, $attachments) {
                $message = PegawaiMessage::create([
                    'created_by' => $request->user()->id,
                    'subject' => $request->boolean('send_email') ? $data['subject'] : null,
                    'body' => $data['body'],
                    'signature' => $data['signature'] ?? null,
                    'send_email' => $request->boolean('send_email'),
                    'send_whatsapp' => $request->boolean('send_whatsapp'),
                    'attachments' => $attachments,
                ]);
                foreach ($people as $person) {
                    if ($request->boolean('send_email')) {
                        $email = $person->email ?: $person->user?->email;
                        $valid = filter_var($email, FILTER_VALIDATE_EMAIL);
                        $deliveryUnitId = $this->deliveryUnitId($person, $data['unit_ids'] ?? []);
                        $message->deliveries()->create([
                            'pegawai_id' => $person->id, 'unit_sekolah_id' => $deliveryUnitId, 'channel' => 'email', 'destination' => $valid ? $email : '',
                            'status' => $valid ? 'pending' : 'skipped', 'error' => $valid ? null : 'Email tidak valid atau kosong.',
                        ]);
                    }
                    if ($request->boolean('send_whatsapp')) {
                        $phone = $recipients->phone($person->no_hp);
                        $eligible = $person->whatsapp_consent_at && $phone;
                        $deliveryUnitId = $this->deliveryUnitId($person, $data['unit_ids'] ?? []);
                        $message->deliveries()->create([
                            'pegawai_id' => $person->id, 'unit_sekolah_id' => $deliveryUnitId, 'channel' => 'whatsapp', 'destination' => $phone ?? '',
                            'status' => $eligible ? 'pending' : 'skipped',
                            'error' => $eligible ? null : ($phone ? 'Persetujuan WhatsApp belum ada.' : 'Nomor WhatsApp tidak valid atau kosong.'),
                        ]);
                    }
                }

                return $message;
            });
        } catch (\Throwable $e) {
            foreach ($attachments as $attachment) {
                Storage::disk('local')->delete($attachment['path']);
            }
            throw $e;
        }

        $message->deliveries()->where('channel', 'email')->where('status', 'pending')->select('id')->chunkById(100, function ($chunk) {
            foreach ($chunk as $delivery) {
                (new SendPegawaiMessageDelivery($delivery->id))->handle(app(GowaClient::class));
            }
        });
        $message->deliveries()->where('channel', 'whatsapp')->where('status', 'pending')->select('id')->chunkById(100, function ($chunk) {
            foreach ($chunk as $delivery) {
                SendPegawaiMessageDelivery::dispatch($delivery->id);
            }
        });

        return redirect()->route('pegawai-messages.index')->with('message', 'Pesan masuk antrean pengiriman.');
    }

    public function show(Request $request, PegawaiMessage $message)
    {
        $this->authorizeMessage($request, $message);

        $deliveries = $message->deliveries()->with('pegawai:id,nama_lengkap')
            ->orderBy('id')->paginate(50, ['id', 'pegawai_message_id', 'pegawai_id', 'unit_sekolah_id', 'channel', 'destination', 'status', 'attempts', 'error', 'sent_at']);

        return response()->json($deliveries);
    }

    public function storeSignature(Request $request)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'content' => ['required', 'string', 'max:1000'],
        ]);

        PegawaiMessageSignature::updateOrCreate(
            ['user_id' => $request->user()->id, 'name' => trim($data['name'])],
            ['content' => $data['content']],
        );

        return back()->with('message', 'Signature disimpan.');
    }

    public function destroySignature(Request $request, PegawaiMessageSignature $signature)
    {
        abort_unless($signature->user_id === $request->user()->id, 404);
        $signature->delete();

        return back()->with('message', 'Signature dihapus.');
    }

    public function retry(Request $request, PegawaiMessageDelivery $delivery)
    {
        $this->authorizeMessage($request, $delivery->message);
        abort_if($delivery->channel === 'whatsapp', 422, 'Pesan WhatsApp gagal perlu diperiksa sebelum dikirim ulang.');
        $updated = PegawaiMessageDelivery::whereKey($delivery->id)->where('channel', 'email')->where('status', 'failed')
            ->update(['status' => 'pending', 'error' => null]);
        if ($updated) {
            (new SendPegawaiMessageDelivery($delivery->id))->handle(app(GowaClient::class));
        }

        return back()->with('message', $updated ? 'Pesan gagal diantrekan ulang.' : 'Pesan tidak berstatus gagal.');
    }

    public function recordConsent(Request $request, Pegawai $pegawai)
    {
        $data = $request->validate([
            'consent' => ['required', 'boolean'],
            'source' => ['required_if:consent,1', 'nullable', 'string', 'max:255'],
        ]);
        $user = $request->user();
        abort_unless($pegawai->status_aktif === 'aktif' &&
            ($user->can('view_all_units') || ($user->unit_sekolah_id && $pegawai->units()->where('unit_sekolah.id', $user->unit_sekolah_id)->exists())), 403);
        $pegawai->update([
            'whatsapp_consent_at' => $data['consent'] ? now() : null,
            'whatsapp_consent_source' => $data['consent'] ? $data['source'] : null,
            'whatsapp_consent_recorded_by' => $data['consent'] ? $user->id : null,
        ]);

        return back()->with('message', 'Persetujuan WhatsApp diperbarui.');
    }

    private function authorizeMessage(Request $request, PegawaiMessage $message): void
    {
        abort_unless($request->user()->can('view_all_units') || $message->created_by === $request->user()->id, 403);
    }

    private function deliveryUnitId(Pegawai $person, array $selectedUnitIds): ?int
    {
        $units = $person->units()->get(['unit_sekolah.id']);
        $selected = $units->first(fn ($unit) => in_array((int) $unit->id, array_map('intval', $selectedUnitIds), true));
        $primary = $units->first(fn ($unit) => (bool) $unit->pivot->is_primary);

        return $selected?->id ?? $primary?->id ?? $units->first()?->id;
    }
}
