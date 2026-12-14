import { useEffect, useMemo, useState } from "react";
import Modal from "../components/Modal.jsx";
import DataTable from "../components/DataTable.jsx";
import StatCard from "../components/StatCard.jsx";
import { getErrorMessage, shortagesApi } from "../services/api.js";
import { dateTimeTR } from "../utils/format.js";
import { getUser } from "../utils/auth.js";

const emptyForm = { product_id: null, product_name: "", quantity: "1", note: "" };
const filters = [
  { value: "active", label: "Aktif Eksikler" },
  { value: "pending", label: "Bekleyenler" },
  { value: "ordered", label: "Sipariş Verilenler" },
  { value: "received", label: "Gelenler" },
  { value: "all", label: "Tümü" },
];
const statusNames = { pending: "Bekliyor", ordered: "Sipariş Verildi", received: "Geldi" };

export default function Shortages({ notify }) {
  const [filter, setFilter] = useState("active");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [receiptQuantity, setReceiptQuantity] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searchingProducts, setSearchingProducts] = useState(false);
  const canDelete = getUser()?.role === "admin";

  const reload = async (status = filter) => {
    setLoading(true);
    try {
      const response = await shortagesApi.list(status);
      setRows(Array.isArray(response) ? response : []);
    } catch (error) {
      notify?.(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    shortagesApi.list(filter)
      .then((data) => { if (mounted) setRows(Array.isArray(data) ? data : []); })
      .catch((error) => { if (mounted) notify?.(getErrorMessage(error)); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [filter]);

  useEffect(() => {
    const term = form.product_name.trim();
    if (form.product_id || term.length < 2) {
      setSuggestions([]);
      setSearchingProducts(false);
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSearchingProducts(true);
      shortagesApi.searchProducts(term)
        .then((data) => { if (active) setSuggestions(Array.isArray(data) ? data : []); })
        .catch(() => { if (active) setSuggestions([]); })
        .finally(() => { if (active) setSearchingProducts(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [form.product_id, form.product_name]);

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr-TR");
    return rows.filter((row) => !q || [row.product_name, row.note, row.reported_by]
      .some((value) => String(value || "").toLocaleLowerCase("tr-TR").includes(q)));
  }, [rows, search]);

  const cancelEdit = () => {
    setForm(emptyForm);
    setSuggestions([]);
    setEditing(null);
  };

  const edit = (row) => {
    setEditing(row.id);
    setSuggestions([]);
    setForm({
      product_id: row.product_id || null,
      product_name: row.product_name,
      quantity: String(row.quantity),
      note: row.note || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = async (event) => {
    event.preventDefault();
    const name = form.product_name.trim();
    const quantity = Number(form.quantity);
    if (!name || name.length > 200) {
      notify?.("Ürün adını 1-200 karakter arasında girin.");
      return;
    }
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
      notify?.("Adet 1 ile 100000 arasında tam sayı olmalı.");
      return;
    }
    if (form.note.trim().length > 300) {
      notify?.("Not en fazla 300 karakter olabilir.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        product_id: form.product_id,
        product_name: name,
        quantity,
        note: form.note.trim(),
      };
      if (editing) {
        await shortagesApi.update(editing, payload);
        notify?.("Eksik ürün güncellendi.", "success");
      } else {
        await shortagesApi.create(payload);
        notify?.("Ürün eksik listesine eklendi.", "success");
      }
      cancelEdit();
      await reload();
    } catch (error) {
      notify?.(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (row, status) => {
    setBusyId(row.id);
    try {
      await shortagesApi.setStatus(row.id, status);
      notify?.(status === "received" ? "Ürün geldi olarak işaretlendi. Stok değişmedi." : "Eksik listesi güncellendi.", "success");
      await reload();
    } catch (error) {
      notify?.(getErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const remaining = (row) => Math.max(0, Number(row.quantity) - Number(row.received_quantity ?? 0));
  const openReceipt = (row) => {
    setReceipt(row);
    setReceiptQuantity("");
    setReceiptError("");
  };
  const saveReceipt = async (event) => {
    event.preventDefault();
    if (!receipt || busyId !== null) return;
    const quantity = Number(receiptQuantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > remaining(receipt)) {
      setReceiptError("Gelen adet 1 ile kalan adet arasında olmalıdır.");
      return;
    }
    setBusyId(receipt.id);
    setReceiptError("");
    try {
      const updated = await shortagesApi.setStatus(receipt.id, "received", quantity);
      setReceipt(null);
      notify?.(updated.status === "received" ? "Tüm ürünler geldi. Kayıt kapatıldı." : "Gelen adet kaydedildi. Kalan adet listede duruyor.", "success");
      await reload();
    } catch (error) {
      setReceiptError(getErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`${row.product_name} eksik listesinden kalıcı olarak silinsin mi?`)) return;
    setBusyId(row.id);
    try {
      await shortagesApi.remove(row.id);
      notify?.("Eksik kaydı silindi.", "success");
      if (editing === row.id) cancelEdit();
      await reload();
    } catch (error) {
      notify?.(getErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    { key: "product_name", header: "Eksik Ürün", render: (row) => <strong>{row.product_name}</strong> },
    { key: "quantity", header: "İstenen Adet", align: "right", render: (row) => <strong>{row.quantity}</strong> },
    { key: "received_quantity", header: "Gelen Adet", align: "right", render: (row) => Number(row.received_quantity ?? 0) },
    { key: "remaining", header: "Kalan Adet", align: "right", render: (row) => <strong>{remaining(row)}</strong> },
    { key: "note", header: "Not", render: (row) => row.note || "—" },
    { key: "status", header: "Durum", render: (row) => <span className={`shortage-status shortage-status-${row.status}`}>{row.status !== "received" && Number(row.received_quantity) > 0 ? "Kısmen Geldi" : statusNames[row.status] || row.status}</span> },
    { key: "reported_by", header: "Ekleyen", render: (row) => row.reported_by || "—" },
    { key: "created_at", header: "Eklenme", render: (row) => dateTimeTR(row.created_at) },
    {
      key: "actions", header: "İşlemler",
      render: (row) => (
        <div className="shortage-actions">
          {row.status !== "received" && (
            <button type="button" className="ghost-button" onClick={() => edit(row)} disabled={busyId !== null || saving}>Düzenle</button>
          )}
          {row.status === "pending" && (
            <button type="button" className="ghost-button" onClick={() => changeStatus(row, "ordered")} disabled={busyId !== null || saving}>Sipariş Verildi</button>
          )}
          {row.status !== "received" && (
            <button type="button" className="primary-button" onClick={() => openReceipt(row)} disabled={busyId !== null || saving}>Gelen Adet Gir</button>
          )}
          {row.status === "received" && (
            <button type="button" className="ghost-button" onClick={() => { if (window.confirm("Bu kaydı yeniden açmak gelen adet sayısını sıfırlayacak. Devam edilsin mi?")) changeStatus(row, "pending"); }} disabled={busyId !== null || saving}>Tekrar Aç</button>
          )}
          {row.status === "ordered" && (
            <button type="button" className="ghost-button" onClick={() => changeStatus(row, "pending")} disabled={busyId !== null || saving}>Bekliyor</button>
          )}
          {canDelete && (
            <button type="button" className="ghost-button" onClick={() => remove(row)} disabled={busyId !== null || saving}>Sil</button>
          )}
        </div>
      ),
    },
  ];

  const pendingCount = rows.filter((row) => row.status === "pending").length;
  const orderedCount = rows.filter((row) => row.status === "ordered").length;
  const receivedCount = rows.filter((row) => row.status === "received").length;

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <StatCard title="Görüntülenen Kayıt" value={rows.length} />
        <StatCard title="Bekleyen" value={pendingCount} />
        <StatCard title="Sipariş Verilen" value={orderedCount} />
        <StatCard title="Geldi" value={receivedCount} tone="success" />
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>{editing ? "Eksik Ürünü Düzenle" : "Eksik Ürün Ekle"}</h2>
            <p>Rafta biten ürünleri kaydedin. Katalogdaki ürünü seçebilir veya ürün adını elle yazabilirsiniz.</p>
          </div>
        </div>
        <form className="form-grid" onSubmit={save}>
          <div className="span-2">
            <label htmlFor="shortage-product">Ürün Adı</label>
            <input
              id="shortage-product" type="search" required maxLength={200}
              value={form.product_name} autoComplete="off"
              placeholder="Örn. Coca-Cola 1 L veya barkod girin..."
              disabled={saving}
              onChange={(event) => {
                setForm((current) => ({ ...current, product_id: null, product_name: event.target.value }));
                setSuggestions([]);
              }}
            />
            {form.product_id && <small className="shortage-selection">Ürün kataloğundan seçildi.</small>}
            {searchingProducts && !form.product_id && <small>Ürünler aranıyor...</small>}
            {suggestions.length > 0 && (
              <div className="shortage-suggestions" role="listbox" aria-label="Katalogdaki ürünler">
                {suggestions.map((product) => (
                  <button key={product.id} type="button" role="option" aria-selected={false}
                    onClick={() => {
                      setForm((current) => ({ ...current, product_id: product.id, product_name: product.name }));
                      setSuggestions([]);
                    }}>
                    <strong>{product.name}</strong>
                    {product.barcode && <small>{product.barcode}</small>}
                  </button>
                ))}
              </div>
            )}
          </div>
          <label>
            Eksik Adet
            <input type="number" min="1" max="100000" step="1" required inputMode="numeric"
              value={form.quantity} disabled={saving}
              onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} />
          </label>
          <label>
            Not (isteğe bağlı)
            <input type="text" maxLength={300} placeholder="Örn. Yarın sipariş ver"
              value={form.note} disabled={saving}
              onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} />
          </label>
          <div className="form-actions span-2">
            {editing && <button type="button" className="ghost-button" disabled={saving} onClick={cancelEdit}>Vazgeç</button>}
            <button type="submit" className="primary-button" disabled={saving}>{saving ? "Kaydediliyor..." : editing ? "Değişiklikleri Kaydet" : "Eksik Listesine Ekle"}</button>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Eksik Listesi</h2>
            <p>Eksikleri takip edin, sipariş verilenleri ve gelenleri işaretleyin.</p>
          </div>
          <button type="button" className="ghost-button" onClick={() => reload()} disabled={loading || saving}>Yenile</button>
        </div>
        <div className="shortage-filters">
          {filters.map((option) => (
            <button key={option.value} type="button" className={filter === option.value ? "primary-button" : "ghost-button"}
              onClick={() => setFilter(option.value)}>{option.label}</button>
          ))}
        </div>
        <div style={{ maxWidth: 400, margin: "16px 0" }}>
          <input type="search" aria-label="Eksiklerde ara" placeholder="Ürün, not veya ekleyen ara..."
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <DataTable rows={visible} columns={columns} loading={loading} emptyText="Bu filtrede eksik ürün bulunmuyor." />
        <p className="shortage-hint">Önemli: Gelen adet kaydı stok artırmaz. Gelen ürünün stok girişi veya faturası ayrıca kaydedilmelidir. Listede en son 500 kayıt gösterilir.</p>
      </section>
      <Modal title="Gelen Ürün Adedi" open={Boolean(receipt)} onClose={() => { if (busyId === null) setReceipt(null); }}>
        {receipt && <form className="form-grid" onSubmit={saveReceipt}>
          <div className="span-2"><strong>{receipt.product_name}</strong><p>İstenen: {receipt.quantity} · Gelen: {receipt.received_quantity ?? 0} · Kalan: {remaining(receipt)}</p></div>
          <label className="span-2">Bu teslimatta gelen adet<input type="number" min="1" max={remaining(receipt)} step="1" required autoFocus inputMode="numeric" value={receiptQuantity} onChange={(event) => setReceiptQuantity(event.target.value)} disabled={busyId !== null} /></label>
          {receiptError && <p className="span-2" role="alert">{receiptError}</p>}
          <div className="form-actions span-2"><button type="button" className="ghost-button" disabled={busyId !== null} onClick={() => setReceiptQuantity(String(remaining(receipt)))}>Tamamı Geldi</button><button type="submit" className="primary-button" disabled={busyId !== null}>Kaydet</button></div>
        </form>}
      </Modal>
    </div>
  );
}
