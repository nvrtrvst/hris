<?php

namespace App\Http\Controllers;

use App\Models\UnitSekolah;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Inertia\Inertia;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

class UserManagementController extends Controller
{
    public function index(Request $request)
    {
        $search = $request->input('search');
        $query = User::with(['roles', 'unitSekolah']);
        if (! $request->user()->can('view_all_units')) {
            $query->whereDoesntHave('roles', fn ($roles) => $roles->where('name', 'superadmin'));
        }

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%");
            });
        }

        $stats = [
            'total_user' => (clone $query)->count(),
            'total_superadmin' => (clone $query)->role('superadmin')->count(),
            'total_admin_unit' => (clone $query)->role('admin_unit')->count(),
        ];

        $users = $query->paginate(15)->withQueryString();

        return Inertia::render('Users/Index', [
            'users' => $users,
            'filters' => $request->only(['search']),
            'stats' => $stats,
        ]);
    }

    public function create()
    {
        $allRoles = Role::query()
            ->when(! auth()->user()->can('view_all_units'), fn ($query) => $query->where('name', '!=', 'superadmin'))
            ->with('permissions')
            ->orderBy('name')->get();
        $unitSekolah = UnitSekolah::all();

        return Inertia::render('Users/Create', [
            'allRoles' => $allRoles,
            'unitSekolah' => $unitSekolah,
        ]);
    }

    public function store(Request $request)
    {
        $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:users',
            'password' => 'required|string|min:8|confirmed',
            'role' => 'required|string|exists:roles,name',
            'unit_sekolah_id' => 'nullable|exists:unit_sekolah,id',
        ]);

        if ($request->role === 'superadmin' && ! $request->user()->can('view_all_units')) {
            abort(403, 'Hanya Super Admin yang dapat menetapkan role superadmin.');
        }

        $user = User::create([
            'name' => $request->name,
            'email' => $request->email,
            'password' => Hash::make($request->password),
            'role' => $request->role,
            'unit_sekolah_id' => $request->unit_sekolah_id,
        ]);

        $user->assignRole($request->role);

        return redirect()->route('users.index')->with('message', 'User berhasil ditambahkan.');
    }

    public function edit(User $user)
    {
        abort_if($user->hasRole('superadmin') && ! auth()->user()->can('view_all_units'), 403);
        $user->load(['roles', 'permissions', 'unitSekolah']);
        $allPermissions = auth()->user()->can('view_all_units') ? Permission::orderBy('name')->get() : collect();
        $allRoles = Role::query()
            ->when(! auth()->user()->can('view_all_units'), fn ($query) => $query->where('name', '!=', 'superadmin'))
            ->with('permissions')
            ->orderBy('name')->get();

        return Inertia::render('Users/Edit', [
            'userData' => $user, // Avoid conflict with auth.user
            'allPermissions' => $allPermissions,
            'allRoles' => $allRoles,
        ]);
    }

    public function update(Request $request, User $user)
    {
        abort_if($user->hasRole('superadmin') && ! $request->user()->can('view_all_units'), 403);
        $request->validate([
            'role' => 'nullable|string|exists:roles,name',
            'permissions' => 'nullable|array',
            'permissions.*' => 'exists:permissions,name',
            'password' => 'nullable|string|min:8|confirmed',
        ]);

        if ($request->has('role') && $request->role) {
            if ($request->user()->id === $user->id && $request->role !== $user->roles->first()?->name) {
                abort(403, 'Anda tidak dapat mengubah role sendiri.');
            }
            if ($request->role === 'superadmin' && ! $request->user()->can('view_all_units')) {
                abort(403, 'Hanya Super Admin yang dapat menetapkan role superadmin.');
            }
            $user->syncRoles([$request->role]);
            $user->role = $request->role; // Keep the standard role column in sync for fallback
            $user->save();
        }

        if ($request->has('permissions')) {
            if (! $request->user()->can('view_all_units')) {
                abort(403, 'Hanya Super Admin yang dapat mengubah permission langsung.');
            }
            $user->syncPermissions($request->permissions);
        }

        if ($request->filled('password')) {
            $user->password = Hash::make($request->password);
            $user->save();
        }

        return redirect()->route('users.index')->with('message', 'Data user berhasil diperbarui.');
    }
}
