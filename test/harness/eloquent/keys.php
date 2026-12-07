<?php

// What each *_key.php script runs on: the models of test/prisma/eloquent.prisma, loaded from keys/
// as Composer's PSR-4 autoloading would load them, and an in-memory SQLite database, whose
// connection this returns. check() ends the script with a message where a check fails.
declare(strict_types=1);

require __DIR__ . '/vendor/autoload.php';

use Illuminate\Database\Capsule\Manager as Capsule;

spl_autoload_register(function (string $class): void {
    $file = __DIR__ . '/keys/' . substr($class, strlen('App\\Keys\\')) . '.php';
    if (str_starts_with($class, 'App\\Keys\\') && is_file($file)) {
        require_once $file;
    }
});

$capsule = new Capsule();
$capsule->addConnection(['driver' => 'sqlite', 'database' => ':memory:']);
$capsule->setAsGlobal();
$capsule->bootEloquent();

function check(bool $ok, string $what): void
{
    if (!$ok) {
        fwrite(STDERR, "{$what}\n");
        exit(1);
    }
}

return $capsule->getConnection();
