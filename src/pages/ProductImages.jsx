import { useEffect, useMemo, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import Modal from "../components/Modal.jsx";
import { productsApi, getErrorMessage } from "../services/api.js";
import { getUser } from "../utils/auth.js";

const buildImgSrc = (url) => {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  return url.startsWith("/") ? url : `/${url}`;
};

export default function ProductImages({ notify }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [brandSearch, setBrandSearch] = useState("");
  const [editing, setEditing] = useState(null);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [bulkQueue, setBulkQueue] = useState([]);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const isAdmin = ["admin", "warehouse"].includes(String(getUser()?.role || "").toLowerCase());

  const load = async () => {
    setLoading(true);
    try {
      const rows = await productsApi.list();
      setProducts(Array.isArray(rows) ? rows : []);
    } catch (error) {
      setProducts([]);
      notify(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const stats = useMemo(() => {
    const total = products.length;
    const withImage = products.filter((p) => Boolean(p.image_url && String(p.image_url).trim())).length;
    return { total, withImage, missing: total - withImage };
  }, [products]);

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr");
    const bq = brandSearch.trim().toLocaleLowerCase("tr");
    return products.filter((p) => {
      const hasImage = Boolean(p.image_url && String(p.image_url).trim());
      if (onlyMissing && hasImage) return false;
      if (category && p.category !== category) return false;
      if (bq && !String(p.brand || "").toLocaleLowerCase("tr").includes(bq)) return false;
      if (q && !`${p.name || ""} ${p.barcode || ""}`.toLocaleLowerCase("tr").includes(q)) return false;
      return true;
    });
  }, [products, onlyMissing, category, search, brandSearch]);

  const openEdit = (product) => {
    setEditing(product);
    setImageUrlInput(product.image_source_url || "");
    setSelectedFile(null);
  };

  const handleSaveUrl = async (e) => {
    e.preventDefault();
    if (!imageUrlInput.trim()) return;
    setBusy(true);
    try {
      await productsApi.importImage(editing.id, imageUrlInput.trim());
      setEditing(null);
      await load();
      notify("Ürün görseli URL üzerinden kaydedildi.", "success");
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadFile = async () => {
    if (!selectedFile) return;
    setBusy(true);
    try {
      await productsApi.uploadImage(editing.id, selectedFile);
      setEditing(null);
      await load();
      notify("Ürün görseli yüklendi.", "success");
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleBulkFiles = (event) => {
    const files = Array.from(event.target.files || []);
    const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [String(p.barcode).trim(), p]));
    const byId = new Map(products.map((p) => [String(p.id), p]));
    const matched = files.map((file) => {
      const stem = file.name.replace(/\.[^.]+$/, "").trim();
      const product = byBarcode.get(stem) || byId.get(stem) || null;
      return {
        fileName: file.name,
        file,
        product,
        approved: Boolean(product),
        status: product ? "matched" : "unmatched",
      };
    });
    setBulkQueue(matched);
    event.target.value = "";
  };

  const handleBulkSuggestions = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const rows = JSON.parse(text);
      if (!Array.isArray(rows)) throw new Error("JSON dizisi bekleniyor.");
      const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [String(p.barcode).trim(), p]));
      const byId = new Map(products.map((p) => [String(p.id), p]));
      const queue = rows.map((row) => {
        const product = (row.barcode && byBarcode.get(String(row.barcode).trim())) || (row.product_id && byId.get(String(row.product_id))) || null;
        return {
          fileName: row.source_label || row.url || "",
          url: row.url,
          product,
          approved: false,
          status: product && row.url ? "ready" : "unmatched",
        };
      });
      setBulkQueue(queue);
    } catch (error) {
      notify(getErrorMessage(error));
    }
    event.target.value = "";
  };

  const applyBulkQueue = async () => {
    const approvedItems = bulkQueue.filter((item) => item.approved && item.product);
    if (!approvedItems.length) {
      notify("Onaylı eşleşme seçilmedi.");
      return;
    }
    setBusy(true);
    setBulkProgress({ done: 0, total: approvedItems.length });
    let success = 0;
    for (let i = 0; i < approvedItems.length; i++) {
      const item = approvedItems[i];
      try {
        if (item.file) {
          await productsApi.uploadImage(item.product.id, item.file);
        } else if (item.url) {
          await productsApi.importImage(item.product.id, item.url);
        }
        success++;
      } catch (error) {
        notify(`${item.product.name}: ${getErrorMessage(error)}`);
      }
      setBulkProgress({ done: i + 1, total: approvedItems.length });
    }
    setBusy(false);
    setBulkQueue([]);
    await load();
    notify(`${success}/${approvedItems.length} ürün görseli kaydedildi.`, "success");
  };

  return (
    <div className="product-images-page">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Ürün Görselleri Yönetimi</h2>
            <p>
              Görselli: <strong>{stats.withImage}</strong> / {stats.total} · Görselsiz:{" "}
              <strong>{stats.missing}</strong>
            </p>
          </div>
        </div>

        <div className="online-controls">
          <label>
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />{" "}
            Yalnız görseli olmayanlar
          </label>
          <label>
            Ürün / Barkod
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ara..." />
          </label>
          <label>
            Marka
            <input value={brandSearch} onChange={(e) => setBrandSearch(e.target.value)} placeholder="Marka..." />
          </label>
          <label>
            Kategori
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Tümü</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <span>{filtered.length} ürün listeleniyor</span>
        </div>

        {isAdmin && (
          <div className="online-controls">
            <label>
              Toplu Görsel Dosyası (barkod.jpg)
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={handleBulkFiles} />
            </label>
            <label>
              Öneri Listesi (JSON)
              <input type="file" accept="application/json" disabled={busy} onChange={handleBulkSuggestions} />
            </label>
          </div>
        )}

        {bulkQueue.length > 0 && (
          <div className="state-box" role="status">
            <strong>Toplu Eşleşme Önizlemesi ({bulkQueue.filter((x) => x.approved).length}/{bulkQueue.length} onaylı)</strong>
            {busy && <p>İlerleme: {bulkProgress.done} / {bulkProgress.total}</p>}
            <div style={{ maxHeight: 240, overflow: "auto", margin: "8px 0" }}>
              {bulkQueue.map((item, idx) => (
                <div key={idx} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}>
                  <input
                    type="checkbox"
                    disabled={!item.product || busy}
                    checked={item.approved}
                    onChange={() =>
                      setBulkQueue((q) => q.map((r, i) => (i === idx ? { ...r, approved: !r.approved } : r)))
                    }
                  />
                  <span>{item.fileName}</span>
                  <span>→</span>
                  <strong>{item.product ? `${item.product.name} (${item.product.barcode || item.product.id})` : "Eşleşmedi"}</strong>
                </div>
              ))}
            </div>
            <button type="button" disabled={busy} onClick={applyBulkQueue}>
              Onaylananları Uygula
            </button>{" "}
            <button type="button" disabled={busy} onClick={() => setBulkQueue([])}>
              Temizle
            </button>
          </div>
        )}

        <DataTable
          loading={loading}
          rows={filtered.slice(0, 200)}
          columns={[
            {
              key: "image",
              header: "Görsel",
              render: (p) =>
                p.image_url ? (
                  <img src={buildImgSrc(p.image_url)} alt={p.name} style={{ width: 40, height: 40, objectFit: "contain" }} />
                ) : (
                  <span>Yok</span>
                ),
            },
            { key: "name", header: "Ürün" },
            { key: "barcode", header: "Barkod" },
            { key: "brand", header: "Marka" },
            { key: "category", header: "Kategori" },
            { key: "image_source_url", header: "Kaynak", render: (p) => p.image_source_url || "—" },
            {
              key: "actions",
              header: "",
              render: (p) => (
                <button type="button" disabled={!isAdmin || busy} onClick={() => openEdit(p)}>
                  {p.image_url ? "Değiştir" : "Görsel Ekle"}
                </button>
              ),
            },
          ]}
        />
      </section>

      <Modal open={!!editing} title={editing?.name || "Görsel Ekle / Değiştir"} onClose={() => !busy && setEditing(null)}>
        <form onSubmit={handleSaveUrl} className="online-form">
          <label>
            Görsel URL (https://...)
            <input
              type="url"
              value={imageUrlInput}
              onChange={(e) => setImageUrlInput(e.target.value)}
              placeholder="https://..."
            />
          </label>
          <button type="submit" disabled={busy || !imageUrlInput.trim()}>
            URL'den İndir ve Kaydet
          </button>
          <hr />
          <label>
            Bilgisayardan Yükle (JPG/PNG/WebP, max 5MB)
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} />
          </label>
          <button type="button" disabled={busy || !selectedFile} onClick={handleUploadFile}>
            Dosyayı Yükle
          </button>
        </form>
      </Modal>
    </div>
  );
}
