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

const isValidHttpUrl = (raw) => {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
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
  const [uploadMode, setUploadMode] = useState("url");
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [bulkQueue, setBulkQueue] = useState([]);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const [bulkReport, setBulkReport] = useState(null);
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
    setUploadMode("url");
    setImageUrlInput(product.image_source_url && isValidHttpUrl(product.image_source_url) ? product.image_source_url : "");
    setPreviewUrl("");
    setPreviewError("");
    setSelectedFile(null);
  };

  const handlePasteUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setImageUrlInput(text.trim());
        setPreviewError("");
      }
    } catch {
      notify("Panodan okunamadı. Lütfen Ctrl/Cmd+V ile yapıştırın.");
    }
  };

  const handlePreviewUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!isValidHttpUrl(trimmed)) {
      setPreviewUrl("");
      setPreviewError("Geçerli bir http:// veya https:// görsel adresi girin.");
      return;
    }
    setPreviewError("");
    setPreviewUrl(trimmed);
  };

  const handleSaveUrl = async (e) => {
    e.preventDefault();
    const trimmed = imageUrlInput.trim();
    if (!isValidHttpUrl(trimmed)) {
      notify("Geçerli bir http:// veya https:// görsel adresi girin.");
      return;
    }
    setBusy(true);
    try {
      await productsApi.importImage(editing.id, trimmed);
      setEditing(null);
      await load();
      notify("Ürün görseli URL üzerinden indirilip kalıcı olarak kaydedildi.", "success");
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

  const handleRemoveImage = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await productsApi.removeImage(editing.id);
      setEditing(null);
      await load();
      notify("Ürün görseli kaldırıldı.", "success");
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
        barcode: stem,
        file,
        product,
        willReplace: Boolean(product?.image_url),
        approved: Boolean(product),
        status: product ? "matched" : "unmatched",
      };
    });
    setBulkReport(null);
    setBulkQueue(matched);
    event.target.value = "";
  };

  const handleBulkCsvOrJson = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [String(p.barcode).trim(), p]));
      const byId = new Map(products.map((p) => [String(p.id), p]));
      let rows = [];
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) throw new Error("JSON dizisi bekleniyor.");
        rows = parsed;
      } else {
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (let i = 0; i < lines.length; i++) {
          const cols = lines[i].split(/[;,	]/).map((c) => c.trim().replace(/^"|"$/g, ""));
          if (i === 0 && cols[0]?.toLowerCase() === "barcode") continue;
          if (cols.length >= 2) rows.push({ barcode: cols[0], url: cols[1] });
        }
      }
      const queue = rows.map((row) => {
        const barcode = String(row.barcode || "").trim();
        const url = String(row.image_url || row.url || "").trim();
        const product = (barcode && byBarcode.get(barcode)) || (row.product_id && byId.get(String(row.product_id))) || null;
        const validUrl = isValidHttpUrl(url);
        let status = "ready";
        if (!product) status = "unmatched_barcode";
        else if (!validUrl) status = "invalid_url";
        return {
          fileName: url || barcode,
          barcode,
          url,
          product,
          validUrl,
          willReplace: Boolean(product?.image_url),
          approved: Boolean(product && validUrl),
          status,
        };
      });
      setBulkReport(null);
      setBulkQueue(queue);
    } catch (error) {
      notify(getErrorMessage(error));
    }
    event.target.value = "";
  };

  const applyBulkQueue = async () => {
    const approvedItems = bulkQueue.filter((item) => item.approved && item.product && (item.file || item.validUrl));
    if (!approvedItems.length) {
      notify("Onaylı geçerli eşleşme seçilmedi.");
      return;
    }
    setBusy(true);
    setBulkProgress({ done: 0, total: approvedItems.length });
    const succeeded = [];
    const failed = [];
    for (let i = 0; i < approvedItems.length; i++) {
      const item = approvedItems[i];
      try {
        if (item.file) {
          await productsApi.uploadImage(item.product.id, item.file);
        } else if (item.url) {
          await productsApi.importImage(item.product.id, item.url);
        }
        succeeded.push(item.product.name);
      } catch (error) {
        failed.push(`${item.product.name} (${item.barcode || item.product.id}): ${getErrorMessage(error)}`);
      }
      setBulkProgress({ done: i + 1, total: approvedItems.length });
    }
    setBusy(false);
    setBulkQueue([]);
    setBulkReport({ succeededCount: succeeded.length, failed });
    await load();
    notify(`${succeeded.length}/${approvedItems.length} ürün görseli kaydedildi.`, succeeded.length > 0 ? "success" : "error");
  };

  const pct = bulkProgress.total > 0 ? Math.round((bulkProgress.done / bulkProgress.total) * 100) : 0;

  return (
    <div className="product-images-page">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Ürün Görselleri Yönetimi</h2>
            <p>
              Görselli: <strong>{stats.withImage}</strong> / {stats.total} · Görselsiz:{" "}
              <strong>{stats.missing}</strong> · Yalnızca kullanım hakkı uygun görseller ekleyin.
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
              Toplu Dosya (barkod.jpg)
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={handleBulkFiles} />
            </label>
            <label>
              Toplu CSV / TSV / JSON (barcode,image_url)
              <input type="file" accept=".csv,.tsv,.txt,.json,application/json,text/csv" disabled={busy} onChange={handleBulkCsvOrJson} />
            </label>
          </div>
        )}

        {bulkReport && (
          <div className="state-box" role="status">
            <strong>Toplu Aktarım Raporu: {bulkReport.succeededCount} başarılı, {bulkReport.failed.length} başarısız.</strong>
            {bulkReport.failed.map((msg, idx) => <div key={idx} style={{ color: "#b91c1c" }}>{msg}</div>)}
          </div>
        )}

        {bulkQueue.length > 0 && (
          <div className="state-box" role="status">
            <strong>
              Toplu Eşleşme Önizlemesi ({bulkQueue.filter((x) => x.approved).length}/{bulkQueue.length} onaylı ·{" "}
              {bulkQueue.filter((x) => x.status === "unmatched_barcode" || x.status === "unmatched").length} eşleşmeyen ·{" "}
              {bulkQueue.filter((x) => x.status === "invalid_url").length} geçersiz URL)
            </strong>
            {busy && <p>İlerleme: %{pct} ({bulkProgress.done} / {bulkProgress.total})</p>}
            <div style={{ maxHeight: 260, overflow: "auto", margin: "8px 0" }}>
              {bulkQueue.map((item, idx) => (
                <div key={idx} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}>
                  <input
                    type="checkbox"
                    disabled={!item.product || (item.url && !item.validUrl) || busy}
                    checked={item.approved}
                    onChange={() =>
                      setBulkQueue((q) => q.map((r, i) => (i === idx ? { ...r, approved: !r.approved } : r)))
                    }
                  />
                  {item.url && item.validUrl && (
                    <img src={item.url} alt="" style={{ width: 28, height: 28, objectFit: "contain" }} />
                  )}
                  <span>{item.barcode || item.fileName}</span>
                  <span>→</span>
                  <strong>
                    {item.product
                      ? `${item.product.name}${item.willReplace ? " [Mevcut görsel değişecek]" : ""}`
                      : "Eşleşmeyen barkod"}
                  </strong>
                  {item.status === "invalid_url" && <span style={{ color: "#b91c1c" }}>(Geçersiz URL)</span>}
                </div>
              ))}
            </div>
            <button type="button" disabled={busy} onClick={applyBulkQueue}>
              {busy ? `Aktarılıyor (%${pct})...` : "Onaylananları Aktar"}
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
        <div className="online-form">
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <button type="button" disabled={busy} onClick={() => setUploadMode("url")} style={{ fontWeight: uploadMode === "url" ? 700 : 400 }}>
              URL ile Görsel Ekle
            </button>
            <button type="button" disabled={busy} onClick={() => setUploadMode("file")} style={{ fontWeight: uploadMode === "file" ? 700 : 400 }}>
              Bilgisayardan Dosya Yükle
            </button>
          </div>

          <div style={{ display: "flex", gap: 16, alignItems: "center", marginBottom: 8 }}>
            <div>
              <small>Mevcut Görsel</small>
              <div style={{ width: 96, height: 96, border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {editing?.image_url ? (
                  <img src={buildImgSrc(editing.image_url)} alt={editing.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                ) : (
                  <small>Görsel yok</small>
                )}
              </div>
            </div>
            {previewUrl && (
              <div>
                <small>Yeni Önizleme</small>
                <div style={{ width: 96, height: 96, border: "1px solid #16a34a", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <img
                    src={previewUrl}
                    alt="Önizleme"
                    onError={() => setPreviewError("Önizleme yüklenemedi; URL geçersiz veya erişilemiyor olabilir.")}
                    style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                  />
                </div>
              </div>
            )}
          </div>
          {previewError && <p style={{ color: "#b91c1c" }}>{previewError}</p>}

          {uploadMode === "url" ? (
            <form onSubmit={handleSaveUrl} className="online-form">
              <label>
                Görsel URL (http:// veya https://)
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type="url"
                    value={imageUrlInput}
                    disabled={busy}
                    onChange={(e) => { setImageUrlInput(e.target.value); setPreviewError(""); }}
                    placeholder="https://..."
                    style={{ flex: 1 }}
                  />
                  <button type="button" disabled={busy} onClick={handlePasteUrl}>
                    Panodan Yapıştır
                  </button>
                </div>
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" disabled={busy || !imageUrlInput.trim()} onClick={handlePreviewUrl}>
                  Görseli Önizle
                </button>
                <button type="submit" disabled={busy || !imageUrlInput.trim()}>
                  {busy ? "İndiriliyor ve Kaydediliyor..." : editing?.image_url ? "Görseli Değiştir" : "Görseli Kaydet"}
                </button>
                {editing?.image_url && (
                  <button type="button" disabled={busy} onClick={handleRemoveImage}>
                    Görseli Kaldır
                  </button>
                )}
              </div>
            </form>
          ) : (
            <div className="online-form">
              <label>
                Bilgisayardan Yükle (JPG/JPEG/PNG/WebP, max 5MB)
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} />
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" disabled={busy || !selectedFile} onClick={handleUploadFile}>
                  {busy ? "Yükleniyor..." : editing?.image_url ? "Görseli Değiştir" : "Dosyayı Yükle"}
                </button>
                {editing?.image_url && (
                  <button type="button" disabled={busy} onClick={handleRemoveImage}>
                    Görseli Kaldır
                  </button>
                )}
              </div>
            </div>
          )}
          <small>Not: Yalnızca kullanım hakkına sahip olduğunuz ürün görsellerini ekleyin.</small>
        </div>
      </Modal>
    </div>
  );
}
