import { useEffect, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import Modal from "../components/Modal.jsx";
import StatCard from "../components/StatCard.jsx";
import { breadDeliveriesApi, getErrorMessage } from "../services/api.js";
import { dateTimeTR, money } from "../utils/format.js";

const marketToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const rowsForDay = (list, day) => (Array.isArray(list) ? list : []).filter((row) => String(row.delivery_date || "").slice(0, 10) === day);

const initialForm = { productID: "", quantity: "", unitPrice: "", note: "" };

export default function BreadDeliveries({ notify }) {
  const [day, setDay] = useState(marketToday);
  const [products, setProducts] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null);
  const [operation, setOperation] = useState("delivery");
  const [form, setForm] = useState(initialForm);
  const [priceOpen, setPriceOpen] = useState(false);
  const [priceDraft, setPriceDraft] = useState("");
  const [priceSaving, setPriceSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  useEffect(() => {
    let active = true;
    breadDeliveriesApi.products()
      .then((list) => {
        if (!active) return;
        const items = Array.isArray(list) ? list : [];
        setProducts(items);
        setForm((current) => ({ ...current, productID: current.productID || String(items[0]?.id || ""), unitPrice: current.unitPrice || String(items[0]?.purchase_price ?? "") }));
      })
      .catch((error) => { if (active) notify(getErrorMessage(error)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setRows([]);
    breadDeliveriesApi.list(day)
      .then((list) => { if (active) setRows(rowsForDay(list, day)); })
      .catch((error) => { if (active) notify(getErrorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [day]);

  const clearEdit = (keepOperation = false) => {
    setEditing(null);
    if (!keepOperation) setOperation("delivery");
    setForm((current) => {
      const product = products.find((item) => String(item.id) === current.productID) || products[0];
      return { productID: String(product?.id || ""), quantity: "", unitPrice: String(product?.purchase_price ?? ""), note: "" };
    });
  };

  const changeDay = (value) => {
    if (!value) return;
    clearEdit();
    setDay(value);
  };

  const startEdit = (row) => {
    setEditing(row.id);
    setOperation(row.operation === "return" ? "return" : "delivery");
    setForm({ productID: String(row.product_id), quantity: String(row.quantity), unitPrice: String(row.unit_price ?? ""), note: row.note || "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openPrice = () => {
    setPriceDraft(form.unitPrice);
    setPriceOpen(true);
  };

  const savePrice = async (event) => {
    event.preventDefault();
    const value = priceDraft.trim().replace(",", ".");
    if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 9999999999) {
      notify("Pozitif ve en fazla iki ondalık basamaklı bir fiyat girin.");
      return;
    }
    if (editing || operation === "return") {
      setForm((current) => ({ ...current, unitPrice: value }));
      setPriceOpen(false);
      return;
    }
    setPriceSaving(true);
    try {
      const product = await breadDeliveriesApi.updatePrice(form.productID, { unit_price: value });
      const savedPrice = String(product.purchase_price);
      setProducts((current) => current.map((item) => String(item.id) === form.productID ? { ...item, purchase_price: savedPrice } : item));
      setForm((current) => ({ ...current, unitPrice: savedPrice }));
      setPriceOpen(false);
      notify("Alış fiyatı kaydedildi. Sonraki teslimatlarda otomatik kullanılacak.", "success");
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setPriceSaving(false);
    }
  };

  const save = async (event) => {
    event.preventDefault();
    const quantity = Number(form.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
      notify("Gelen ekmek adedini 1 ile 100000 arasında tam sayı olarak girin.");
      return;
    }
    const price = form.unitPrice.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(price) || (!editing && Number(price) <= 0) || Number(price) > 9999999999) {
      notify("Geçerli birim alış fiyatı girin (en fazla iki ondalık basamak).");
      return;
    }
    const productID = Number(form.productID);
    if (!editing && !products.some((product) => Number(product.id) === productID)) {
      notify("Listeden bir ekmek ürünü seçin.");
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await breadDeliveriesApi.update(editing, { Quantity: quantity, unit_price: price, Note: form.note.trim() });
        notify("Ekmek adedi ve stok kaydı güncellendi.", "success");
      } else {
        await breadDeliveriesApi.create({
          ProductID: productID,
          DeliveryDate: day,
          operation,
          ...(operation === "return" ? { unit_price: price } : {}),
          Quantity: quantity,
          Note: form.note.trim(),
        });
        notify(operation === "return" ? "Ekmek iadesi kaydedildi ve stoktan düşüldü." : "Gelen ekmekler stoğa eklendi.", "success");
      }
      clearEdit(true);
      const list = await breadDeliveriesApi.list(day);
      setRows(rowsForDay(list, day));
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const removeRecord = async () => {
    if (!deleteTarget || saving) return;
    const row = deleteTarget;
    setSaving(true);
    try {
      await breadDeliveriesApi.remove(row.id);
      setRows((current) => current.filter((item) => item.id !== row.id));
      if (editing === row.id) clearEdit();
      setDeleteTarget(null);
      notify("Ekmek kaydı silindi. Stok ve günlük toplamlar güncellendi.", "success");
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const visibleRows = rowsForDay(rows, day);
  const incoming = visibleRows.filter((row) => row.operation !== "return");
  const returned = visibleRows.filter((row) => row.operation === "return");
  const sumQuantity = (list) => list.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const sumCost = (list) => list.reduce((sum, row) => sum + Number(row.total_amount ?? 0), 0);
  const totalQuantity = sumQuantity(incoming);
  const returnQuantity = sumQuantity(returned);
  const totalCost = sumCost(incoming) - sumCost(returned);
  const previewTotal = Math.round(Number(form.unitPrice || 0) * 100) * Number(form.quantity || 0) / 100;
  const columns = [
    { key: "product_name", header: "Ekmek Türü" },
    { key: "operation", header: "İşlem Türü", render: (row) => row.operation === "return" ? "İade" : "Giriş" },
    { key: "quantity", header: "Adet", align: "right", render: (row) => <strong>{row.operation === "return" ? "−" : "+"}{row.quantity}</strong> },
    { key: "unit_price", header: "Birim Alış", align: "right", render: (row) => row.unit_price == null ? "—" : money(row.unit_price) },
    { key: "total_amount", header: "Toplam Tutar", align: "right", render: (row) => row.total_amount == null ? "—" : money(Number(row.total_amount) * (row.operation === "return" ? -1 : 1)) },
    { key: "note", header: "Açıklama", render: (row) => row.note || "—" },
    { key: "created_at", header: "Kayıt Saati", render: (row) => dateTimeTR(row.created_at) },
    {
      key: "actions",
      header: "İşlem",
      render: (row) => (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="ghost-button" type="button" onClick={() => startEdit(row)} disabled={saving || priceSaving}>
            Düzenle
          </button>
          <button className="ghost-button" style={{ color: "#b91c1c" }} type="button" onClick={() => setDeleteTarget(row)} disabled={saving || priceSaving}>
            Sil
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <StatCard title="Seçili Gün Gelen Ekmek" value={`${totalQuantity} adet`} tone="success" />
        <StatCard title="İade Edilen Ekmek" value={`${returnQuantity} adet`} />
        <StatCard title="Net Alış Adedi" value={`${totalQuantity - returnQuantity} adet`} />
        <StatCard title="İade Tutarı" value={money(sumCost(returned))} />
        <StatCard title="Günlük Net Alış Tutarı" value={money(totalCost)} />
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>{editing ? "Ekmek Kaydını Düzelt" : operation === "return" ? "Fırına Ekmek İadesi" : "Gelen Ekmek Girişi"}</h2>
            <p>Girişler stoğa eklenir, fırına iadeler stoktan düşülür.</p>
          </div>
        </div>
        <div className="filter-row" role="group" aria-label="Ekmek işlem türü" style={{ marginBottom: 18, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            className={operation === "delivery" ? "primary-button" : "ghost-button"}
            aria-pressed={operation === "delivery"}
            disabled={saving || Boolean(editing)}
            onClick={() => setOperation("delivery")}
          >
            Gelen Ekmek
          </button>
          <button
            type="button"
            className={operation === "return" ? "primary-button" : "ghost-button"}
            aria-pressed={operation === "return"}
            disabled={saving || Boolean(editing)}
            onClick={() => setOperation("return")}
          >
            Ekmek İadesi
          </button>
        </div>
        <form className="form-grid" onSubmit={save}>
          <label>
            Teslimat Tarihi
            <input type="date" value={day} onChange={(event) => changeDay(event.target.value)} disabled={saving} required />
          </label>
          <label>
            Ekmek Ürünü
            <select
              value={form.productID}
              onChange={(event) => {
                const productID = event.target.value;
                const product = products.find((item) => String(item.id) === productID);
                setForm((current) => ({ ...current, productID, unitPrice: String(product?.purchase_price ?? "") }));
              }}
              disabled={saving || Boolean(editing) || products.length === 0}
              required
            >
              {products.length === 0 && <option value="">Ekmek ürünü bulunamadı</option>}
              {products.map((product) => (
                <option key={product.id} value={String(product.id)}>{product.name}</option>
              ))}
            </select>
          </label>
          <label>
            {operation === "return" ? "İade Ekmek Adedi" : "Gelen Ekmek Adedi"}
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="100000"
              step="1"
              value={form.quantity}
              placeholder="Örn. 100"
              onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
              disabled={saving}
              required
            />
          </label>
          <div>
            <label>Birim Alış Fiyatı</label>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
              <strong>{Number(form.unitPrice) > 0 ? money(form.unitPrice) : "Fiyat belirlenmedi"}</strong>
              <button className="ghost-button" type="button" onClick={openPrice} disabled={saving || !form.productID}>
                {Number(form.unitPrice) > 0 ? "Fiyat Değiştir" : "Fiyat Belirle"}
              </button>
            </div>
          </div>
          <div className="span-2" aria-live="polite" style={{ background: "var(--surface-soft)", padding: 16, borderRadius: 8 }}>
            {operation === "return" ? "Toplam İade Tutarı" : "Toplam Alış Tutarı"}: <strong style={{ fontSize: "1.5rem" }}>{money(Number.isFinite(previewTotal) ? previewTotal : 0)}</strong>
          </div>
          <label>
            Açıklama (isteğe bağlı)
            <input
              type="text"
              maxLength="300"
              value={form.note}
              placeholder="Örn. Sabah teslimatı"
              onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
              disabled={saving}
            />
          </label>
          <div className="form-actions span-2">
            {editing && (
              <button type="button" className="ghost-button" onClick={() => clearEdit()} disabled={saving}>
                Düzenlemeyi İptal Et
              </button>
            )}
            <button className="primary-button" type="submit" disabled={saving || (!editing && (products.length === 0 || Number(form.unitPrice) <= 0))}>
              {saving ? "Kaydediliyor..." : editing ? "Adedi Güncelle" : operation === "return" ? "İadeyi Kaydet" : "Ekmek Girişini Kaydet"}
            </button>
          </div>
        </form>
        {products.length === 0 && (
          <p style={{ marginTop: 12 }}>
            Ekmek ürünü bulunamadı. Önce ürünler listesine adı "Ekmek" geçen aktif bir ürün ekleyin.
          </p>
        )}
      </section>

      <Modal title="Ekmek Kaydını Sil" open={Boolean(deleteTarget)} onClose={() => { if (!saving) setDeleteTarget(null); }}>
        {deleteTarget && (
          <div className="page-stack">
            <p><strong>{deleteTarget.product_name}</strong> — {deleteTarget.quantity} adet {deleteTarget.operation === "return" ? "iade" : "giriş"} ({money(deleteTarget.total_amount)})</p>
            <p>{deleteTarget.operation === "return" ? "Silinen iadenin adedi stoğa geri eklenir." : "Silinen girişin adedi stoktan düşülür."} Günlük toplamlar yeniden hesaplanır. Bu işlem geri alınamaz.</p>
            <div className="form-actions">
              <button className="ghost-button" type="button" disabled={saving} onClick={() => setDeleteTarget(null)}>Vazgeç</button>
              <button className="primary-button" style={{ background: "#b91c1c", color: "#fff" }} type="button" disabled={saving} onClick={removeRecord}>{saving ? "Siliniyor..." : "Kaydı Sil"}</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal title={editing || operation === "return" ? "Bu İşlemin Fiyatını Düzelt" : "Ekmek Alış Fiyatını Değiştir"} open={priceOpen} onClose={() => { if (!priceSaving) setPriceOpen(false); }}>
        <form className="form-grid" onSubmit={savePrice}>
          <p className="span-2">{editing || operation === "return" ? "Yalnızca bu işlemin fiyatı değişir." : "Yeni fiyat bu ürünün sonraki teslimatlarında kullanılacak. Geçmiş kayıtlar değişmeyecek."}</p>
          <label className="span-2">
            Yeni Birim Alış Fiyatı (TL)
            <input type="number" min="0.01" max="9999999999" step="0.01" inputMode="decimal" required value={priceDraft} disabled={priceSaving} onChange={(event) => setPriceDraft(event.target.value)} />
          </label>
          <div className="form-actions span-2">
            <button className="ghost-button" type="button" onClick={() => setPriceOpen(false)} disabled={priceSaving}>İptal</button>
            <button className="primary-button" type="submit" disabled={priceSaving}>{priceSaving ? "Kaydediliyor..." : "Fiyatı Kaydet"}</button>
          </div>
        </form>
      </Modal>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>{day === marketToday() ? "Bugünkü Ekmek Girişleri ve İadeleri" : "Günlük Ekmek Girişleri ve İadeleri"}</h2>
            <p>Yalnızca seçilen güne ait kayıtlar gösterilir.</p>
          </div>
        </div>
        <div className="filter-row">
          <label>Liste Tarihi<input type="date" value={day} onChange={(event) => changeDay(event.target.value)} disabled={saving || priceSaving} /></label>
          <button className="ghost-button" type="button" onClick={() => changeDay(marketToday())} disabled={saving || priceSaving}>Bugün</button>
        </div>
        <DataTable
          columns={columns}
          rows={visibleRows}
          loading={loading}
          emptyText="Seçilen tarihte henüz ekmek girişi veya iade kaydı yok."
        />
      </section>
    </div>
  );
}
