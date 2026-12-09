import { useEffect, useMemo, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import { productsApi, stockCountsApi, getErrorMessage } from "../services/api.js";
import { getUser } from "../utils/auth.js";

export default function StockCount({ notify }) {
  const [products, setProducts] = useState([]);
  const [summaryData, setSummaryData] = useState(null);
  const [history, setHistory] = useState([]);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [rows, setRows] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const isAllowed = ["admin", "warehouse"].includes(String(getUser()?.role || "").toLowerCase());

  const load = async () => {
    setLoading(true);
    try {
      const [prodList, sumRes] = await Promise.all([productsApi.list(), stockCountsApi.summary()]);
      setProducts(Array.isArray(prodList) ? prodList : []);
      setSummaryData(sumRes?.summary || null);
      setHistory(Array.isArray(sumRes?.history) ? sumRes.history : []);
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const addProductRow = (product, countedQty = null) => {
    setPreview(null);
    setRows((prev) => {
      if (prev.some((r) => r.product_id === product.id)) return prev;
      const sys = Number(product.stock ?? 0);
      return [
        {
          product_id: product.id,
          name: product.name,
          barcode: product.barcode || "",
          system_stock: sys,
          counted_qty: countedQty !== null ? String(countedQty) : String(sys),
          note: "Fiziksel sayım",
        },
        ...prev,
      ];
    });
  };

  const handleBarcodeSubmit = (e) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const match = products.find((p) => String(p.barcode || "").trim() === code);
    if (!match) {
      notify(`Barkod bulunamadı: ${code}`);
      return;
    }
    addProductRow(match);
    setBarcodeInput("");
  };

  const searchMatches = useMemo(() => {
    const q = searchInput.trim().toLocaleLowerCase("tr");
    if (!q) return [];
    return products
      .filter((p) => `${p.name || ""} ${p.barcode || ""}`.toLocaleLowerCase("tr").includes(q))
      .slice(0, 10);
  }, [products, searchInput]);

  const handleCsvImport = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [String(p.barcode).trim(), p]));
      const imported = [];
      for (const line of lines) {
        const cols = line.split(/[;,	]/).map((c) => c.trim());
        if (cols.length < 2) continue;
        const p = byBarcode.get(cols[0]);
        const qty = Number(cols[1].replace(",", "."));
        if (!p || !Number.isFinite(qty) || qty < 0) continue;
        imported.push({
          product_id: p.id,
          name: p.name,
          barcode: p.barcode || "",
          system_stock: Number(p.stock ?? 0),
          counted_qty: String(qty),
          note: cols[2] || "CSV sayım",
        });
      }
      setRows(imported);
      setPreview(null);
      notify(`${imported.length} satır içe aktarıldı.`, "success");
    } catch (error) {
      notify(getErrorMessage(error));
    }
    event.target.value = "";
  };

  const runPreview = async () => {
    if (!rows.length) return;
    setBusy(true);
    try {
      const entries = rows.map((r) => ({
        product_id: r.product_id,
        barcode: r.barcode,
        counted_qty: r.counted_qty,
        note: r.note,
      }));
      const res = await stockCountsApi.preview(entries);
      setPreview(res?.items || []);
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const runCommit = async () => {
    if (!preview || !rows.length) return;
    setBusy(true);
    try {
      const previewById = new Map((preview || []).map((p) => [p.product_id, p]));
      const entries = rows.map((r) => ({
        product_id: r.product_id,
        barcode: r.barcode,
        counted_qty: r.counted_qty,
        expected_current_stock: previewById.get(r.product_id)?.current_stock ?? String(r.system_stock),
        note: r.note,
      }));
      const res = await stockCountsApi.commit(entries);
      setRows([]);
      setPreview(null);
      await load();
      notify(`${res?.applied ?? 0} ürün için stok düzeltme hareketi kaydedildi.`, "success");
    } catch (error) {
      notify(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stock-count-page">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Toplu Stok Sayımı ve Mutabakat</h2>
            {summaryData && (
              <p>
                Toplam: <strong>{summaryData.total_products}</strong> · Pozitif:{" "}
                <strong>{summaryData.positive_stock}</strong> · Sıfır: <strong>{summaryData.zero_stock}</strong> ·
                Negatif: <strong>{summaryData.negative_stock}</strong> · Hareket Yok:{" "}
                <strong>{summaryData.no_movements}</strong>
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleBarcodeSubmit} className="online-controls">
          <label>
            Barkod Okut
            <input
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Barkod + Enter"
              disabled={!isAllowed || busy}
            />
          </label>
          <label>
            Ürün Ara
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ürün adı..."
              disabled={!isAllowed || busy}
            />
          </label>
          <label>
            CSV / TSV İçe Aktar (barkod;miktar;not)
            <input type="file" accept=".csv,.tsv,.txt" disabled={!isAllowed || busy} onChange={handleCsvImport} />
          </label>
        </form>

        {searchMatches.length > 0 && (
          <div className="state-box">
            {searchMatches.map((p) => (
              <button key={p.id} type="button" onClick={() => { addProductRow(p); setSearchInput(""); }} style={{ margin: 4 }}>
                + {p.name} ({p.barcode || p.id})
              </button>
            ))}
          </div>
        )}

        {rows.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <DataTable
              loading={false}
              rows={rows}
              columns={[
                { key: "name", header: "Ürün" },
                { key: "barcode", header: "Barkod" },
                { key: "system_stock", header: "Sistem Stoğu" },
                {
                  key: "counted_qty",
                  header: "Fiziksel Sayım",
                  render: (r) => (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={r.counted_qty}
                      disabled={busy}
                      onChange={(e) => {
                        setPreview(null);
                        const val = e.target.value;
                        setRows((prev) => prev.map((x) => (x.product_id === r.product_id ? { ...x, counted_qty: val } : x)));
                      }}
                    />
                  ),
                },
                {
                  key: "diff",
                  header: "Fark",
                  render: (r) => {
                    const diff = Number(r.counted_qty) - Number(r.system_stock);
                    return Number.isFinite(diff) ? diff.toFixed(2) : "—";
                  },
                },
                {
                  key: "remove",
                  header: "",
                  render: (r) => (
                    <button type="button" disabled={busy} onClick={() => setRows((prev) => prev.filter((x) => x.product_id !== r.product_id))}>
                      Kaldır
                    </button>
                  ),
                },
              ]}
            />
            <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
              <button type="button" disabled={busy || !isAllowed} onClick={runPreview}>
                Sayım Önizle
              </button>
              <button type="button" disabled={busy || !preview || !isAllowed} onClick={runCommit}>
                Onayla ve Stok Hareketi Oluştur
              </button>
            </div>
          </div>
        )}

        {preview && (
          <div className="state-box" role="status" style={{ marginTop: 12 }}>
            <strong>Önizleme ({preview.length} ürün):</strong>
            {preview.map((item, i) => (
              <div key={i}>
                {item.product_name || item.barcode}: Sistem {item.current_stock} → Sayım {item.counted_qty} (Fark:{" "}
                {item.diff}) [{item.status}] {item.error ? `— ${item.error}` : ""}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <h3>Son Sayım Hareketleri</h3>
        <DataTable
          loading={loading}
          rows={history}
          columns={[
            { key: "movement_date", header: "Tarih" },
            { key: "product", header: "Ürün", render: (m) => m.product?.name || m.product_id },
            { key: "type", header: "Tür" },
            { key: "quantity", header: "Miktar" },
            { key: "note", header: "Not / Kullanıcı" },
          ]}
        />
      </section>
    </div>
  );
}
