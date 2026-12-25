// v1.6.2：v1.3.1 以降のレビューの直し（Spots をまとめるときの情報、旅のレート、スクショ取り込みのリンク、画像の読み込み中の Save）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergedSpotNote, mergeSpots } from '../js/logic/places.js';
import { spotsTidyDrafts, screenshotDrafts, screenshotSpotDrafts, applyScreenshotDrafts, applyScreenshotSpotDrafts } from '../js/logic/ai.js';
import { nextTripRates } from '../js/logic/money.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const spots = () => [
  { id: 'a', name: 'A', kind: 'food', status: 'want', url: 'https://a.example', hours: '10-18', phone: '', area: '北', note: 'よい店' },
  { id: 'b', name: 'B', kind: 'food', status: 'visited', url: 'https://b.example', hours: '10-18', phone: '02-1', area: '南', note: '朝がよい' },
];

test('Spots をまとめる：残らないリンク・エリアは Note に書く。同じ値・1つだけの値は書かない', () => {
  assert.equal(mergedSpotNote(spots()), 'よい店\n朝がよい\nリンク：https://b.example\nエリア：南');
  assert.equal(mergedSpotNote([{ note: 'リンク：https://b.example', url: 'https://a.example' }, { url: 'https://b.example' }]), 'リンク：https://b.example');
});

test('Spots をまとめる：確認画面の案の Note に出て、保存した後も残る', () => {
  const d = { places: [{ id: 'p', spots: spots() }], trips: [] };
  const { merges } = spotsTidyDrafts({ merges: [{ from: ['SP1', 'SP2'], name: 'A', kind: 'food' }] }, { SP1: 'a', SP2: 'b' }, d.places[0]);
  assert.match(merges[0].note, /リンク：https:\/\/b\.example/);
  mergeSpots(d, 'p', merges[0]);
  const [s] = d.places[0].spots;
  assert.deepEqual([s.url, s.hours, s.phone, s.area], ['https://a.example', '10-18', '02-1', '北']);
  assert.match(s.note, /リンク：https:\/\/b\.example\nエリア：南/);
});

test('旅のレート：前の支出を、通貨もレートも変えずに保存したら変えない', () => {
  const prev = { foreign: { amount: 300000, currency: 'VND', rate: 170 } };
  const save = (own, x) => nextTripRates(own, 165, { currency: 'VND', prev, shownRate: 170, ...x });
  assert.deepEqual(save(undefined, { rate: 170 }), {});
  assert.deepEqual(save({ VND: 160 }, { rate: 170 }), { VND: 160 });
  assert.deepEqual(save({}, { rate: 172 }), { VND: 172 });
  assert.deepEqual(save({ VND: 160 }, { rate: 165 }), {});
});

test('旅のレート：新しい支出は、今までどおり旅のレートになる（設定と同じなら消す）', () => {
  assert.deepEqual(nextTripRates({}, 165, { currency: 'VND', rate: 170 }), { VND: 170 });
  assert.deepEqual(nextTripRates({ VND: 170 }, 165, { currency: 'VND', rate: 165 }), {});
});

const LONG = 'https://www.tiktok.com/@x/video/7301234567890123456';
const trip = () => ({ id: 't', placeIds: [], days: [], unscheduled: [] });
const id = () => 'x';
const itemsOf = (t) => t.unscheduled;

test('スクショ取り込み：リンクの中の長い数字を消さない（お店・予約・候補）', () => {
  const [s] = screenshotSpotDrafts({ spots: [{ name: 'A', kind: 'food', url: LONG }] }, trip(), []);
  assert.equal(s.url, LONG);
  const t = trip();
  applyScreenshotSpotDrafts({ trips: [t], places: [] }, 't', [s], id, itemsOf);
  const [b] = screenshotDrafts({ bookings: [{ title: 'B', kind: 'activity', url: LONG }] }, t);
  applyScreenshotDrafts(t, [b, { ...b, mode: 'candidate' }], {}, id, itemsOf);
  assert.deepEqual([...t.unscheduled, ...t.candidates].map((x) => x.url), [LONG, LONG, LONG]);
});

test('スクショ取り込み：AI の結果のリンクに予約番号・メールアドレスがあれば使わない。文の中のカード番号は今までどおり消す', () => {
  const url = (u) => screenshotSpotDrafts({ spots: [{ name: 'A', url: u }] }, trip(), [])[0].url;
  assert.equal(url('https://example.com/?pnr=ABC123'), '');
  assert.equal(url('https://example.com/?m=a@example.com'), '');
  const [s] = screenshotSpotDrafts({ spots: [{ name: 'A', note: 'カード 4111 1111 1111 1111' }] }, trip(), []);
  assert.doesNotMatch(s.note, /4111/);
});

test('画像の欄：読み込みの間は Save を止め、終わったら必ず戻す', () => {
  const src = read('js/ui/imagesField.js');
  assert.match(src, /save\.disabled = v/);
  assert.match(src, /setBusy\(true\);[\s\S]*withTimeout\(addImageFile\(f\)[\s\S]*setBusy\(false\);/);
});
