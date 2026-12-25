// ファイル・写真を選ぶ（画像の欄・スクショ取り込み・バックアップの復元で同じものを使う）
//   iPhone でカメラを開くと、画面に置いていない input は途中で捨てられ、撮った写真が届かないことがある。
//   そこで、見えない形で body に置いてから開き、選び終わったとき・キャンセルしたときに片付ける。
//   キャンセルが届かない端末もあるので、残っていた input は次に開くときに消す
//   input は毎回作る（同じ画像やファイルを続けて選べるように）

// display:none にはしない（ファイル選択が開かない・届かないブラウザがあるため）
const HIDDEN_STYLE = 'position:fixed;top:0;left:0;width:1px;height:1px;margin:0;padding:0;border:0;opacity:0;overflow:hidden;pointer-events:none;font-size:16px';

let current = null; // 今 body に置いてある input

// タップの処理の中で、そのまま呼ぶ（前に await を入れると、iPhone では開かない）。
// 1つ以上選んだら onPicked(files)。キャンセルのときは何も呼ばない
export function pickFiles({ accept, multiple = false, onPicked }) {
  current?.remove();
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.style.cssText = HIDDEN_STYLE;
  const cleanup = () => {
    input.remove();
    if (current === input) current = null;
  };
  input.addEventListener('change', () => {
    const files = [...(input.files || [])];
    cleanup();
    if (files.length) onPicked(files);
  }, { once: true });
  input.addEventListener('cancel', cleanup, { once: true });
  current = input;
  document.body.appendChild(input);
  input.click();
}
