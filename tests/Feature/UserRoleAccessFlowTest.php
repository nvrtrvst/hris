<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class UserRoleAccessFlowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolePermissionSeeder::class);
    }

    public function test_user_form_shows_permissions_of_available_roles(): void
    {
        $admin = User::factory()->create();
        $admin->assignRole('superadmin');

        $this->actingAs($admin, 'web_admin')->get('/users/create')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Users/Create')
                ->has('allRoles.0.permissions')
                ->etc());
    }

    public function test_changing_role_without_permissions_field_preserves_direct_permissions(): void
    {
        $admin = User::factory()->create();
        $admin->assignRole('superadmin');
        $target = User::factory()->create();
        $target->assignRole('pegawai');
        $target->givePermissionTo('view_dashboard');

        $this->actingAs($admin, 'web_admin')->put("/users/{$target->id}", ['role' => 'admin_unit'])
            ->assertRedirect(route('users.index'));

        $this->assertTrue($target->fresh()->hasDirectPermission('view_dashboard'));
        $this->assertTrue($target->fresh()->hasRole('admin_unit'));
    }
}
