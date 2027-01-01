// The requests that the screen needs from Oracle's erpintegrations service, as plain objects. Nothing here sends anything: the server does (fx.mjs).
// Order: 1 hold the dollar payments, 2 upload the file, 3 load it to the interface table, 4 import it as pound payments. Then a person reviews them, and 5 approves and exports.
const PATH = '/fscmRestApi/resources/11.13.18.05/erpintegrations';
export const JOB = { package: '/oracle/apps/ess/financials/fla/finFla/finLeaseShared', name: 'GenerateRevenue' };          // Process Properties and Revenue Lease Actions. With the slash at the start, as Fusion has it
export const LOADER = { package: 'oracle/apps/ess/financials/commonModules/shared/common/interfaceLoader', name: 'InterfaceLoaderController' };          // Load Interface File for Import
export const IMPORT_PROCESS = '170';          // the number of Process Properties and Revenue Lease Actions in that loader
export const ACCOUNT = 'fin/leaseAccounting/import';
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
export const approveRequest = (o) => billing(o, { 14: 'APPROVE', 15: 'YES', 16: 'Y' });          // 15 = export to Receivables, 16 = start AutoInvoice
// Fusion wants a $ after each part of the account.
export function uploadRequest({ name, content, account = ACCOUNT }) {
  if (!/^[\w-]{1,80}\.zip$/.test(String(name ?? ''))) throw wrong('name is missing or wrong'); if (!/^UEsD[A-Za-z0-9+/]+={0,2}$/.test(String(content ?? ''))) throw wrong('content is not a ZIP file');
  return ask({ OperationName: 'uploadFileToUCM', DocumentContent: content, DocumentAccount: account.split('/').map((x) => x.replace(/\$?$/, '$')).join('/'), ContentType: 'zip', FileName: name, DocumentId: null });
}
export function loadRequest({ documentId }) { if (!/^\w{1,40}$/.test(String(documentId ?? ''))) throw wrong('documentId is missing or wrong'); return job(LOADER, { 1: IMPORT_PROCESS, 2: documentId, 3: 'N', 4: 'N' }); }
export const importRequest = ({ buId, loadId }) => job(JOB, { 1: 'IMPORT_REVENUE', 2: 'MISCELLANEOUS_PAYMENT', 3: number('buId', buId), 4: number('loadId', loadId) });          // 4: only the lines of this load
export const statusRequest = (id) => ({ method: 'GET', path: `${PATH}?onlyData=true&finder=ESSJobStatusRF;requestId=${number('id', id)}` });

// the end of a job: ok, warn (finished, but some lines may be refused), bad, or empty while it is still working
export const ending = (status) => { const s = String(status || '').toUpperCase(); return s === 'SUCCEEDED' ? 'ok' : s === 'WARNING' ? 'warn' : /^(ERROR|FAILED|CANCEL|EXPIRED|VALIDATION_FAILED)/.test(s) ? 'bad' : ''; };
