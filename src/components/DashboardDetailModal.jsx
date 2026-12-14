import Modal from "./Modal.jsx";
import DataTable from "./DataTable.jsx";
import { money, dateTR, cashTotal, categoryLabel, supplierPaymentMethodLabel, financialDebtTypeLabel, readFinancialRemaining, readInstallmentRemaining, installmentStatusLabel, walletTransactionTypeLabel, bankTransactionTypeLabel } from "../utils/format.js";

const sum = (rows, read) => rows.reduce((s,r) => s + Number(read(r) || 0), 0);
const cents = value => Math.round(Number(value || 0) * 100);
export function profitRows(rows, from, to) {
  const days = new Map();
  for (const row of rows) {
    const day = String(row.report_date || "").slice(0,10);
    if (!day || day < from || day > to) continue;
    const old = days.get(day) || { id: day, day, cash: 0, pos: 0, outflow: 0 };
    old.cash += cents(row.cash_amount); old.pos += cents(row.pos_amount); old.outflow += cents(row.qr_amount);
    days.set(day, old);
  }
  return [...days.values()].sort((a,b) => a.day.localeCompare(b.day)).map(row => {
    const revenue = row.cash + row.pos;
    return { ...row, cash: row.cash/100, pos: row.pos/100, outflow: row.outflow/100, revenue: revenue/100, gross: Math.round(revenue*0.25)/100, net: Math.round(revenue*0.10)/100 };
  });
}
export const profitTotals = rows => Object.fromEntries(["revenue","gross","net","outflow"].map(key => [key, sum(rows,r=>cents(r[key]))/100]));
const currency = (key,header,read = r=>r[key]) => ({ key,header,align:"right",render:r=>money(read(r)) });
const date = (key,header="Tarih") => ({key,header,render:r=>dateTR(r[key])});
const col = (key,header,render) => ({key,header,...(render?{render}:{})});
const label = (row) => row.name || row.title || row.bank_name || "—";
function Table({rows,columns}) { return <DataTable rows={rows || []} columns={columns} emptyText="Kayıt bulunamadı." />; }
function Total({label,value}) { return <div className="expense-detail-total"><span>{label}</span><strong>{money(value)}</strong></div>; }
export default function DashboardDetailModal({ detail, onClose }) {
  if (!detail) return null;
  const {kind, title, value, rows=[], extra=[], loading, error, link, note} = detail;
  const profit = kind === "profit" || kind === "revenue";
  const totals = profit ? profitTotals(rows) : null;
  let columns=[];
  if(kind==="expenses") columns=[date("expense_date"),col("category","Kategori",r=>r.supplier_name?"Firma ödemesi":categoryLabel(r.category)),col("payment_method","Ödeme",r=>supplierPaymentMethodLabel(r.payment_method)),currency("amount","Tutar"),col("note","Açıklama",r=>[r.supplier_name,r.note].filter(Boolean).join(" — ")||"—")];
  if(kind==="suppliers" || kind==="employees") columns=[col("name",kind==="suppliers"?"Firma":"Personel",label),col("phone","Telefon"),currency("balance","Bakiye",r=>r.current_debt??r.debt??r.salary_debt??r.balance),col("actions","İşlem",r=><a href={kind==="suppliers"?"/firmalar/"+r.id:"/personel/"+r.id}>Detay</a>)];
  if(kind==="debts") columns=[col("institution","Kurum"),col("title","Başlık"),col("debt_type","Tür",r=>financialDebtTypeLabel(r.debt_type)),currency("remaining","Kalan borç",readFinancialRemaining),col("actions","İşlem",r=><a href={"/finans-borclari/"+r.id}>Detay</a>)];
  if(kind==="installments") columns=[col("institution","Kurum",r=>r.debt?.institution||r.institution),col("title","Başlık",r=>r.debt?.title||r.title),col("installment_no","Taksit"),date("due_date","Vade"),currency("remaining","Kalan",readInstallmentRemaining),col("status","Durum",r=>installmentStatusLabel(r.status)),col("actions","İşlem",r=><a href={"/finans-borclari/"+(r.financial_debt_id||r.debt_id||r.debt?.id)}>Detay</a>)];
  if(kind==="wallet") columns=[date("transaction_date"),col("type","İşlem",r=>walletTransactionTypeLabel(r.transaction_type||r.type)),currency("amount","Tutar"),currency("balance_after","İşlem sonrası",r=>r.balance_after??r.current_balance),col("note","Açıklama")];
  if(kind==="bank") columns=[col("name","Hesap",r=>r.name||r.account_name||r.bank_name),col("bank_name","Banka"),currency("balance","Bakiye",r=>r.current_balance??r.balance??r.opening_balance)];
  return <Modal title={title} open onClose={onClose} cardClassName="dashboard-detail-modal">
    {loading ? <div className="state-box">Yükleniyor...</div> : error ? <div className="state-box" role="alert">{error}</div> : <>
      {note && <p className="analysis-note">{note}</p>}
      {profit ? <>
        <div className="dashboard-detail-summary">
          <Total label="Kayıtlı günlük kasa cirosu" value={totals.revenue}/>
          <Total label="Kasa nakit çıkışı (ayrı bilgi)" value={totals.outflow}/>
          <Total label="Tahmini brüt kâr (%25)" value={totals.gross}/>
          <Total label="Tahmini mal maliyeti (%75)" value={totals.revenue-totals.gross}/>
          <Total label="Brütten nete varsayılan fark (%15)" value={totals.gross-totals.net}/>
          <Total label="Tahmini net kâr (%10)" value={totals.net}/>
        </div>
        <p>Net kâr = günlük ciro × %10; brüt kâr = günlük ciro × %25. Günlük tutarlar kuruşa yuvarlanıp toplanır. Gerçek giderler tekrar düşülmez. Bu bir tahmindir, muhasebe net kârı değildir.</p>
        <Table rows={rows} columns={[date("day"),currency("cash","Nakit"),currency("pos","POS"),currency("outflow","Nakit çıkışı"),currency("revenue","Ciro"),currency("gross","Brüt %25"),currency("net","Net %10")]}/>
        {detail.expense !== undefined && <Total label="Kayıtlı gider / nakit çıkışı (ayrı bilgi)" value={detail.expense}/>}
      </> : <>
        <div className="expense-detail-total"><span>Kart değeri</span><strong>{value}</strong></div>
        <Table rows={rows} columns={columns}/>
        {kind==="expenses" && <><Total label="Gider hesabına dahil toplam" value={sum(rows,r=>r.amount)}/><h3>Nakit dışı firma ödemeleri (toplama dahil değil)</h3><Table rows={extra} columns={columns}/><Total label="Nakit dışı ödemeler" value={sum(extra,r=>r.amount)}/></>}
        {kind==="bank" && <><h3>Banka hareketleri</h3><Table rows={extra} columns={[col("account","Hesap"),date("transaction_date"),col("type","İşlem",r=>bankTransactionTypeLabel(r.type||r.transaction_type)),currency("amount","Tutar"),currency("balance_after","İşlem sonrası",r=>r.balance_after??r.account_balance_after??r.current_balance),col("note","Açıklama")]}/></>}
      </>}
    </>}
    {link && <div className="form-actions" style={{marginTop:16}}><a className="secondary-button" href={link}>İlgili sayfayı aç</a></div>}
  </Modal>;
}
