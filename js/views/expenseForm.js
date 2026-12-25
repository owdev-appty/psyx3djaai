// 支出の追加・編集のシート
import { store } from '../appStore.js';
import { newId } from '../store.js';
import { esc } from '../ui/dom.js';
import { openSheet, bindChoice, bindMulti, chip } from '../ui/sheet.js';
import { confirmDelete } from '../ui/modal.js';
import { parseAmount, rateFor, foreignToYen, formatYen, paymentsOf, usesAmount, usesMiles, freezeForeign, expenseRate, nextTripRates } from '../logic/money.js';
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, PAYMENTS, PAYMENT_LABELS, YEN, CURRENCIES, currencyLabel } from '../labels.js';
import { onTextInput, NO_AUTOCORRECT } from '../ui/ime.js';

// 選べる通貨：円（初期値）＋ 7つの外貨。一覧にない通貨の支出（古いデータ）は、その通貨も残す
function currencies(extra) {
  const list = [YEN, ...CURRENCIES];
  if (extra && !list.includes(extra)) list.push(extra);
  return list;
}

// expense が null なら追加。preset：追加のときの初期値（予約の「Add to Money」。fromItemId で予約とつなぐ）
export function openExpenseForm(tripId, expense, { onSaved, preset = null } = {}) {
  const isNew = !expense;
  const trip = store.data.trips.find((t) => t.id === tripId);
  if (!trip) return;
  const settings = store.data.settings;
  const e = expense || { title: '', category: null, amountYen: null, miles: null, foreign: null, payment: ['cashcard'], logged: false, approx: false, note: '', ...(preset || {}) };
  const pay0 = paymentsOf(e);
  const cur0 = e.foreign?.currency || YEN;
  const amount0 = e.foreign ? e.foreign.amount : e.amountYen;
  const codes = currencies(cur0);
  const rateOf = (c) => rateFor(c, trip, settings);

  const body = `
    <label class="field">
      <span class="field-label">Title</span>
      <input class="input" name="title" value="${esc(e.title || '')}" autocomplete="off">
    </label>
    <div class="field">
      <span class="field-label">Payment</span>
      <div class="chips" data-group="payment">
        ${PAYMENTS.map((p) => chip(p, PAYMENT_LABELS[p], pay0.includes(p))).join('')}
      </div>
    </div>
    <div data-amount-block ${usesAmount(pay0) ? '' : 'hidden'}>
    <div class="field-row field-row-amount">
      <label class="field">
        <span class="field-label">Amount</span>
        <input class="input mono" name="amount" value="${Number.isFinite(amount0) ? esc(amount0) : ''}" inputmode="decimal" ${NO_AUTOCORRECT}>
      </label>
      <label class="field">
        <span class="field-label">Currency</span>
        <select class="input" name="currency">
          ${codes.map((c) => `<option value="${esc(c)}" ${c === cur0 ? 'selected' : ''}>${esc(currencyLabel(c))}</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="field rate-field" data-rate ${cur0 === YEN ? 'hidden' : ''}>
      <span class="field-label">Rate</span>
      <div class="rate-row">
        <span class="mono">1円 =</span>
        <input class="input mono rate-input" name="rate" inputmode="decimal" ${NO_AUTOCORRECT} value="${esc((e.foreign ? expenseRate(e, trip, settings) : rateOf(cur0)) ?? '')}">
        <span class="mono" data-rate-code>${esc(cur0)}</span>
      </div>
      <p class="hint hint-sheet"><span data-preview></span>この支出の円は、このレートで固定します（あとで Settings のレートを変えても変わりません）</p>
    </div>
    </div>
    <label class="field" data-miles-block ${usesMiles(pay0) ? '' : 'hidden'}>
      <span class="field-label">Miles</span>
      <input class="input mono" name="miles" value="${Number.isFinite(e.miles) ? esc(e.miles) : ''}" inputmode="numeric" ${NO_AUTOCORRECT}>
    </label>
    <div class="field">
      <span class="field-label">Category</span>
      <div class="chips" data-group="category">
        ${EXPENSE_CATEGORIES.map((c) => chip(c, EXPENSE_CATEGORY_LABELS[c], e.category === c)).join('')}
      </div>
    </div>
    <label class="check"><input type="checkbox" name="logged" ${e.logged === true ? 'checked' : ''}>家計簿済</label>
    <label class="check"><input type="checkbox" name="approx" ${e.approx === true ? 'checked' : ''}>概算</label>
    <label class="field">
      <span class="field-label">Note</span>
      <textarea class="input" name="note" rows="2">${esc(e.note || '')}</textarea>
    </label>
    ${isNew ? '' : '<button type="button" class="btn btn-danger-soft btn-block" data-act-delete>Delete</button>'}
    <p class="form-error" role="alert" hidden></p>`;

  openSheet({
    title: isNew ? 'Add expense' : 'Edit',
    body,
    onMount(root, close, focusWhenOpen) {
      const get = (n) => root.querySelector(`[name="${n}"]`);
      const rateBox = root.querySelector('[data-rate]');
      const preview = root.querySelector('[data-preview]');
      // 外貨のとき：円での目安を出す
      const update = () => {
        const c = get('currency').value;
        rateBox.hidden = c === YEN;
        root.querySelector('[data-rate-code]').textContent = c;
        const yen = foreignToYen(parseAmount(get('amount').value), parseAmount(get('rate').value));
        preview.textContent = yen === null ? '' : `≈ ${formatYen(yen)}。`;
      };
      get('currency').addEventListener('change', () => {
        get('rate').value = rateOf(get('currency').value) ?? '';
        update();
      });
      onTextInput(get('amount'), update);
      onTextInput(get('rate'), update);
      update();
      // 支払い（複数）：現金・カード / 補助・クーポンなら Amount、マイルなら Miles の欄を出す
      root._payment = bindMulti(root, 'payment');
      root.querySelector('[data-group="payment"]').addEventListener('click', () => {
        const pays = root._payment.get();
        root.querySelector('[data-amount-block]').hidden = !usesAmount(pays);
        root.querySelector('[data-miles-block]').hidden = !usesMiles(pays);
      });
      root._category = bindChoice(root, 'category', { allowNone: true });
      root.querySelector('[data-act-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDelete(e.title || '（名前なし）'))) return;
        store.update((d) => {
          const t = d.trips.find((x) => x.id === tripId);
          if (t) t.expenses = t.expenses.filter((x) => x.id !== e.id);
        });
        close();
        onSaved?.();
      });
      if (isNew) focusWhenOpen(get('title'));
    },
    onSave(root) {
      const get = (n) => root.querySelector(`[name="${n}"]`);
      const err = root.querySelector('.form-error');
      const fail = (msg, focus) => {
        err.textContent = msg;
        err.hidden = false;
        if (focus) get(focus).focus();
        return false;
      };
      const title = get('title').value.trim();
      if (!title) return fail('タイトルを入れてください', 'title');
      const payments = root._payment.get();
      if (!payments.length) return fail('Payment を選んでください');
      const withAmount = usesAmount(payments);
      const withMiles = usesMiles(payments);
      const currency = get('currency').value;
      // 出ていない欄の値は使わない
      const amount = withAmount ? parseAmount(get('amount').value) : null;
      const miles = withMiles ? parseAmount(get('miles').value) : null;
      if (withAmount && get('amount').value.trim() && amount === null) return fail('金額は数字で入れてください', 'amount');
      if (withMiles && get('miles').value.trim() && miles === null) return fail('マイルは数字で入れてください', 'miles');
      if (withAmount && amount === null) return fail('金額を入れてください', 'amount');
      if (withMiles && miles === null) return fail('マイルを入れてください', 'miles');

      let rate = null;
      if (currency !== YEN && amount !== null) {
        rate = parseAmount(get('rate').value);
        if (!rate) return fail('レートを入れてください（1円あたりの外貨）', 'rate');
      }

      const fields = {
        title,
        category: root._category.get() || 'other',
        payment: payments,
        miles,
        logged: get('logged').checked,
        approx: get('approx').checked,
        note: get('note').value,
      };
      if (currency === YEN || amount === null) {
        fields.amountYen = amount; // マイルだけなら null（円の合計には 0 として入る）
        fields.foreign = null;
      } else {
        // 入れたときのレートで円を固定する（金額・通貨・レートを変えたときだけ計算し直す）
        Object.assign(fields, freezeForeign({ amount, currency, rate }, e));
      }

      store.update((d) => {
        const t = d.trips.find((x) => x.id === tripId);
        if (!t) return;
        // 旅のレート（この旅で次に入れる外貨の支出の初期値）。前の支出の円は変わらない
        if (rate) {
          const own = nextTripRates(t.fxRates, d.settings.fxRates?.[currency], {
            currency, rate, prev: expense, shownRate: expense?.foreign ? expenseRate(expense, trip, settings) : null,
          });
          if (Object.keys(own).length) t.fxRates = own;
          else delete t.fxRates;
        }
        if (isNew) t.expenses.push({ id: newId(), ...fields, ...(e.fromItemId ? { fromItemId: e.fromItemId } : {}) });
        else {
          const i = t.expenses.findIndex((x) => x.id === e.id);
          if (i >= 0) t.expenses[i] = { ...t.expenses[i], ...fields };
        }
      });
      onSaved?.();
      return true;
    },
  });
}

// 家計簿済の切り替え
export function toggleLogged(tripId, expenseId) {
  store.update((d) => {
    const t = d.trips.find((x) => x.id === tripId);
    const x = t?.expenses.find((y) => y.id === expenseId);
    if (x) x.logged = x.logged !== true;
  });
}
