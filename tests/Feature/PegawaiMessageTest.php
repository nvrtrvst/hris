<?php

namespace Tests\Feature;

use App\Jobs\SendPegawaiMessageDelivery;
use App\Models\Jabatan;
use App\Models\Pegawai;
use App\Models\PegawaiMessage;
use App\Models\UnitSekolah;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class PegawaiMessageTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolePermissionSeeder::class);
    }

    public function test_admin_unit_cannot_send_to_other_unit(): void
    {
        $own = UnitSekolah::create(['nama' => 'Unit A', 'singkatan' => 'A']);
        $other = UnitSekolah::create(['nama' => 'Unit B', 'singkatan' => 'B']);
        $admin = User::factory()->create(['unit_sekolah_id' => $own->id]);
        $admin->assignRole('admin_unit');
        $target = Pegawai::create(['nama_lengkap' => 'Luar Unit', 'status_aktif' => 'aktif', 'email' => 'luar@example.test']);
        $jabatan = Jabatan::firstOrCreate(['nama' => 'Guru Uji'], ['is_guru' => true]);
        $target->units()->attach($other->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        Queue::fake();
        $this->actingAs($admin, 'web_admin')->post(route('pegawai-messages.store'), [
            'subject' => 'Uji', 'body' => 'Pesan uji', 'send_email' => 1, 'send_whatsapp' => 0,
            'target_all' => 0, 'unit_ids' => [$own->id], 'pegawai_ids' => [$target->id],
        ])->assertSessionHasErrors('pegawai_ids');
        $this->assertDatabaseCount('pegawai_messages', 0);
        Queue::assertNothingPushed();
    }

    public function test_email_with_private_attachment_is_sent_and_cleaned(): void
    {
        Storage::fake('local');
        Mail::fake();
        Queue::fake();
        $unit = UnitSekolah::create(['nama' => 'Unit A', 'singkatan' => 'A']);
        $admin = User::factory()->create(['unit_sekolah_id' => $unit->id]);
        $admin->assignRole('admin_unit');
        $target = Pegawai::create(['nama_lengkap' => 'Pegawai A', 'status_aktif' => 'aktif', 'email' => 'pegawai@example.test']);
        $jabatan = Jabatan::firstOrCreate(['nama' => 'Guru Uji'], ['is_guru' => true]);
        $target->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        $this->actingAs($admin, 'web_admin')->post(route('pegawai-messages.store'), [
            'subject' => 'Surat', 'body' => 'Silakan baca lampiran.', 'send_email' => 1, 'send_whatsapp' => 0,
            'target_all' => 0, 'unit_ids' => [$unit->id], 'pegawai_ids' => [$target->id],
            'attachments' => [UploadedFile::fake()->create('surat.pdf', 12, 'application/pdf')],
        ])->assertRedirect(route('pegawai-messages.index'));

        $this->assertDatabaseHas('pegawai_message_deliveries', ['pegawai_id' => $target->id, 'channel' => 'email', 'status' => 'sent']);
        Queue::assertNothingPushed();
        $message = PegawaiMessage::firstOrFail();
        $this->assertSame([], $message->attachments);
        Storage::disk('local')->assertDirectoryEmpty('pegawai-messages');
    }

    public function test_whatsapp_requires_consent_and_can_be_recorded_without_mobile_account(): void
    {
        Queue::fake();
        $unit = UnitSekolah::create(['nama' => 'Unit C', 'singkatan' => 'C']);
        $admin = User::factory()->create(['unit_sekolah_id' => $unit->id]);
        $admin->assignRole('admin_unit');
        $target = Pegawai::create(['nama_lengkap' => 'Tanpa Akun', 'status_aktif' => 'aktif', 'no_hp' => '081234567890']);
        $jabatan = Jabatan::firstOrCreate(['nama' => 'Guru Uji'], ['is_guru' => true]);
        $target->units()->attach($unit->id, ['jabatan_id' => $jabatan->id, 'is_primary' => true]);

        $input = ['body' => 'Informasi yayasan', 'send_email' => 0, 'send_whatsapp' => 1, 'target_all' => 0, 'unit_ids' => [$unit->id], 'pegawai_ids' => [$target->id]];
        $this->actingAs($admin, 'web_admin')->post(route('pegawai-messages.store'), $input)
            ->assertSessionHasErrors('pegawai_ids');
        $this->post(route('pegawai-messages.consent', $target), ['consent' => 1, 'source' => 'Formulir tertulis 2026-11-30'])
            ->assertRedirect();
        $this->post(route('pegawai-messages.store'), $input)
            ->assertRedirect(route('pegawai-messages.index'));
        $this->assertDatabaseHas('pegawai_message_deliveries', ['pegawai_id' => $target->id, 'channel' => 'whatsapp', 'destination' => '6281234567890']);
        Queue::assertPushed(SendPegawaiMessageDelivery::class, 1);
    }
}
