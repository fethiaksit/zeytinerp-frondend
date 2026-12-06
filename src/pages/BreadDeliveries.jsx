import { useEffect, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import StatCard from "../components/StatCard.jsx";
import { breadDeliveriesApi, getErrorMessage } from "../services/api.js";
import { dateTimeTR, todayISO } from "../utils/format.js";

const initialForm = { productID: "", quantity: "", note: "" };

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
        setForm((current) => ({ ...current, productID: current.productID || String(items[0]?.id || "") }));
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
    setForm((current) => ({ productID: current.productID || String(products[0]?.id || ""), quantity: "", note: "" }));
  };

  const changeDay = (value) => {
    if (!value) return;
    clearEdit();
    setDay(value);
  };

  const startEdit = (row) => {
    setEditing(row.id);
    setForm({ productID: String(row.product_id), quantity: String(row.quantity), note: row.note || "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = async (event) => {
    event.preventDefault();
    const quantity = Number(form.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
      notify("Gelen ekmek adedini 1 ile 100000 arasında tam sayı olarak girin.");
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
        await breadDeliveriesApi.update(editing, { Quantity: quantity, Note: form.note.trim() });
        notify("Ekmek adedi ve stok kaydı güncellendi.", "success");
      } else {
        await breadDeliveriesApi.create({
          ProductID: productID,
          DeliveryDate: day,
          Quantity: quantity,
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
  const columns = [
    { key: "product_name", header: "Ekmek Türü" },
    { key: "quantity", header: "Gelen Adet", align: "right", render: (row) => <strong>{row.quantity}</strong> },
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
      <div className="stat-grid two">
        <StatCard title="Seçili Gün Gelen Ekmek" value={`${totalQuantity} adet`} tone="success" />
        <StatCard title="Teslimat Kaydı" value={rows.length} />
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
              onChange={(event) => setForm((current) => ({ ...current, productID: event.target.value }))}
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
