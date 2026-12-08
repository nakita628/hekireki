<?php

// The models of test/prisma/eloquent.prisma keyed by a DateTime, on an in-memory SQLite database
// holding the dates as Prisma writes them: a row found by a date in the app's time zone, the
// relations on the key eager loaded both ways, and the key as Eloquent's collections take it.
declare(strict_types=1);

use App\Keys\Event;
use App\Keys\Slot;
use App\Keys\Tag;
use App\Keys\Ticket;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

$db = require __DIR__ . '/keys.php';
date_default_timezone_set('Asia/Tokyo');
$db->statement('CREATE TABLE "Event" ("at" DATETIME NOT NULL PRIMARY KEY, "label" TEXT NOT NULL)');
$db->statement('CREATE TABLE "Ticket" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "eventAt" DATETIME NOT NULL REFERENCES "Event" ("at"))');
$db->statement('CREATE TABLE "Tag" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT NOT NULL)');
$db->statement('CREATE TABLE "Slot" ("at" DATETIME NOT NULL PRIMARY KEY, "label" TEXT NOT NULL)');
$db->statement('CREATE TABLE "_SlotToTag" ("A" DATETIME NOT NULL REFERENCES "Slot" ("at"), "B" INTEGER NOT NULL REFERENCES "Tag" ("id"))');
$db->table('Event')->insert([
    ['at' => '2030-01-02T03:04:05.678+00:00', 'label' => 'Opening'],
    ['at' => '2030-01-02T03:04:06.000+00:00', 'label' => 'Closing'],
]);
$db->table('Ticket')->insert([
    ['eventAt' => '2030-01-02T03:04:05.678+00:00'],
    ['eventAt' => '2030-01-02T03:04:06.000+00:00'],
    ['eventAt' => '2030-01-02T03:04:06.000+00:00'],
]);

// 12:04:05.678 in Asia/Tokyo is 03:04:05.678 UTC.
$opening = Carbon::parse('2030-01-02 12:04:05.678');
$closing = Carbon::parse('2030-01-02T03:04:06Z');
check(Event::find($opening)?->label === 'Opening', 'Event::find() of a date in Asia/Tokyo did not find the row');
check(
    Event::find('2030-01-02T03:04:05.678+00:00')?->label === 'Opening',
    'Event::find() of the text the column holds did not find the row',
);
check(Event::findOrFail($closing)->label === 'Closing', 'Event::findOrFail() did not find the row');
check(
    Event::query()->whereKeyNot($opening)->pluck('label')->all() === ['Closing'],
    'whereKeyNot() of a date did not leave out the row',
);
check(Event::findMany([$opening, $closing])->count() === 2, 'Event::findMany() of two dates did not find both rows');
check(Event::findOrFail([$opening, $closing])->count() === 2, 'Event::findOrFail() of two dates did not find both rows');

$event = Event::find($opening);
check($event->at instanceof CarbonInterface && $event->at->equalTo($opening), 'the key did not read as its date');
check(
    $event->getKey() === '2030-01-02T03:04:05.678+00:00',
    'getKey() is ' . json_encode($event->getKey()) . ', not the date as the model writes it',
);
check(Event::query()->whereKey($event)->first()?->label === 'Opening', 'whereKey() of a model did not find the row');
check($event->is(Event::find($opening)), 'is() did not take two reads of the row for one model');
check(Event::all()->fresh()->count() === 2, 'Collection::fresh() did not read the rows again');

$counts = Event::with('tickets')->orderBy('at')->get()->map(fn (Event $event) => $event->tickets->count())->all();
check($counts === [1, 2], 'Event::with(\'tickets\') loaded ' . json_encode($counts) . ', not [1,2]');

$labels = Ticket::with('event')->orderBy('id')->get()->map(fn (Ticket $ticket) => $ticket->event?->label)->all();
check($labels === ['Opening', 'Closing', 'Closing'], 'Ticket::with(\'event\') loaded ' . json_encode($labels));

// Route model binding looks the row up by the route key, the date as the model writes it.
check($event->getRouteKey() === '2030-01-02T03:04:05.678+00:00', 'getRouteKey() is not the date as the model writes it');
check((new Event())->resolveRouteBinding($event->getRouteKey())?->label === 'Opening', 'resolveRouteBinding() did not find the row');

// A model keyed by a DateTime with a many-to-many is left to Eloquent: its key is the text the
// column holds, which the join table's rows are found and written by, from either side.
$db->table('Slot')->insert([['at' => '2030-01-02T03:04:05.678+00:00', 'label' => 'Morning']]);
$db->table('Tag')->insert([['id' => 1, 'name' => 'a'], ['id' => 2, 'name' => 'b']]);
$db->table('_SlotToTag')->insert([['A' => '2030-01-02T03:04:05.678+00:00', 'B' => 1]]);
$slot = Slot::query()->first();
check($slot->getKey() === '2030-01-02T03:04:05.678+00:00', 'the key of a Slot is not the text the column holds');
$slot->tags()->attach(2);
check($slot->tags()->count() === 2, 'the tags of a slot did not load lazily');
Tag::find(1)->slots()->sync([$slot->getKey()]);
check(
    $db->table('_SlotToTag')->where('B', 1)->value('A') === '2030-01-02T03:04:05.678+00:00',
    'sync() from the tag did not write the key as the column holds it',
);
check(Tag::with('slots')->find(2)->slots->count() === 1, 'Tag::with(\'slots\') did not load the slot');

// A key given as a date is written as Prisma writes it, and the row is found by it to be saved again.
$added = Event::create(['at' => Carbon::parse('2030-03-04 05:06:07.089', 'UTC'), 'label' => 'Added']);
check(
    $db->table('Event')->where('label', 'Added')->value('at') === '2030-03-04T05:06:07.089+00:00',
    'Event::create() did not write the key as Prisma writes it',
);
$added->label = 'Renamed';
$added->save();
check(
    Event::find(Carbon::parse('2030-03-04 05:06:07.089', 'UTC'))?->label === 'Renamed',
    'save() of a model created with its key did not update the row',
);

echo "ok: DateTime key found and eager loaded\n";
