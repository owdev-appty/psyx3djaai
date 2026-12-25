// v1.6.1：ファイル・写真を選ぶ処理を1つにまとめ、input を body に置いてから開く（「写真を撮る」の直し）
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../js/version.js';
import { pickFiles } from '../js/ui/filePicker.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// 必要な分だけの、にせの document
let placed;
let clicks;
class FakeInput extends EventTarget {
  style = {};
  files = [];
  setAttribute() {}
  remove() { placed = placed.filter((x) => x !== this); }
  click() { clicks.push({ input: this, inBody: placed.includes(this) }); }
  finish(type, files = []) { this.files = files; this.dispatchEvent(new Event(type)); }
}
beforeEach(() => {
  placed = [];
  clicks = [];
  globalThis.document = { createElement: () => new FakeInput(), body: { appendChild: (el) => placed.push(el) } };
});

test('pickFiles：body に置いてから、待たずにその場で click する', () => {
  pickFiles({ accept: 'image/*', multiple: true, onPicked() {} });
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].inBody, true);
  const { input } = clicks[0];
  assert.deepEqual([input.type, input.accept, input.multiple], ['file', 'image/*', true]);
  assert.match(input.style.cssText, /opacity:0/);
  input.finish('cancel');
});

test('pickFiles：選んだら渡して片付ける。同じファイルを続けて選べる', () => {
  const got = [];
  for (let i = 0; i < 2; i++) {
    pickFiles({ accept: 'image/*', onPicked: (files) => got.push(files) });
    clicks[i].input.finish('change', ['a.jpg']);
    assert.equal(placed.length, 0);
  }
  assert.deepEqual(got, [['a.jpg'], ['a.jpg']]);
  assert.notEqual(clicks[0].input, clicks[1].input);
});

test('pickFiles：キャンセルしたら、何も渡さずに片付ける', () => {
  let called = 0;
  pickFiles({ accept: 'image/*', onPicked: () => { called += 1; } });
  clicks[0].input.finish('cancel');
  assert.equal(placed.length, 0);
  assert.equal(called, 0);
});

test('pickFiles：キャンセルが届かなくても、次に開くときに古い input を消す', () => {
  pickFiles({ accept: 'image/*', onPicked() {} });
  pickFiles({ accept: 'image/*', onPicked() {} });
  assert.deepEqual(placed, [clicks[1].input]);
  clicks[1].input.finish('cancel');
});

test('起動の後に入れた画像は、保存する前に片付けで消さない', () => {
  const src = read('js/images.js');
  assert.match(src, /putImage = \(rec\) => \{\s*addedNow\.add\(rec\.id\)/);
  assert.match(src, /new Set\(\[\.\.\.referenced, \.\.\.addedNow\]\)/);
});

test('ファイルを選ぶ3か所は pickFiles を使う（自分で input を作らない）、版と SW', () => {
  for (const f of ['js/ui/imagesField.js', 'js/views/aiScreenshot.js', 'js/backupActions.js']) {
    assert.match(read(f), /pickFiles\(\{/, f);
    assert.doesNotMatch(read(f), /type = 'file'/, f);
  }
  assert.equal(VERSION, '1.6.1');
  assert.match(read('sw.js'), /VERSION = '1\.6\.1'/);
});
