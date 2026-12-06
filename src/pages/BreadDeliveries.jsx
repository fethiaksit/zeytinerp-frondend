import { useEffect, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import StatCard from "../components/StatCard.jsx";
import { breadDeliveriesApi, getErrorMessage } from "../services/api.js";
import { dateTimeTR, todayISO, money } from "../utils/format.js";

const initialForm = { productID: "", quantity: "", unitPrice: "", note: "" };

export default function BreadDeliveries({ notify }) {
  const [day, setDay] = useState(todayISO);
  const [products, setProducts] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(initialForm);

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
    breadDeliveriesApi.list(day)
      .then((list) => { if (active) setRows(Array.isArray(list) ? list : []); })
      .catch((error) => { if (active) notify(getErrorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [day]);

  const clearEdit = () => {
    setEditing(null);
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
    setForm({ productID: String(row.product_id), quantity: String(row.quantity), unitPrice: String(row.unit_price ?? ""), note: row.note || "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = async (event) => {
    event.preventDefault();
    const quantity = Number(form.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
      notify("Gelen ekmek adedini 1 ile 100000 arasında tam sayı olarak girin.");
      return;
    }
    const price = form.unitPrice.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > 9999999999) {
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
          Quantity: quantity,
          unit_price: price,
          Note: form.note.trim(),
        });
        notify("Gelen ekmekler stoğa eklendi.", "success");
      }
      clearEdit();
      const list = await breadDeliveriesApi.list(day);
      setRows(Array.isArray(list) ? list : []);
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const totalQuantity = rows.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const totalCost = rows.reduce((sum, row) => sum + Number(row.total_amount ?? 0), 0);
  const previewTotal = Math.round(Number(form.unitPrice || 0) * 100) * Number(form.quantity || 0) / 100;
  const columns = [
    { key: "product_name", header: "Ekmek Türü" },
    { key: "quantity", header: "Gelen Adet", align: "right", render: (row) => <strong>{row.quantity}</strong> },
    { key: "unit_price", header: "Birim Alış", align: "right", render: (row) => row.unit_price == null ? "—" : money(row.unit_price) },
    { key: "total_amount", header: "Toplam Tutar", align: "right", render: (row) => row.total_amount == null ? "—" : money(row.total_amount) },
    { key: "note", header: "Açıklama", render: (row) => row.note || "—" },
    { key: "created_at", header: "Kayıt Saati", render: (row) => dateTimeTR(row.created_at) },
    {
      key: "actions",
      header: "İşlem",
      render: (row) => (
        <button className="ghost-button" type="button" onClick={() => startEdit(row)} disabled={saving}>
          Düzenle
        </button>
      ),
    },
  ];

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <StatCard title="Seçili Gün Gelen Ekmek" value={`${totalQuantity} adet`} tone="success" />
        <StatCard title="Teslimat Kaydı" value={rows.length} />
        <StatCard title="Günlük Toplam Alış Tutarı" value={money(totalCost)} />
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>{editing ? "Ekmek Girişini Düzelt" : "Gelen Ekmek Girişi"}</h2>
            <p>Her teslimatta gelen ekmek adedini kaydedin. Kayıtlar doğrudan ürün stoğuna eklenir.</p>
          </div>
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
            Gelen Ekmek Adedi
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
          <label>
            Birim Alış Fiyatı (TL)
            <input type="number" inputMode="decimal" min="0" max="9999999999" step="0.01" required value={form.unitPrice} onChange={(event) => setForm((current) => ({ ...current, unitPrice: event.target.value }))} disabled={saving} placeholder="Örn. 12,50" />
          </label>
          <div className="span-2" aria-live="polite" style={{ background: "var(--surface-soft)", padding: 16, borderRadius: 8 }}>
            Toplam Alış Tutarı: <strong style={{ fontSize: "1.5rem" }}>{money(Number.isFinite(previewTotal) ? previewTotal : 0)}</strong>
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
              <button type="button" className="ghost-button" onClick={clearEdit} disabled={saving}>
                Düzenlemeyi İptal Et
              </button>
            )}
            <button className="primary-button" type="submit" disabled={saving || (!editing && products.length === 0)}>
              {saving ? "Kaydediliyor..." : editing ? "Adedi Güncelle" : "Ekmek Girişini Kaydet"}
            </button>
          </div>
        </form>
        {products.length === 0 && (
          <p style={{ marginTop: 12 }}>
            Ekmek ürünü bulunamadı. Önce ürünler listesine adı "Ekmek" geçen aktif bir ürün ekleyin.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Günlük Ekmek Teslimatları</h2>
            <p>Tarih seçerek o günkü girişleri inceleyebilir ve yanlış girilen adedi düzeltebilirsiniz.</p>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          loading={loading}
          emptyText="Seçilen tarihte henüz ekmek teslimatı yok."
        />
      </section>
    </div>
  );
}
