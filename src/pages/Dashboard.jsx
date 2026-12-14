import { useEffect, useMemo, useRef, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import ExpenseDetailModal from "../components/ExpenseDetailModal.jsx";
import DashboardDetailModal, { profitRows, profitTotals } from "../components/DashboardDetailModal.jsx";
import StatCard from "../components/StatCard.jsx";
import {
  breadDeliveriesApi,
  dailyCashApi,
  dashboardApi,
  employeeTransactionsApi,
  employeesApi,
  expensesApi,
  financialAlertsApi,
  financialDebtsApi,
  getErrorMessage,
  incomeApi,
  supplierTransactionsApi,
  suppliersApi,
  bankWallet,
  bankAccounts,
  bankTransactions,
  wallet,
} from "../services/api.js";
import {
  cashTotal,
  categoryLabel,
  dateTR,
  dateTimeTR,
  financialDebtTypeLabel,
  installmentStatusLabel,
  money,
  monthStartISO,
  readFinancialDueDate,
  readFinancialRemaining,
  readInstallmentAmount,
  readInstallmentRemaining,
  todayISO,
} from "../utils/format.js";
import { navigate } from "../utils/router.js";

const emptySummary = {
  today_revenue: 0,
  today_expense: 0,
  today_net: 0,
  month_revenue: 0,
  month_expense: 0,
  month_net: 0,
  supplier_debt_total: 0,
  employee_debt_total: 0,
};

const emptyExpenseDetail = { date: "", rows: [], loading: false, error: "" };

export default function Dashboard({ notify }) {
  const [detail, setDetail] = useState(null);
  const detailRequest = useRef(0);
  const [records, setRecords] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [summary, setSummary] = useState(emptySummary);
  const [suppliers, setSuppliers] = useState([]);
  const [activities, setActivities] = useState([]);
  const [financialDebts, setFinancialDebts] = useState([]);
  const [financialInstallments, setFinancialInstallments] = useState([]);
  const [financialAlerts, setFinancialAlerts] = useState({});
  const [bankSummary, setBankSummary] = useState({});
  const [walletSummary, setWalletSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [todayVisits, setTodayVisits] = useState([]);
  const [todayVisitsLoading, setTodayVisitsLoading] = useState(true);
  const [todayVisitsError, setTodayVisitsError] = useState("");
  const [expenseDetail, setExpenseDetail] = useState(emptyExpenseDetail);
  const expenseDetailRequestRef = useRef(0);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const startDate = monthStartISO();
        const endDate = todayISO();
        const [
          dashboard,
          cashRows,
          expenseRows,
          incomeRows,
          supplierRows,
          employeeRows,
          supplierTransactions,
          employeeTransactions,
        ] =
          await Promise.all([
            dashboardApi.summary(),
            dailyCashApi.list(),
            expensesApi.list({ start_date: startDate, end_date: endDate }),
            incomeApi.list({ start_date: startDate, end_date: endDate }),
            suppliersApi.listWithBalances(),
            employeesApi.listWithBalances(),
            supplierTransactionsApi.list(),
            employeeTransactionsApi.list(),
          ]);
        const financialDebtRows = await financialDebtsApi.list().catch(() => []);
        const financialInstallmentRows = await loadFinancialInstallments(financialDebtRows);
        const financialAlertRows = await financialAlertsApi.list().catch(() => ({}));
        const bankSummaryData = await bankWallet.summary().catch(() => ({}));
        const walletSummaryData = await wallet.summary().catch(() => ({}));

        setRecords({ cashRows, expenseRows, incomeRows, supplierRows, employeeRows, supplierTransactions, employeeTransactions });
        setSummary(normalizeSummary(dashboard, cashRows, expenseRows, incomeRows, supplierRows, employeeRows));
        setActivities(buildActivities(cashRows, expenseRows, incomeRows, supplierTransactions, employeeTransactions));
        setSuppliers(supplierRows);
        setFinancialDebts(financialDebtRows);
        setFinancialInstallments(financialInstallmentRows);
        setFinancialAlerts(normalizeAlerts(financialAlertRows));
        setBankSummary(bankSummaryData || {});
        setWalletSummary(walletSummaryData || {});
      } catch (error) {
        setLoadError(getErrorMessage(error));
        notify(getErrorMessage(error));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  useEffect(() => () => {
    expenseDetailRequestRef.current += 1;
  }, []);

  const openTodayExpenses = async () => {
    const date = todayISO();
    const requestId = expenseDetailRequestRef.current + 1;
    expenseDetailRequestRef.current = requestId;
    setExpenseDetail({ date, rows: [], loading: true, error: "" });

    try {
      const [response, payments, firms] = await Promise.all([
        expensesApi.byDate(date),
        supplierTransactionsApi.list({ type: "payment" }),
        suppliersApi.list(),
      ]);
      if (expenseDetailRequestRef.current !== requestId) return;
      if (!Array.isArray(payments) || !Array.isArray(firms)) throw new Error("Firma ödeme bilgileri alınamadı.");
      const firmNames = new Map(firms.map((firm) => [String(firm.id), firm.name]));
      const supplierPayments = payments
        .filter((row) => row.type === "payment" && String(row.transaction_date || "").slice(0, 10) === date)
        .map((row) => ({
          ...row,
          id: `supplier-payment-${row.id}`,
          category: "firma_odeme",
          amount: row.amount_try,
          expense_date: row.transaction_date,
          supplier_name: firmNames.get(String(row.supplier_id)) || `Firma #${row.supplier_id}`,
          source: "supplier_payment",
        }));
      setExpenseDetail({ date, rows: expenseRowsOf(response), supplierPayments, loading: false, error: "" });
    } catch (error) {
      if (expenseDetailRequestRef.current !== requestId) return;
      setExpenseDetail({
        date,
        rows: [],
        loading: false,
        error: `Gider detayları yüklenemedi: ${getErrorMessage(error)}`,
      });
    }
  };

  const closeExpenseDetail = () => {
    expenseDetailRequestRef.current += 1;
    setExpenseDetail(emptyExpenseDetail);
  };

  useEffect(() => {
    let active = true;

    const loadTodayVisits = async () => {
      setTodayVisitsLoading(true);
      setTodayVisitsError("");
      try {
        const rows = await suppliersApi.todayVisits();
        if (!Array.isArray(rows)) throw new Error("Bugün gelecek firma verisi alınamadı.");
        if (active) setTodayVisits(rows);
      } catch (error) {
        if (active) {
          setTodayVisits([]);
          setTodayVisitsError(getErrorMessage(error));
        }
      } finally {
        if (active) setTodayVisitsLoading(false);
      }
    };

    loadTodayVisits();
    return () => {
      active = false;
    };
  }, []);

  const topDebtors = useMemo(
    () =>
      [...suppliers]
        .sort((a, b) => Number(b.current_debt ?? b.debt ?? b.balance ?? 0) - Number(a.current_debt ?? a.debt ?? a.balance ?? 0))
        .slice(0, 8),
    [suppliers],
  );

  const financialSummary = useMemo(
    () => buildFinancialSummary(financialDebts, financialInstallments, financialAlerts),
    [financialDebts, financialInstallments, financialAlerts],
  );
  const upcomingFinancialInstallments = useMemo(
    () => buildUpcomingFinancialInstallments(financialInstallments),
    [financialInstallments],
  );

  const today = todayISO();
  const monthStart = monthStartISO();
  const monthlyProfitRows = profitRows(records?.cashRows || [], monthStart, today);
  const dailyProfitRows = monthlyProfitRows.filter(row => row.day === today);
  const monthlyProfit = profitTotals(monthlyProfitRows);
  const dailyProfit = profitTotals(dailyProfitRows);
  const buckets = buildUpcomingBuckets(financialInstallments);
  const dueThisMonth = financialInstallments.filter(row => row.status !== "paid" && String(row.due_date || "").slice(0,7) === today.slice(0,7));
  const activeDebts = financialDebts.filter(row => row.status !== "closed");
  const sumRemaining = rows => rows.reduce((total,row) => total + readInstallmentRemaining(row),0);
  const dateIn = (value, from) => { const day = String(value || "").slice(0,10); return day >= from && day <= today; };
  const show = (kind,title,value,rows,link,note,extraFields={}) => {
    detailRequest.current += 1;
    setDetail({kind,title,value,rows,link,note,...extraFields,error:loadError || undefined});
  };
  const openProfit = (monthly, kind) => {
    const title = monthly ? "Aylık Hesap Özeti" : "Günlük Hesap Özeti";
    show(kind,title,"",monthly?monthlyProfitRows:dailyProfitRows,"/gunluk-kasa","Yalnızca Günlük Kasa ekranındaki nakit + POS (QR dahil) kayıtları esas alınır. Kasa nakit çıkışı ciroya eklenmez ve giderlerle mükerrer sayılmaz. Hızlı Satış ve ayrı gelir kayıtları çift sayımı önlemek için eklenmez. Veresiye tahsilatı ve verilen veresiye mevcut kasa ciro tanımının dışındadır.",{expense:monthly?summary.month_expense:summary.today_expense});
  };
  const openMonthExpenses = () => {
    const firms = new Map((records?.supplierRows||[]).map(r=>[String(r.id),r.name]));
    const payments = (records?.supplierTransactions||[]).filter(r=>r.type==="payment" && dateIn(r.transaction_date,monthStart)).map(r=>({...r,id:"supplier-"+r.id,expense_date:r.transaction_date,amount:r.amount_try,supplier_name:firms.get(String(r.supplier_id))||"Firma #"+r.supplier_id}));
    const cash = payments.filter(r=>["cash","nakit"].includes(String(r.payment_method||"").trim().toLowerCase()));
    show("expenses","Bu Ay Gider",money(summary.month_expense),[...(records?.expenseRows||[]).filter(r=>dateIn(r.expense_date,monthStart)),...cash],"/giderler","Normal giderler ve nakit firma ödemeleri dahil; diğer firma ödemeleri ayrı gösterilir.",{extra:payments.filter(r=>!cash.includes(r))});
  };
  const openAccounts = async (kind,title,value,link) => {
    const request = ++detailRequest.current;
    setDetail({kind,title,value,link,loading:true});
    try {
      const rows = kind === "bank" ? await bankAccounts.list() : await wallet.transactions();
      if(!Array.isArray(rows)) throw new Error("Hesap kayıtları alınamadı.");
      const extra = kind === "bank" ? (await Promise.all(rows.map(async account => {
        const moves = await bankTransactions.list(account.id ?? account.account_id);
        if(!Array.isArray(moves)) throw new Error("Banka hareketleri alınamadı.");
        return moves.map(move=>({...move,id:(account.id??account.account_id)+"-"+move.id,account:account.name||account.account_name||account.bank_name}));
      }))).flat() : [];
      if(request===detailRequest.current) setDetail({kind,title,value,link,rows,extra});
    } catch(error) {
      if(request===detailRequest.current) setDetail({kind,title,value,link,error:getErrorMessage(error)});
    }
  };
  const closeDetail = () => { detailRequest.current += 1; setDetail(null); };
  const card = (title,value,tone,onClick,sub) => ({title,value,tone,onClick,sub});
  const statCards = [
    card("Bugünkü Ciro",money(dailyProfit.revenue),"default",()=>openProfit(false,"revenue")),
    card("Bugünkü Gider",money(summary.today_expense),"danger",openTodayExpenses),
    card("Bugünkü Net",money(dailyProfit.net),"success",()=>openProfit(false,"profit"),"Tahmini %10"),
    card("Bu Ay Ciro",money(monthlyProfit.revenue),"default",()=>openProfit(true,"revenue")),
    card("Bu Ay Gider",money(summary.month_expense),"danger",openMonthExpenses),
    card("Bu Ay Net",money(monthlyProfit.net),"success",()=>openProfit(true,"profit"),"Tahmini %10"),
    card("Toplam Firma Borcu",money(summary.supplier_debt_total),"warning",()=>show("suppliers","Firma Borçları",money(summary.supplier_debt_total),records?.supplierRows||[],"/firmalar")),
    card("Toplam Personel Borcu",money(summary.employee_debt_total),"warning",()=>show("employees","Personel Borçları",money(summary.employee_debt_total),records?.employeeRows||[],"/personel")),
    card("💵 Cüzdan",money(readWalletBalance(walletSummary)),"success",()=>openAccounts("wallet","Cüzdan",money(readWalletBalance(walletSummary)),"/cuzdan")),
    card("Toplam Banka Bakiyesi",money(readBankTotalBalance(bankSummary)),"success",()=>openAccounts("bank","Banka Hesapları",money(readBankTotalBalance(bankSummary)),"/banka-cuzdani")),
    card("Toplam Finans Borcu",money(financialSummary.totalDebt),"warning",()=>show("debts","Finans Borçları",money(financialSummary.totalDebt),activeDebts,"/finans-borclari")),
    card("Bu Ay Ödenecek Finans Borcu",money(sumRemaining(dueThisMonth)),"warning",()=>show("installments","Bu Ay Ödenecek Finans Borçları",money(sumRemaining(dueThisMonth)),dueThisMonth,"/finans-borclari","Bu takvim ayında vadesi olan ödenmemiş taksitler.")),
    card("Geciken Finans Borcu Sayısı",buckets.overdue.length,buckets.overdue.length?"danger":"success",()=>show("installments","Geciken Finans Borçları",buckets.overdue.length,buckets.overdue,"/finans-uyarilari")),
    card("7 Gün İçinde Ödenecek",money(sumRemaining(buckets.sevenDays)),"warning",()=>show("installments","7 Gün İçinde Ödenecek",money(sumRemaining(buckets.sevenDays)),buckets.sevenDays,"/finans-uyarilari")),
    card("30 Gün İçinde Ödenecek",money(sumRemaining(buckets.thirtyDays)),"default",()=>show("installments","30 Gün İçinde Ödenecek",money(sumRemaining(buckets.thirtyDays)),buckets.thirtyDays,"/finans-uyarilari")),
  ];

  const supplierColumns = [
    { key: "name", header: "Firma" },
    { key: "phone", header: "Telefon" },
    { key: "debt", header: "Borç", align: "right", render: (row) => money(row.current_debt ?? row.debt ?? row.balance) },
    {
      key: "actions",
      header: "İşlem",
      render: (row) => (
        <button className="ghost-button" type="button" onClick={() => navigate(`/firmalar/${row.id}`)}>
          Detay
        </button>
      ),
    },
  ];

  const activityColumns = [
    { key: "created_at", header: "Tarih", render: (row) => dateTimeTR(row.created_at || row.report_date || row.expense_date) },
    { key: "title", header: "Hareket", render: (row) => row.title || row.note || row.category || "Kayıt" },
    { key: "amount", header: "Tutar", align: "right", render: (row) => money(row.amount || row.total || cashTotal(row)) },
  ];

  const upcomingColumns = [
    { key: "institution", header: "Kurum", render: (row) => row.debt?.institution || row.institution || row.organization || row.company || "-" },
    { key: "debt_type", header: "Borç Türü", render: (row) => financialDebtTypeLabel(row.debt?.debt_type || row.debt_type) },
    { key: "title", header: "Başlık", render: (row) => row.debt?.title || row.title || row.debt_title || "-" },
    { key: "installment_no", header: "Taksit No", render: (row) => row.installment_no || "-" },
    { key: "due_date", header: "Vade Tarihi", render: (row) => dateTR(row.due_date) },
    { key: "remaining_amount", header: "Kalan", align: "right", render: (row) => money(readInstallmentRemaining(row)) },
    {
      key: "due_status",
      header: "Durum",
      render: (row) => <span className={`badge ${row.dueTone}`}>{row.dueText || installmentStatusLabel(row.status)}</span>,
    },
    {
      key: "actions",
      header: "İşlem",
      render: (row) => (
        <button className="ghost-button" type="button" onClick={() => navigate(`/finans-borclari/${row.financial_debt_id || row.debt_id || row.debt?.id}`)}>
          Detay
        </button>
      ),
    },
  ];

  return (
    <div className="page-stack">
      <div className="stat-grid">
        {statCards.map(card => (
          <button key={card.title} className={`stat-card stat-card-button ${card.tone}`} type="button" onClick={card.onClick} disabled={loading} aria-label={card.title+" detaylarını aç"}>
            <span>{card.title}</span>
            <strong>{loading ? "Yükleniyor..." : loadError ? "—" : card.value}</strong>
            {card.sub && <small>{card.sub}</small>}
          </button>
        ))}
      </div>
      <section className="panel today-visits-panel" aria-labelledby="today-visits-title">
        <div className="panel-header">
          <div>
            <h2 id="today-visits-title">Bugün Gelecek Firmalar</h2>
            <p>Bugün için planlanan firma ziyaretleri.</p>
          </div>
        </div>
        <TodayVisitsCardContent
          rows={todayVisits}
          loading={todayVisitsLoading}
          error={todayVisitsError}
        />
      </section>
      <BreadReturnsPanel />
      <div className="content-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Firmalar</h2>
            </div>
          </div>
          <DataTable columns={supplierColumns} rows={topDebtors} loading={loading} emptyText="Borçlu firma bulunamadı." />
        </section>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Son Hareketler</h2>
              <p>Kasa ve gider kayıtlarından son işlemler.</p>
            </div>
          </div>
          <DataTable columns={activityColumns} rows={activities} loading={loading} emptyText="Henüz hareket yok." />
        </section>
      </div>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Yaklaşan Finans Taksitleri</h2>
            <p>Vadesi geçmiş veya 30 gün içinde ödenecek finans taksitleri.</p>
          </div>
        </div>
        <DataTable columns={upcomingColumns} rows={upcomingFinancialInstallments} loading={loading} emptyText="Yaklaşan finans taksiti bulunmuyor." />
      </section>
      <DashboardDetailModal detail={detail} onClose={closeDetail} />
      <ExpenseDetailModal
        detail={expenseDetail}
        onClose={closeExpenseDetail}
        onRetry={openTodayExpenses}
      />
    </div>
  );
}

function BreadReturnsPanel() {
  const [day, setDay] = useState(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setRows([]);
    breadDeliveriesApi.list(day)
      .then((data) => {
        if (!Array.isArray(data)) throw new Error("İade kayıtları okunamadı.");
        if (active) setRows(data.filter((row) => row.operation === "return" && String(row.delivery_date || "").slice(0, 10) === day));
      })
      .catch((err) => { if (active) setError(getErrorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [day, revision]);

  const quantity = rows.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const amount = rows.reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
  const columns = [
    { key: "product_name", header: "Ekmek Türü" },
    { key: "quantity", header: "İade Adedi", align: "right" },
    { key: "unit_price", header: "Birim Fiyat", align: "right", render: (row) => money(row.unit_price) },
    { key: "total_amount", header: "İade Tutarı", align: "right", render: (row) => money(row.total_amount) },
    { key: "note", header: "Açıklama", render: (row) => row.note || "—" },
    { key: "created_at", header: "Kayıt Saati", render: (row) => dateTimeTR(row.created_at) },
  ];
  return (
    <section className="panel" aria-labelledby="bread-returns-title">
      <div className="panel-header">
        <div>
          <h2 id="bread-returns-title">Ekmek İade Listesi</h2>
          <p>Seçilen tarihte fırına iade edilen ekmekler.</p>
        </div>
        <button type="button" className="ghost-button" onClick={() => navigate("/ekmek-girisi")}>İadeleri Yönet</button>
      </div>
      <div className="filter-row" style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 12, marginBottom: 16 }}>
        <label>İade Tarihi
          <input type="date" value={day} onChange={(event) => { if (event.target.value) setDay(event.target.value); }} />
        </label>
        <button type="button" className="ghost-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}>Yenile</button>
      </div>
      {!loading && !error && (
        <div className="stat-grid two" style={{ marginBottom: 16 }}>
          <StatCard title="Toplam İade" value={`${quantity} adet`} />
          <StatCard title="Toplam İade Tutarı" value={money(amount)} />
        </div>
      )}
      {error ? <div className="state-box" role="alert">İadeler yüklenemedi: {error}</div> :
        <DataTable columns={columns} rows={rows} loading={loading} emptyText="Seçilen tarihte ekmek iadesi bulunmuyor." />}
    </section>
  );
}

function expenseRowsOf(response) {
  if (Array.isArray(response)) return response;
  const containers = [response, response?.data];
  for (const container of containers) {
    const rows = container?.expenses ?? container?.items ?? container?.results ?? container?.records;
    if (Array.isArray(rows)) return rows;
  }
  return [];
}

function TodayVisitsCardContent({ rows, loading, error }) {
  if (loading) return <div className="today-visits-state">Firmalar yükleniyor...</div>;
  if (error) return <div className="today-visits-state error">Firmalar yüklenemedi: {error}</div>;
  if (!rows.length) return <div className="today-visits-state">Bugün gelecek firma bulunmuyor.</div>;

  return (
    <ul className="today-visits-list">
      {rows.map((firm, index) => {
        const debt = readFirmDebt(firm);
        return (
          <li className="today-visit-item" key={firm.id || index}>
            <div className="today-visit-identity">
              <button className="today-visit-name" type="button" onClick={() => navigate(`/firmalar/${firm.id}`)}>
                {firm.name || "İsimsiz firma"}
              </button>
              {firm.phone && <span>{firm.phone}</span>}
            </div>
            {debt !== null && (
              <div className="today-visit-debt">
                <span>Mevcut borç</span>
                <strong>{money(debt)}</strong>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function readFirmDebt(firm) {
  const value = firm.current_debt ?? firm.debt ?? firm.balance;
  if (value === undefined || value === null || value === "") return null;
  const debt = Number(value);
  return Number.isFinite(debt) ? debt : null;
}

function normalizeSummary(dashboard, cashRows, expenseRows, incomeRows, supplierRows, employeeRows) {
  const fallback = buildSummary(cashRows, expenseRows, incomeRows, supplierRows, employeeRows);
  return {
    today_revenue: dashboard.today_revenue ?? dashboard.todayRevenue ?? dashboard.daily_revenue ?? fallback.today_revenue,
    today_expense: dashboard.today_expense ?? dashboard.todayExpense ?? dashboard.daily_expense ?? fallback.today_expense,
    today_net: dashboard.today_net ?? dashboard.todayNet ?? dashboard.daily_net ?? fallback.today_net,
    month_revenue: dashboard.month_revenue ?? dashboard.monthRevenue ?? dashboard.monthly_revenue ?? fallback.month_revenue,
    month_expense: dashboard.month_expense ?? dashboard.monthExpense ?? dashboard.monthly_expense ?? fallback.month_expense,
    month_net: dashboard.month_net ?? dashboard.monthNet ?? dashboard.monthly_net ?? fallback.month_net,
    supplier_debt_total: dashboard.supplier_debt_total ?? dashboard.total_supplier_debt ?? fallback.supplier_debt_total,
    employee_debt_total: dashboard.employee_debt_total ?? dashboard.total_employee_debt ?? fallback.employee_debt_total,
  };
}

function buildSummary(cashRows, expenseRows, incomeRows, supplierRows, employeeRows) {
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const isToday = (value) => String(value || "").slice(0, 10) === today;
  const isMonth = (value) => String(value || "").slice(0, 7) === thisMonth;

  const todayCashRevenue = cashRows.filter((row) => isToday(row.report_date)).reduce((sum, row) => sum + cashTotal(row), 0);
  const monthCashRevenue = cashRows.filter((row) => isMonth(row.report_date)).reduce((sum, row) => sum + cashTotal(row), 0);
  const todayIncome = incomeRows.filter((row) => isToday(row.income_date)).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const monthIncome = incomeRows.filter((row) => isMonth(row.income_date)).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const todayExpense = expenseRows.filter((row) => isToday(row.expense_date)).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const monthExpense = expenseRows.filter((row) => isMonth(row.expense_date)).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const supplierDebt = supplierRows.reduce((sum, row) => sum + Number(row.current_debt ?? row.debt ?? row.balance ?? 0), 0);
  const employeeDebt = employeeRows.reduce((sum, row) => sum + Number(row.current_debt ?? row.salary_debt ?? row.balance ?? 0), 0);
  const todayRevenue = todayCashRevenue + todayIncome;
  const monthRevenue = monthCashRevenue + monthIncome;

  return {
    today_revenue: todayRevenue,
    today_expense: todayExpense,
    today_net: todayRevenue - todayExpense,
    month_revenue: monthRevenue,
    month_expense: monthExpense,
    month_net: monthRevenue - monthExpense,
    supplier_debt_total: supplierDebt,
    employee_debt_total: employeeDebt,
  };
}

function buildActivities(cashRows, expenseRows, incomeRows, supplierTransactions, employeeTransactions) {
  const cash = cashRows.map((row) => ({
    ...row,
    title: "Günlük kasa kaydı",
    amount: cashTotal(row),
    created_at: row.report_date,
  }));
  const expenses = expenseRows.map((row) => ({
    ...row,
    title: `Gider: ${categoryLabel(row.category)}`,
    created_at: row.expense_date,
  }));
  const incomes = incomeRows.map((row) => ({
    ...row,
    title: `Gelir: ${categoryLabel(row.category)}`,
    created_at: row.income_date,
  }));
  const supplierMoves = supplierTransactions.map((row) => ({
    ...row,
    title: "Firma hareketi",
    created_at: row.transaction_date,
  }));
  const employeeMoves = employeeTransactions.map((row) => ({
    ...row,
    title: "Personel hareketi",
    created_at: row.transaction_date,
  }));
  return [...cash, ...expenses, ...incomes, ...supplierMoves, ...employeeMoves]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 10);
}

async function loadFinancialInstallments(debts) {
  const groups = await Promise.all(
    debts.map((debt) =>
      financialDebtsApi
        .installments(debt.id)
        .then((rows) => rows.map((row) => ({ ...row, debt, financial_debt_id: row.financial_debt_id || debt.id })))
        .catch(() => []),
    ),
  );
  return groups.flat();
}

function buildFinancialSummary(debts, installments, alerts) {
  const totalDebt = debts
    .filter((row) => row.status !== "closed")
    .reduce((sum, row) => sum + readFinancialRemaining(row), 0);
  const upcoming = buildUpcomingBuckets(installments);

  return {
    totalDebt,
    thisMonthDue: buildThisMonthDue(installments),
    overdueCount: (alerts.overdue || []).length || upcoming.overdue.length,
    sevenDayDue: sumInstallments(alerts.sevenDays?.length ? alerts.sevenDays : upcoming.sevenDays),
    thirtyDayDue: sumInstallments(alerts.thirtyDays?.length ? alerts.thirtyDays : upcoming.thirtyDays),
  };
}

function buildUpcomingFinancialInstallments(rows) {
  const today = startOfToday();
  const thirtyDaysLater = addDays(today, 30);

  return rows
    .filter((row) => row.status !== "paid")
    .map((row) => {
      const due = row.due_date ? new Date(row.due_date) : null;
      if (!due) return null;

      const overdue = due < today;
      const dueSoon = due >= today && due <= thirtyDaysLater;
      if (!overdue && !dueSoon) return null;

      return {
        ...row,
        dueTone: overdue ? "danger" : due <= addDays(today, 7) ? "warning" : "info",
        dueText: overdue ? "Vadesi Geçmiş" : due <= addDays(today, 7) ? "7 Gün İçinde" : "30 Gün İçinde",
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(a.due_date) - new Date(b.due_date));
}

function buildUpcomingBuckets(installments) {
  const today = startOfToday();
  const sevenDays = addDays(today, 7);
  const thirtyDays = addDays(today, 30);
  return installments.reduce(
    (groups, row) => {
      if (row.status === "paid" || !row.due_date) return groups;
      const due = new Date(row.due_date);
      due.setHours(0, 0, 0, 0);
      if (due < today) groups.overdue.push(row);
      if (due >= today && due <= sevenDays) groups.sevenDays.push(row);
      if (due >= today && due <= thirtyDays) groups.thirtyDays.push(row);
      return groups;
    },
    { overdue: [], sevenDays: [], thirtyDays: [] },
  );
}

function buildThisMonthDue(installments) {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return installments
    .filter((row) => row.status !== "paid" && String(row.due_date || "").slice(0, 7) === month)
    .reduce((sum, row) => sum + readInstallmentRemaining(row), 0);
}

function sumInstallments(rows = []) {
  return rows.reduce((sum, row) => sum + (readInstallmentRemaining(row) || readInstallmentAmount(row)), 0);
}

function normalizeAlerts(value) {
  if (Array.isArray(value)) return { overdue: [], sevenDays: [], thirtyDays: [] };
  const source = value || {};
  return {
    overdue: source.overdue || source.overdue_installments || source.past_due || [],
    sevenDays: source.sevenDays || source.due_7_days || source.next_7_days || source.within_7_days || [],
    thirtyDays: source.thirtyDays || source.due_30_days || source.next_30_days || source.within_30_days || [],
  };
}

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function readBankTotalBalance(summary) {
  return Number(summary?.total_bank_balance ?? summary?.total_balance ?? summary?.balance ?? 0);
}

function readWalletBalance(summary) {
  return Number(summary?.current_balance ?? summary?.balance ?? summary?.total_balance ?? 0);
}
