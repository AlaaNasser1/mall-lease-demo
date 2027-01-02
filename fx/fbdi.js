// Makes the file that Fusion imports: FlaRevenueMiscPaymentsInt.csv inside a ZIP. No screen code and no calls here.
import { madeNumber } from './rules.js?v=a1fee6bd';

// The columns of the file, in the order of Oracle's control file FlaRevenueMiscPaymentsInt.ctl (2024/12/20). The control file fills SCHEDULE_TYPE_CODE, MISC_PAYMENT_TYPE_CODE, ACTION_TYPE_CODE
// and the columns after ATTRIBUTE_DATE5 by itself, so they are not in the file. The purpose comes before the type.
const some = (name, n) => Array.from({ length: n }, (_, i) => name + (i + 1));
export const COLUMNS = [
  'INTERFACE_MISC_PAYMENT_ID', 'BU_NAME', 'LEASE_NUMBER', 'ASSET_NUMBER', 'PAYMENT_TEMPLATE_NAME', 'PAYMENT_PURPOSE_CODE', 'PAYMENT_TYPE_CODE', 'BILL_CUSTOMER_ACCOUNT_NUMBER', 'BILL_CUSTOMER_SITE_NUMBER', 'SHIP_CUSTOMER_SITE_NUMBER',
  'PAYMENT_DUE_DATE', 'PAYMENT_AMOUNT', 'CURRENCY_CODE', 'CONVERSION_RATE', ...some('ACCOUNT_CODE_COMBINATION_', 4), 'ORG_ID', 'LEASE_ID', 'BILL_TO_CUSTOMER_ID', 'BILL_TO_SITE_USE_ID', 'SHIP_TO_SITE_USE_ID', 'PAYMENT_TEMPLATE_ID', 'ASSET_ID',
  ...some('ACCOUNT_CCID_', 4), 'CUSTOMER_TRX_TYPE_ID', 'CUSTOMER_TRX_TYPE_NAME', 'CONVERSION_TYPE_CODE', 'MISC_PAYMENT_NUMBER', 'PAYMENT_TERM_NAME', 'PAYMENT_TERM_ID', 'INTERCOMPANY_FLAG', 'PRIMARY_INTENDED_USE', 'TAX_CLASSIFICATION_CODE', 'TAX_INCLUDED_FLAG',
  'PRODUCT_CATEGORY', 'PRODUCT_FISCAL_CLASSIFICATION', 'PRODUCT_TYPE', 'TRX_BUSINESS_CATEGORY', 'USER_DEFINED_FISCAL_CLASS', 'WITHHOLDING_TAX_GROUP_ID', 'WITHHOLDING_TAX_GROUP_NAME', 'DOCUMENT_SUB_TYPE', 'FIRST_PTY_REG_ID', 'FIRST_PTY_REG_NUM', 'THIRD_PTY_REG_ID', 'THIRD_PTY_REG_NUM',
  'IMPORT_REQUEST_ID', 'IMPORT_STATUS_CODE', 'ATTRIBUTE_CATEGORY', ...some('ATTRIBUTE_CHAR', 15), ...some('ATTRIBUTE_NUMBER', 5), ...some('ATTRIBUTE_DATE', 5),
];
const LONGEST = { BU_NAME: 240, LEASE_NUMBER: 30, ASSET_NUMBER: 30, PAYMENT_TEMPLATE_NAME: 300, PAYMENT_PURPOSE_CODE: 30, PAYMENT_TYPE_CODE: 30, BILL_CUSTOMER_ACCOUNT_NUMBER: 30, BILL_CUSTOMER_SITE_NUMBER: 30, SHIP_CUSTOMER_SITE_NUMBER: 30, MISC_PAYMENT_NUMBER: 30, TAX_CLASSIFICATION_CODE: 50 };
const NEEDED = ['INTERFACE_MISC_PAYMENT_ID', 'BU_NAME', 'LEASE_NUMBER', 'PAYMENT_TEMPLATE_NAME', 'PAYMENT_DUE_DATE', 'PAYMENT_AMOUNT', 'CURRENCY_CODE', 'ACCOUNT_CODE_COMBINATION_1', 'ACCOUNT_CODE_COMBINATION_2'];          // the columns with a star in Oracle's template, the id, and the two accounts that Fusion refuses a line without
export const CSV_NAME = 'FlaRevenueMiscPaymentsInt.csv';

// One ready payment of the preview as one line. Pounds are the currency of the ledger, so there is no conversion rate.
// The template name is the one of the held dollar payment, letter by letter, and so are the accounts: 1 = Receivables, 2 = Revenue.
// The tax classification is the one of the dollar payment too. It stays on the payment in Lease Accounting, but Fusion drops it on the way to AutoInvoice, so the approval writes it on the line there (run.js).
// The id of that payment is in two columns, but Fusion gives the payment its own number (Manual-...) and leaves ATTRIBUTE_NUMBER1 empty, so nothing may depend on them.
export const line = (r, bu) => ({
  INTERFACE_MISC_PAYMENT_ID: r.id, BU_NAME: bu, LEASE_NUMBER: r.lease, ASSET_NUMBER: r.asset, PAYMENT_TEMPLATE_NAME: r.template, PAYMENT_PURPOSE_CODE: r.purpose, PAYMENT_TYPE_CODE: r.type,
  BILL_CUSTOMER_ACCOUNT_NUMBER: r.account, BILL_CUSTOMER_SITE_NUMBER: r.billSite, SHIP_CUSTOMER_SITE_NUMBER: r.shipSite, PAYMENT_DUE_DATE: r.due.replace(/-/g, '/'), PAYMENT_AMOUNT: r.pounds.toFixed(2), CURRENCY_CODE: 'EGP',
  ACCOUNT_CODE_COMBINATION_1: r.arAccount, ACCOUNT_CODE_COMBINATION_2: r.revAccount,
  MISC_PAYMENT_NUMBER: madeNumber(r), TAX_CLASSIFICATION_CODE: r.taxCode, ATTRIBUTE_NUMBER1: r.id,
});
// A line stops after its last value. The line end is LF: with CRLF the loader would read the CR as a part of ATTRIBUTE_NUMBER1.
const cell = (v) => /[",\r\n]|^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v, LAST = COLUMNS.indexOf('ATTRIBUTE_NUMBER1') + 1;
export function csv(rows, bu) {
  const seen = new Set(); if (!rows.length) throw new Error('no payments');
  return rows.map((r) => {
    if (r.state !== 'ready') throw new Error(`payment ${r.id} is ${r.state}, not ready`); if (seen.has(r.id)) throw new Error(`payment ${r.id} is here twice`); seen.add(r.id);
    const x = line(r, bu); for (const c of NEEDED) if (!String(x[c] ?? '').trim()) throw new Error(`payment ${r.id} has no ${c}`);
    if (!/^\d{4}\/\d\d\/\d\d$/.test(x.PAYMENT_DUE_DATE)) throw new Error(`payment ${r.id} has a wrong due date`); if (!(r.pounds > 0)) throw new Error(`payment ${r.id} has no amount`); if (!/^\d{1,18}$/.test(r.id)) throw new Error(`payment ${r.id} has a wrong id`);
    for (const [c, max] of Object.entries(LONGEST)) { const v = String(x[c] ?? ''); if (v.length > max || /[\r\n]/.test(v)) throw new Error(`payment ${r.id}: ${c} does not fit`); }
    return COLUMNS.slice(0, LAST).map((c) => cell(String(x[c] ?? ''))).join(',') + '\n';
  }).join('');
}

// A ZIP with one file, stored without compression.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export const crc32 = (b) => { let c = -1; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
export function zip(name, text, at = new Date()) {
  const data = new TextEncoder().encode(text), n = new TextEncoder().encode(name), crc = crc32(data), time = at.getHours() << 11 | at.getMinutes() << 5 | at.getSeconds() >> 1, date = (at.getFullYear() - 1980) << 9 | (at.getMonth() + 1) << 5 | at.getDate();
  const part = (size, put) => { const b = new Uint8Array(size), v = new DataView(b.buffer); put((o, x) => v.setUint16(o, x, true), (o, x) => v.setUint32(o, x, true)); return b; };
  const local = part(30, (w, d) => { d(0, 0x04034b50); w(4, 20); w(6, 0x800); w(10, time); w(12, date); d(14, crc); d(18, data.length); d(22, data.length); w(26, n.length); });
  const entry = part(46, (w, d) => { d(0, 0x02014b50); w(4, 20); w(6, 20); w(8, 0x800); w(12, time); w(14, date); d(16, crc); d(20, data.length); d(24, data.length); w(28, n.length); });
  const end = part(22, (w, d) => { d(0, 0x06054b50); w(8, 1); w(10, 1); d(12, 46 + n.length); d(16, 30 + n.length + data.length); });
  const all = [local, n, data, entry, n, end], out = new Uint8Array(all.reduce((t, b) => t + b.length, 0)); let o = 0; for (const b of all) { out.set(b, o); o += b.length; } return out;
}
