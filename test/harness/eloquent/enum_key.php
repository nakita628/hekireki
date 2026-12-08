<?php

// The models of test/prisma/eloquent.prisma keyed by an enum, on an in-memory SQLite database: a
// row found by an enum case, and the relations on an enum key eager loaded both ways.
declare(strict_types=1);

use App\Keys\Role;
use App\Keys\RoleCode;
use App\Keys\User;

$db = require __DIR__ . '/keys.php';
$db->statement('CREATE TABLE "Role" ("code" TEXT NOT NULL PRIMARY KEY, "label" TEXT NOT NULL)');
$db->statement('CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "roleCode" TEXT NOT NULL REFERENCES "Role" ("code"))');
$db->table('Role')->insert([['code' => 'ADMIN', 'label' => 'Admin'], ['code' => 'MEMBER', 'label' => 'Member']]);
$db->table('User')->insert([['roleCode' => 'ADMIN'], ['roleCode' => 'MEMBER'], ['roleCode' => 'MEMBER']]);

check(Role::find(RoleCode::ADMIN)?->label === 'Admin', 'Role::find(RoleCode::ADMIN) did not find the row');
check(Role::findOrFail(RoleCode::MEMBER)->label === 'Member', 'Role::findOrFail(RoleCode::MEMBER) did not find the row');
check(
    Role::query()->whereKeyNot(RoleCode::ADMIN)->pluck('code')->all() === ['MEMBER'],
    'whereKeyNot(RoleCode::ADMIN) did not leave out the row',
);
check(Role::find('ADMIN')?->label === 'Admin', "Role::find('ADMIN') did not find the row");
check(
    Role::findMany([RoleCode::ADMIN, RoleCode::MEMBER])->count() === 2,
    'Role::findMany() of two cases did not find both rows',
);
check(
    Role::findOrFail([RoleCode::ADMIN, RoleCode::MEMBER])->count() === 2,
    'Role::findOrFail() of two cases did not find both rows',
);
// A model made with a case holds the case as its key: the key column has no cast.
$admin = new Role(['code' => RoleCode::ADMIN]);
check(Role::query()->whereKey($admin)->first()?->label === 'Admin', 'whereKey() of a model made with a case did not find the row');
check(
    Role::query()->whereKeyNot($admin)->pluck('code')->all() === ['MEMBER'],
    'whereKeyNot() of a model made with a case did not leave out the row',
);

$counts = Role::with('users')->orderBy('code')->get()->map(fn (Role $role) => $role->users->count())->all();
check($counts === [1, 2], 'Role::with(\'users\') loaded ' . json_encode($counts) . ', not [1,2]');

$labels = User::with('role')->orderBy('id')->get()->map(fn (User $user) => $user->role?->label)->all();
check($labels === ['Admin', 'Member', 'Member'], 'User::with(\'role\') loaded ' . json_encode($labels));

echo "ok: enum key found and eager loaded\n";
