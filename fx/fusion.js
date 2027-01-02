// The requests that the screen needs from the REST services of Oracle, as plain objects. Nothing here sends anything: the server does (fx.mjs).
// Order: 1 hold the dollar payments, 2 upload the file, 3 load it to the interface table, 4 import it as pound payments. Then a person reviews them, 5 approves and exports them,
// 6 the tax code is written on their lines in AutoInvoice, and 7 AutoInvoice makes the invoices.
const REST = '/fscmRestApi/resources/11.13.18.05/', PATH = REST + 'erpintegrations', LINES = REST + 'autoInvoiceInterfaceLines';
export const JOB = { package: '/oracle/apps/ess/financials/fla/finFla/finLeaseShared', name: 'GenerateRevenue' };          // Process Properties and Revenue Lease Actions. With the slash at the start, as Fusion has it
export const LOADER = { package: 'oracle/apps/ess/financials/commonModules/shared/common/interfaceLoader', name: 'InterfaceLoaderController' };          // Load Interface File for Import
export const INVOICER = { package: '/oracle/apps/ess/financials/receivables/transactions/autoInvoices', name: 'AutoInvoiceImportEss' };          // Import AutoInvoice
export const IMPORT_PROCESS = '170';          // the number of Process Properties and Revenue Lease Actions in that loader
export const ACCOUNT = 'fin/leaseAccounting/import';
export const SOURCE = 'ORA_Lease Accounting Transaction';          // the transaction source of every line that Lease Accounting exports
const wrong = (text) => Object.assign(new Error(text), { why: 'input' });
const number = (k, v) => { if (!/^\d{1,18}$/.test(String(v ?? ''))) throw wrong(k + ' is missing or wrong'); return String(v); };
const date = (k, v) => { if (!/^\d{4}-\d\d-\d\d$/.test(String(v ?? '')) || Number.isNaN(Date.parse(v))) throw wrong(k + ' is missing or wrong'); return v; };
const ask = (body) => ({ method: 'POST', path: PATH, body });
// a process takes its arguments by position, counted from 1 here; the ones between are #NULL
const args = (at) => Array.from({ length: Math.max(...Object.keys(at).map(Number)) }, (_, i) => String(at[i + 1] ?? '#NULL')).join(',');
const job = ({ package: p, name }, at) => ask({ OperationName: 'submitESSJobRequest', JobPackageName: p, JobDefName: name, ESSParameters: args(at) });

// 5 is the id of the lease, not its number. Without a lease the process would take the whole business unit, so a lease is a must, and it takes one due date at a time.
const billing = ({ buId, leaseId, due }, more) => job(JOB, { 1: 'BILLING_APPROVAL', 2: 'BILLING_APPROVAL', 3: number('buId', buId), 5: number('leaseId', leaseId), 8: date('due', due), 9: due, ...more });
export const holdRequest = (o) => billing(o, { 14: 'HOLD' });
// 15 = export to Receivables. 16 = start AutoInvoice, and it stays empty: the line of a pound payment comes without its tax code, so the code is written first (real runs on Test were split like this)
export const approveRequest = (o) => billing(o, { 14: 'APPROVE', 15: 'YES' });
// Fusion wants a $ after each part of the account.
export function uploadRequest({ name, content, account = ACCOUNT }) {
  if (!/^[\w-]{1,80}\.zip$/.test(String(name ?? ''))) throw wrong('name is missing or wrong'); if (!/^UEsD[A-Za-z0-9+/]+={0,2}$/.test(String(content ?? ''))) throw wrong('content is not a ZIP file');
  return ask({ OperationName: 'uploadFileToUCM', DocumentContent: content, DocumentAccount: account.split('/').map((x) => x.replace(/\$?$/, '$')).join('/'), ContentType: 'zip', FileName: name, DocumentId: null });
}
export function loadRequest({ documentId }) { if (!/^\w{1,40}$/.test(String(documentId ?? ''))) throw wrong('documentId is missing or wrong'); return job(LOADER, { 1: IMPORT_PROCESS, 2: documentId, 3: 'N', 4: 'N' }); }
export const importRequest = ({ buId, loadId }) => job(JOB, { 1: 'IMPORT_REVENUE', 2: 'MISCELLANEOUS_PAYMENT', 3: number('buId', buId), 4: number('loadId', loadId) });          // 4: only the lines of this load
export const statusRequest = (id) => ({ method: 'GET', path: `${PATH}?onlyData=true&finder=ESSJobStatusRF;requestId=${number('id', id)}` });

// ---- the lines that wait in AutoInvoice ----
const FIELDS = 'InterfaceLineGUID,OrgId,TransactionBatchSource,Description,TransactionDate,CurrencyCode,Amount,TaxCode,InterfaceLineStatus';
export const PAGE = 500;          // the most lines that the service gives in one answer
export const linesRequest = ({ buId, offset = 0 }) => ({ method: 'GET', path: `${LINES}?onlyData=true&limit=${PAGE}&offset=${number('offset', offset)}&fields=${FIELDS}&finder=interfaceLineSearch;OrgId=${number('buId', buId)},TransactionBatchSource=${encodeURIComponent(SOURCE)}` });
// The lines of one answer: only the ones of this business unit and of Lease Accounting, whatever the service gives, and without the ones that are an invoice already (P).
export const linesIn = (items, buId) => items.filter((x) => String(x.OrgId) === String(buId) && x.TransactionBatchSource === SOURCE && x.InterfaceLineStatus !== 'P')
  .map((x) => ({ id: String(x.InterfaceLineGUID ?? ''), text: String(x.Description ?? '').trim(), date: String(x.TransactionDate ?? '').slice(0, 10), currency: x.CurrencyCode || '', amount: Number(x.Amount) || 0, code: x.TaxCode || '' }));
// Only the tax code, and nothing beside it: for lines that do not come from Project Contracts Oracle refuses a change of the transaction type and of the payment terms.
export function taxRequest({ line, code }) {
  if (!/^[0-9A-F]{32}$/i.test(String(line ?? ''))) throw wrong('line is missing or wrong'); if (!/^\S(.{0,48}\S)?$/.test(String(code ?? ''))) throw wrong('code is missing or wrong');
  return { method: 'PATCH', path: `${LINES}/${line}`, body: { TaxCode: code } };
}
// Import AutoInvoice has 24 arguments when it is started by itself. 3 = the default date: the lines of Lease Accounting carry no accounting date, so this one becomes the accounting date of the invoice. It is the date of the lines, and when that month is closed Oracle moves it to an open one by itself (the source is set to Adjust).
// 17 and 18 = from and to transaction date, so the other lines that wait there are left alone. 23 = base due date on transaction date
export const invoiceRequest = ({ buId, date: day }) => job(INVOICER, { 1: number('buId', buId), 2: SOURCE, 3: date('date', day), 17: day, 18: day, 23: 'Y', 24: '#NULL' });

// the end of a job: ok, warn (finished, but some lines may be refused), bad, or empty while it is still working
export const ending = (status) => { const s = String(status || '').toUpperCase(); return s === 'SUCCEEDED' ? 'ok' : s === 'WARNING' ? 'warn' : /^(ERROR|FAILED|CANCEL|EXPIRED|VALIDATION_FAILED)/.test(s) ? 'bad' : ''; };
