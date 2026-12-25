// お金の計算（画面と分けた純粋な関数）
import { nights, isDated } from './trips.js';
import { parseISODate } from './dates.js';
import { EXPENSE_CATEGORIES, PAYMENTS } from '../labels.js';

// 外貨 → 円。rate は「1円あたりの外貨」（例：VND 170 → 1円 = 170ドン）
export function foreignToYen(amount, rate) {
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(amount / rate);
}

// 旅のレート（旅ごとに変えたもの）→ 設定のレート
export function rateFor(currency, trip, settings) {
  const own = trip?.fxRates?.[currency];
  if (Number.isFinite(own) && own > 0) return own;
  const base = settings?.fxRates?.[currency];
  return Number.isFinite(base) && base > 0 ? base : null;
}

// 支払い（複数選べる）。古いデータは文字1つ（'miles' など）なので、どちらも配列にして読む。
// 何もなければ「現金・カード」
export function paymentsOf(e) {
  const raw = Array.isArray(e?.payment) ? e.payment : e?.payment != null ? [e.payment] : [];
  const list = PAYMENTS.filter((p) => raw.includes(p)); // 決まった順番で、重なりなし
  return list.length ? list : ['cashcard'];
}

// 金額（円・外貨）を使う支払いか / マイルを使う支払いか
export const usesAmount = (payments) => payments.includes('cashcard') || payments.includes('subsidy');
export const usesMiles = (payments) => payments.includes('miles');

// 1件の支出の円。amountYen があればそれ（記録した円）、なければ外貨からレートで換算
export function expenseYen(e, trip, settings) {
  if (Number.isFinite(e?.amountYen)) return e.amountYen;
  if (e?.foreign && Number.isFinite(e.foreign.amount)) {
    return foreignToYen(e.foreign.amount, rateFor(e.foreign.currency, trip, settings));
  }
  return null;
}

export function tripTotals(trip, settings) {
  let yen = 0, miles = 0;
  for (const e of trip?.expenses || []) {
    yen += expenseYen(e, trip, settings) ?? 0;
    if (Number.isFinite(e?.miles)) miles += e.miles;
  }
  return { yen, miles };
}

// 1泊あたり（円）。泊数がない・日帰りなら null
export function perNight(trip, settings) {
  const n = nights(trip);
  if (!n) return null;
  return Math.round(tripTotals(trip, settings).yen / n);
}

// 分類ごとの合計。6つの分類をいつも同じ順で返す（知らない分類は「その他」に入れる）
export function byCategory(trip, settings) {
  const sums = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, 0]));
  for (const e of trip?.expenses || []) {
    const c = EXPENSE_CATEGORIES.includes(e?.category) ? e.category : 'other';
    sums[c] += expenseYen(e, trip, settings) ?? 0;
  }
  return EXPENSE_CATEGORIES.map((category) => ({ category, yen: sums[category] }));
}

// メモに書いてあった合計が、計算した合計と違うときだけその値を返す
export function memoTotalDiff(trip, settings) {
  const memo = trip?.memoTotalYen;
  if (!Number.isFinite(memo)) return null;
  return memo === tripTotals(trip, settings).yen ? null : memo;
}

export const unloggedCount = (trip) => (trip?.expenses || []).filter((e) => e && e.logged !== true).length;

// 旅の支出をすべて家計簿済にする。済にした件数を返す
export function markAllLogged(trip) {
  let n = 0;
  for (const e of trip?.expenses || []) {
    if (e && e.logged !== true) { e.logged = true; n += 1; }
  }
  return n;
}

// 年ごとの合計（旅の開始日の年）。新しい年から。日程未定の旅は「日程未定」
export function totalsByYear(trips, settings) {
  const map = new Map();
  for (const t of trips || []) {
    if (!(t.expenses || []).length) continue;
    const key = parseISODate(t.startDate)?.y?.toString() ?? '日程未定';
    const cur = map.get(key) || { year: key, yen: 0, miles: 0, trips: 0 };
    const { yen, miles } = tripTotals(t, settings);
    cur.yen += yen; cur.miles += miles; cur.trips += 1;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => (a.year === '日程未定' ? 1 : b.year === '日程未定' ? -1 : b.year.localeCompare(a.year)));
}

// 比べられる旅：日程があり、1泊以上で、支出があり、行かなかった旅ではないもの
const comparable = (t) => t.status !== 'cancelled' && isDated(t) && nights(t) > 0 && (t.expenses || []).length > 0;
// 終わった旅（Done、または最終日を過ぎた）。まだ支出が増えるかもしれない旅は比べない
const finished = (t, today) => t.status === 'done' || (isDated(t) && t.endDate < today);

function tripRow(t, settings) {
  const n = nights(t);
  const { yen, miles } = tripTotals(t, settings);
  return { trip: t, nights: n, yen, miles, perNight: Math.round(yen / n) };
}

// 同じ場所の終わった旅と1泊あたりを比べる。その旅自身も（比べられる形なら）入れる（current: true）。新しい順
export function compareSamePlace(trip, trips, settings, today) {
  const placeIds = new Set(trip?.placeIds || []);
  if (!placeIds.size) return [];
  const others = (trips || []).filter((t) => t.id !== trip.id && (t.placeIds || []).some((p) => placeIds.has(p)) && comparable(t) && finished(t, today));
  if (!others.length) return [];
  const rows = [...(comparable(trip) ? [trip] : []), ...others]
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .map((t) => ({ ...tripRow(t, settings), current: t.id === trip.id }));
  return rows;
}

// 場所ごとの1泊あたり（By place）。
//   回数・泊数 … その場所の終わった旅（日程があり1泊以上、行かなかった旅は除く）すべての数。お金が未登録の旅も入れる
//   合計・1泊  … お金が登録されている旅（円の合計が0より大きい旅）だけで計算する
//   usedNights … 合計・1泊の計算に使った旅の泊数の合計
//   お金が登録された旅が1件もなければ yen と perNight は null。1泊あたりの高い順（null は最後）
export function perNightByPlace(trips, places, settings, today) {
  const out = [];
  for (const p of places || []) {
    const list = (trips || []).filter((t) => (t.placeIds || []).includes(p.id) && t.status !== 'cancelled' && isDated(t) && nights(t) > 0 && finished(t, today));
    if (!list.length) continue;
    let allNights = 0, usedNights = 0, yen = 0, paid = 0;
    for (const t of list) {
      const n = nights(t);
      const y = tripTotals(t, settings).yen;
      allNights += n;
      if (y > 0) { paid += 1; usedNights += n; yen += y; }
    }
    out.push({
      place: p, trips: list.length, nights: allNights, usedNights,
      paidTrips: paid, allPaid: paid === list.length,
      yen: paid ? yen : null, perNight: paid ? Math.round(yen / usedNights) : null,
    });
  }
  return out.sort((a, b) => (b.perNight ?? -1) - (a.perNight ?? -1));
}

// By place の1行：「4回・29泊（計算に使用 22泊）・合計448,314円 ／ 1泊 20,378円」
//   全部の旅にお金が登録されていれば（計算に使用 ◯泊）は出さない。1件もなければ合計と1泊は出さない
export function placeMoneyLine(row) {
  let s = `${row.trips}回・${row.nights}泊`;
  if (row.perNight === null) return s;
  if (!row.allPaid) s += `（計算に使用 ${row.usedNights}泊）`;
  return `${s}・合計${formatYen(row.yen)} ／ 1泊 ${formatYen(row.perNight)}`;
}

// 入力された金額を数にする。"1,765" や全角数字も受け付ける。空や数でなければ null
export function parseAmount(s) {
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const t = String(s ?? '')
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[,，\s円]/g, '');
  if (!t || !/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

// 98025 → "98,025円"
export function formatYen(n) {
  return `${Math.round(n || 0).toLocaleString('ja-JP')}円`;
}

export function formatMiles(n) {
  return `${Math.round(n || 0).toLocaleString('en-US')} mi`;
}

// 外貨の記号。ないものは "300 XXX" の形
const SYMBOLS = { VND: '₫', USD: '$', EUR: '€', KRW: '₩', TWD: 'NT$', THB: '฿', HKD: 'HK$', SGD: 'S$', CNY: '元', GBP: '£', PHP: '₱', MYR: 'RM', IDR: 'Rp', AUD: 'A$' };
const PREFIX = new Set(['USD', 'EUR', 'TWD', 'HKD', 'SGD', 'GBP', 'PHP', 'MYR', 'IDR', 'AUD']);

// 300000, 'VND' → "300,000₫"
export function formatForeign(amount, currency) {
  const n = Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const sym = SYMBOLS[currency];
  if (!sym) return `${n} ${currency}`;
  return PREFIX.has(currency) ? `${sym}${n}` : `${n}${sym}`;
}

// 支出の金額の表示："1,000円"、外貨は "300,000₫ ≈ 1,765円"
export function expenseAmountText(e, trip, settings) {
  const yen = expenseYen(e, trip, settings);
  if (e?.foreign && Number.isFinite(e.foreign.amount)) {
    const f = formatForeign(e.foreign.amount, e.foreign.currency);
    return yen === null ? f : `${f} ≈ ${formatYen(yen)}`;
  }
  return yen === null ? '' : formatYen(yen);
}

// ---------- 予約の料金を Money に ----------
const TRANSPORT_KINDS = ['flight', 'train', 'bus', 'ferry', 'car'];

// 予約（予定の booking）から、Add expense の下書きを作る。fromItemId で予約とつなぐ（二重に数えないため）
export function expensePresetFromItem(item) {
  const b = item?.booking || {};
  const yen = Number.isFinite(b.priceYen) ? b.priceYen : null;
  const miles = Number.isFinite(b.miles) && b.miles > 0 ? b.miles : null;
  return {
    title: item?.title || '',
    category: item?.kind === 'stay' ? 'stay' : TRANSPORT_KINDS.includes(item?.kind) ? 'transport' : 'other',
    amountYen: yen,
    miles,
    payment: [...(yen !== null || miles === null ? ['cashcard'] : []), ...(miles !== null ? ['miles'] : [])],
    fromItemId: item?.id || null,
  };
}

// その予約から入れた支出（なければ null）
export function expenseOfItem(trip, itemId) {
  return (trip?.expenses || []).find((e) => e.fromItemId && e.fromItemId === itemId) || null;
}

// 候補：Price（円）があれば安い順。Price のない候補は後ろに、元の順番のまま
export function sortCandidatesByPrice(list) {
  const priced = (list || []).filter((c) => Number.isFinite(c.priceYen)).sort((a, b) => a.priceYen - b.priceYen);
  return [...priced, ...(list || []).filter((c) => !Number.isFinite(c.priceYen))];
}

// Add to Money を出すか：料金かマイルがあり、まだその予約から支出を入れていない
export function canAddToMoney(trip, item) {
  const b = item?.booking || {};
  const has = Number.isFinite(b.priceYen) || (Number.isFinite(b.miles) && b.miles > 0);
  return has && !expenseOfItem(trip, item?.id);
}

// 「Money に入れました（18,000円 + 15,000 mi）」の（）の中。マイルだけなら mi だけ
export function moneyLinkedText(expense) {
  const parts = [];
  if (Number.isFinite(expense?.amountYen) && (expense.amountYen || !expense.miles)) parts.push(formatYen(expense.amountYen));
  if (Number.isFinite(expense?.miles) && expense.miles) parts.push(formatMiles(expense.miles));
  return parts.join(' + ') || formatYen(0);
}

// ---------- 外貨の支出は、入れたときのレートで円を固定する（v1.4.0） ----------
// 支出ごとに foreign.rate（1円あたりの外貨）と amountYen を保存する。Settings や旅のレートは「新しく入れる支出の初期値」だけ。
// 金額・通貨・レートが前と同じなら、前の円をそのまま使う（変えたときだけ計算し直す）
export function freezeForeign({ amount, currency, rate }, prev = null) {
  const foreign = { amount, currency, rate };
  const same = prev?.foreign && prev.foreign.amount === amount && prev.foreign.currency === currency
    && savedRate(prev) === rate;
  const amountYen = same && Number.isFinite(prev.amountYen) ? prev.amountYen : foreignToYen(amount, rate);
  return { foreign, amountYen };
}

// 支出に保存してあるレート。レートがなく円だけある前のデータは、金額と円から逆に出す（小数4桁まで）
export function savedRate(e) {
  const own = e?.foreign?.rate;
  if (Number.isFinite(own) && own > 0) return own;
  const amt = e?.foreign?.amount;
  if (Number.isFinite(amt) && Number.isFinite(e?.amountYen) && e.amountYen > 0) return Math.round((amt / e.amountYen) * 10000) / 10000;
  return null;
}

// その支出のレート（保存したレート → 旅のレート → Settings のレート）。Edit の Rate の欄の初期値
export function expenseRate(e, trip, settings) {
  return savedRate(e) ?? rateFor(e?.foreign?.currency, trip, settings);
}

// 支出を保存したあとの、旅のレート（この旅で次に入れる外貨の支出の初期値）。設定と同じなら消す。
// 前からある支出を、通貨もレートも変えずに保存したとき（Note だけ直したなど）は、旅のレートを変えない
//   prev：直す前の支出（新しい支出なら null）。shownRate：開いたときに Rate の欄に出したレート
export function nextTripRates(own, base, { currency, rate, prev = null, shownRate = null }) {
  const out = { ...(own || {}) };
  if (!rate || (prev?.foreign?.currency === currency && rate === shownRate)) return out;
  if (rate === base) delete out[currency];
  else out[currency] = rate;
  return out;
}

// 前からある外貨の支出（円がまだ決まっていないもの）を、今のレートで固定する。読み込みのときに1回。戻り値：固定した件数
export function freezeTripExpenses(trip, settings) {
  let n = 0;
  for (const e of trip?.expenses || []) {
    if (!e?.foreign || !Number.isFinite(e.foreign.amount) || Number.isFinite(e.amountYen)) continue;
    const rate = rateFor(e.foreign.currency, trip, settings);
    if (!rate) continue;
    e.foreign = { ...e.foreign, rate };
    e.amountYen = foreignToYen(e.foreign.amount, rate);
    n++;
  }
  return n;
}

