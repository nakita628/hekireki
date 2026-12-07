<?php

// The models of test/prisma/eloquent.prisma keyed by a DateTime, on an in-memory SQLite database
// holding the dates as Prisma writes them: a row found by a date in the app's time zone, the
// relations on the key eager loaded both ways, and the key as Eloquent's collections take it.
declare(strict_types=1);

use App\Keys\Event;
use App\Keys\Tag;
use App\Keys\Ticket;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

$db = require __DIR__ . '/keys.php';
date_default_timezone_set('Asia/Tokyo');
$db->statement('CREATE TABLE "Event" ("at" DATETIME NOT NULL PRIMARY KEY, "label" TEXT NOT NULL)');
$db->statement('CREATE TABLE "Ticket" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "eventAt" DATETIME NOT NULL REFERENCES "Event" ("at"))');
$db->statement('CREATE TABLE "Tag" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT NOT NULL)');
$db->statement('CREATE TABLE "_EventToTag" ("A" DATETIME NOT NULL REFERENCES "Event" ("at"), "B" INTEGER NOT NULL REFERENCES "Tag" ("id"))');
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

// The join table of a many-to-many holds the key as Prisma writes it, from either side.
$db->table('Tag')->insert([['id' => 1, 'name' => 'a'], ['id' => 2, 'name' => 'b']]);
$db->table('_EventToTag')->insert([['A' => '2030-01-02T03:04:05.678+00:00', 'B' => 1]]);
$event->tags()->attach(2);
check(
    $db->table('_EventToTag')->where('B', 2)->value('A') === '2030-01-02T03:04:05.678+00:00',
    'attach() did not write the key as Prisma writes it',
);
check($event->tags()->count() === 2, 'the tags of an event did not load lazily');
check(Event::with('tags')->find($opening)->tags->count() === 2, 'Event::with(\'tags\') did not load both tags');
check(Tag::with('events')->find(2)->events->count() === 1, 'Tag::with(\'events\') did not load the event');
Tag::find(1)->events()->detach($event);
Tag::find(1)->events()->attach(Event::find($closing));
check(
    $db->table('_EventToTag')->where('B', 1)->value('A') === '2030-01-02T03:04:06.000+00:00',
    'detach() and attach() from the tag did not write the key as Prisma writes it',
);
check(Event::whereHas('tags')->count() === 2, 'whereHas() of the tags did not find both events');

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
