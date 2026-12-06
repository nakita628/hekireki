<?php

// The models of test/prisma/eloquent.prisma keyed by a Float, on an in-memory SQLite database: a
// row found by its key, and the relations on the key eager loaded both ways.
declare(strict_types=1);

use App\Keys\Note;
use App\Keys\Reading;

$db = require __DIR__ . '/keys.php';
$db->statement('CREATE TABLE "Reading" ("value" REAL NOT NULL PRIMARY KEY, "label" TEXT NOT NULL)');
$db->statement('CREATE TABLE "Note" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "readingValue" REAL NOT NULL REFERENCES "Reading" ("value"))');
$db->table('Reading')->insert([['value' => 0.25, 'label' => 'Low'], ['value' => 1.5, 'label' => 'High']]);
$db->table('Note')->insert([['readingValue' => 0.25], ['readingValue' => 1.5], ['readingValue' => 1.5]]);

check(Reading::find(1.5)?->label === 'High', 'Reading::find(1.5) did not find the row');
check(Reading::find('0.25')?->label === 'Low', "Reading::find('0.25') did not find the row");
check(Reading::findOrFail(0.25)->label === 'Low', 'Reading::findOrFail(0.25) did not find the row');
check(
    Reading::query()->whereKeyNot(1.5)->pluck('label')->all() === ['Low'],
    'whereKeyNot(1.5) did not leave out the row',
);
check(Reading::findMany([0.25, 1.5])->count() === 2, 'Reading::findMany() of two floats did not find both rows');
check(Reading::findOrFail([0.25, 1.5])->count() === 2, 'Reading::findOrFail() of two floats did not find both rows');

$reading = Reading::find(1.5);
check($reading->value === 1.5, 'the key did not read as a float');
check(Reading::query()->whereKey($reading)->first()?->label === 'High', 'whereKey() of a model did not find the row');

$counts = Reading::with('notes')->orderBy('value')->get()->map(fn (Reading $reading) => $reading->notes->count())->all();
check($counts === [1, 2], 'Reading::with(\'notes\') loaded ' . json_encode($counts) . ', not [1,2]');

$labels = Note::with('reading')->orderBy('id')->get()->map(fn (Note $note) => $note->reading?->label)->all();
check($labels === ['Low', 'High', 'High'], 'Note::with(\'reading\') loaded ' . json_encode($labels));

echo "ok: Float key found and eager loaded\n";
