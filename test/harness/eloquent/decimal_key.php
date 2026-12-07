<?php

// The models of test/prisma/eloquent.prisma keyed by a Decimal, on an in-memory SQLite database,
// which hands a decimal over as a float or, without a fraction, an int: a row found by its key,
// and the relations on the key eager loaded both ways.
declare(strict_types=1);

use App\Keys\Item;
use App\Keys\Price;
use App\Keys\Tag;

$db = require __DIR__ . '/keys.php';
$db->statement('CREATE TABLE "Price" ("amount" DECIMAL NOT NULL PRIMARY KEY, "label" TEXT NOT NULL)');
$db->statement('CREATE TABLE "Item" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "priceAmount" DECIMAL NOT NULL REFERENCES "Price" ("amount"))');
$db->statement('CREATE TABLE "Tag" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT NOT NULL)');
$db->statement('CREATE TABLE "_PriceToTag" ("A" DECIMAL NOT NULL REFERENCES "Price" ("amount"), "B" INTEGER NOT NULL REFERENCES "Tag" ("id"))');
$db->table('Price')->insert([['amount' => '1.5', 'label' => 'Low'], ['amount' => '20', 'label' => 'High']]);
$db->table('Item')->insert([['priceAmount' => '1.5'], ['priceAmount' => '20'], ['priceAmount' => '20']]);

check(Price::find('1.5')?->label === 'Low', "Price::find('1.5') did not find the row");
check(Price::find(1.5)?->label === 'Low', 'Price::find(1.5) did not find the row');
check(Price::findOrFail('20')->label === 'High', "Price::findOrFail('20') did not find the row");
check(
    Price::query()->whereKeyNot('1.5')->pluck('label')->all() === ['High'],
    "whereKeyNot('1.5') did not leave out the row",
);
check(Price::findMany(['1.5', 20])->count() === 2, 'Price::findMany() of two decimals did not find both rows');
check(Price::findOrFail([1.5, '20'])->count() === 2, 'Price::findOrFail() of two decimals did not find both rows');

$price = Price::find('1.5');
check($price->amount === '1.5' && $price->getKey() === '1.5', 'the key did not read as the decimal AsDecimal reads');
check(Price::query()->whereKey($price)->first()?->label === 'Low', 'whereKey() of a model did not find the row');

$counts = Price::with('items')->orderBy('amount')->get()->map(fn (Price $price) => $price->items->count())->all();
check($counts === [1, 2], 'Price::with(\'items\') loaded ' . json_encode($counts) . ', not [1,2]');

$labels = Item::with('price')->orderBy('id')->get()->map(fn (Item $item) => $item->price?->label)->all();
check($labels === ['Low', 'High', 'High'], 'Item::with(\'price\') loaded ' . json_encode($labels));

// A many-to-many on the key loads both ways.
$db->table('Tag')->insert([['id' => 1, 'name' => 'a']]);
$db->table('_PriceToTag')->insert([['A' => '1.5', 'B' => 1], ['A' => '20', 'B' => 1]]);
check(Price::find('1.5')->tags->count() === 1, 'the tags of a price did not load lazily');
$tagCounts = Price::with('tags')->orderBy('amount')->get()->map(fn (Price $price) => $price->tags->count())->all();
check($tagCounts === [1, 1], 'Price::with(\'tags\') loaded ' . json_encode($tagCounts));
check(Tag::with('prices')->find(1)->prices->count() === 2, 'Tag::with(\'prices\') did not load both prices');

echo "ok: Decimal key found and eager loaded\n";
