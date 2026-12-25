// シートの中の画像の欄（Add plan / Edit と Memo で同じものを使う）
//   画像そのものは IndexedDB。このシートで追加した物（added）は、保存せずに閉じたら呼ぶ側で消す。
//   前からある画像は、欄から外しても IndexedDB からはすぐ消さない（次に開いたときの片付け app.js に任せる。
//   復元を取り消すときに、前のデータがその画像を使っているかもしれないため）
import { esc } from './dom.js';
import { confirmDelete } from './modal.js';
import { addImageFile, deleteImages, hydrateThumbs } from '../images.js';
import { openImageViewer } from './imageViewer.js';
import { pickFiles } from './filePicker.js';

const LOAD_TIMEOUT_MS = 30000; // これより長くかかる画像は、読み込めなかったことにする（Save が押せないままにならないように）
function withTimeout(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

function html(atts, max, busy) {
  const left = Math.max(0, max - atts.length);
  return `
    <span class="field-label">画像</span>
    ${atts.length ? `<div class="att-grid">
      ${atts.map((a, i) => `
        <div class="att" data-thumb-box>
          <button type="button" class="att-view" data-view="${esc(a.id)}" aria-label="画像を大きく表示（${i + 1}）"><img data-thumb="${esc(a.id)}" alt=""></button>
          <button type="button" class="att-del" data-del="${esc(a.id)}" aria-label="画像を削除（${i + 1}）">×</button>
        </div>`).join('')}
    </div>` : ''}
    ${left ? `<button type="button" class="btn btn-secondary btn-small" data-act-addimg ${busy ? 'disabled' : ''}>＋ 画像を追加</button>` : ''}
    ${busy ? '<p class="hint hint-sheet" role="status">画像を読み込み中…（終わると Save を押せます）</p>' : ''}
    <p class="hint hint-sheet">${max}枚まで。AI には送りません</p>`;
}

export function mountImagesField(box, { initial = [], max, errEl }) {
  let atts = [...initial];
  const added = [];   // このシートで追加した（保存しなければ消す）
  let busy = false;   // 選んだ画像を縮小・保存している間。終わる前に Save すると画像だけ抜けるので、Save を止める
  const setBusy = (v) => {
    busy = v;
    const save = box.closest('.sheet')?.querySelector('[data-act="save"]');
    if (save) save.disabled = v;
  };
  const draw = () => {
    box.innerHTML = html(atts, max, busy);
    hydrateThumbs(box);
  };
  draw();
  box.addEventListener('click', async (e) => {
    const view = e.target.closest('[data-view]');
    if (view) return openImageViewer(view.dataset.view);
    const del = e.target.closest('[data-del]');
    if (del) {
      if (!(await confirmDelete('画像'))) return undefined;
      const id = del.dataset.del;
      atts = atts.filter((a) => a.id !== id);
      if (added.includes(id)) { deleteImages([id]); added.splice(added.indexOf(id), 1); }
      return draw();
    }
    if (e.target.closest('[data-act-addimg]')) {
      pickFiles({ accept: 'image/*', multiple: true, onPicked: async (picked) => {
        const files = picked.slice(0, Math.max(0, max - atts.length));
        if (busy || !files.length) return;
        setBusy(true);
        draw();
        if (errEl) errEl.hidden = true;
        for (const f of files) {
          try {
            const a = await withTimeout(addImageFile(f), LOAD_TIMEOUT_MS);
            atts.push(a);
            added.push(a.id);
          } catch (ex) {
            if (errEl) {
              errEl.textContent = ex && ex.name === 'QuotaExceededError' ? '保存できませんでした（容量がいっぱいです）' : '画像を読み込めませんでした';
              errEl.hidden = false;
            }
          }
          draw();
        }
        setBusy(false);
        draw();
      } });
    }
    return undefined;
  });
  return {
    get atts() { return atts; },
    added,
  };
}
