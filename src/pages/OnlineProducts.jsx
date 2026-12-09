import { useEffect, useMemo, useState } from "react";
import DataTable from "../components/DataTable.jsx";
import Modal from "../components/Modal.jsx";
import { productsApi, getErrorMessage } from "../services/api.js";
import { getUser } from "../utils/auth.js";
import { money } from "../utils/format.js";

const localDate = (raw) => {
  if (!raw) return "";
  const d = new Date(raw);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16);
};

export default function OnlineProducts({ notify }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [readiness, setReadiness] = useState("");
  const [selected, setSelected] = useState([]);
  const [scope, setScope] = useState("selected");
  const [action, setAction] = useState("publish");
  const [percent, setPercent] = useState("");
  const [preview, setPreview] = useState(null);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [modalImageUrl, setModalImageUrl] = useState("");
  const [modalPreviewUrl, setModalPreviewUrl] = useState("");
  const isAdmin = String(getUser()?.role || "").toLowerCase() === "admin";
  const load = async () => {
    setLoading(true);
    try { const rows = await productsApi.list(); setProducts(Array.isArray(rows) ? rows : []); }
    catch (error) { setProducts([]); notify(getErrorMessage(error)); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { setPreview(null); }, [category, selected, scope, action, percent]);
  const readinessOf = (p) => {
    if (p.is_online_active && p.is_active) return "live";
    if (Number(p.stock ?? 0) <= 0) return "needs_count";
    if (!p.sale_price || Number(p.sale_price) <= 0) return "needs_price";
    if (!p.image_url || !String(p.image_url).trim()) return "needs_image";
    return "ready";
  };
  const readinessLabel = {
    live: "İnternette yayında",
    needs_count: "Sayım gerekli",
    needs_price: "Fiyat onayı gerekli",
    needs_image: "Görsel eksik",
    ready: "Satışa hazır",
  };
  const categories = [...new Set(products.map(p => p.category).filter(Boolean))].sort();
  const filtered = useMemo(() => products.filter(p => (!category || p.category === category) && (!readiness || readinessOf(p) === readiness) && `${p.name} ${p.barcode || ""}`.toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"))), [products,category,readiness,search]);
  const selectReady = () => setSelected(filtered.filter(p => readinessOf(p) === "ready").map(p => p.id));
  const toggle = (id) => setSelected(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids,id]);
  const edit = (p) => {
    setEditing(p);
    setModalImageUrl(p.image_source_url || "");
    setModalPreviewUrl("");
    setForm({ is_online_active:p.is_online_active, is_campaign:p.is_campaign, campaign_price:p.campaign_price ?? "", campaign_start_at:localDate(p.campaign_start_at), campaign_end_at:localDate(p.campaign_end_at), online_description:p.online_description || "", online_sort_order:p.online_sort_order || 0 });
  };
  const importModalImage = async () => {
    if (!editing || !modalImageUrl.trim()) return;
    setBusy(true);
    try {
      const updated = await productsApi.importImage(editing.id, modalImageUrl.trim());
      setEditing(updated); setModalPreviewUrl(""); await load();
      notify("Ürün görseli URL üzerinden kaydedildi.", "success");
    } catch (error) { notify(getErrorMessage(error)); } finally { setBusy(false); }
  };
  const removeModalImage = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const updated = await productsApi.removeImage(editing.id);
      setEditing(updated); setModalImageUrl(""); setModalPreviewUrl(""); await load();
      notify("Ürün görseli kaldırıldı.", "success");
    } catch (error) { notify(getErrorMessage(error)); } finally { setBusy(false); }
  };
  const save = async (event) => {
    event.preventDefault(); setBusy(true);
    try {
      await productsApi.updateOnline(editing.id, { ...form, campaign_price:String(form.campaign_price || "") || null, campaign_start_at:form.campaign_start_at ? new Date(form.campaign_start_at).toISOString() : null, campaign_end_at:form.campaign_end_at ? new Date(form.campaign_end_at).toISOString() : null, online_sort_order:Number(form.online_sort_order) });
      setEditing(null); setPreview(null); await load(); notify("Online satış ayarları kaydedildi.","success");
    } catch (error) { notify(getErrorMessage(error)); } finally { setBusy(false); }
  };
  const bulk = async (dryRun) => {
    if ((scope === "selected" && !selected.length) || (scope === "category" && !category)) { notify("Ürün seçin veya bir kategori belirleyin."); return; }
    setBusy(true);
    try {
      const result = await productsApi.bulkOnline({ ...(scope === "selected" ? {ids:selected} : {category}), action, percent, dry_run:dryRun });
      if (dryRun) setPreview(result);
      else { setPreview(null); setSelected([]); await load(); notify(`${result.count} ürün güncellendi.`,"success"); }
    } catch (error) { setPreview(null); notify(getErrorMessage(error)); } finally { setBusy(false); }
  };
  const field = (key,value) => setForm(f => ({...f,[key]:value}));
  return <div className="online-products">
    <section className="panel">
      <div className="panel-header"><div><h2>Online ürün yönetimi</h2><p>Ürünler ERP kataloğundan gelir. Kampanya fiyatı yalnız online satışa uygulanır.</p></div></div>
      {!isAdmin && <p role="status">Değişiklik yapmak için yönetici yetkisi gerekir.</p>}
      <div className="online-controls">
        <label>Ürün veya barkod<input value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label>Kategori<select value={category} disabled={busy} onChange={e => {setCategory(e.target.value);setSelected([]);}}><option value="">Tüm kategoriler</option>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Hazırlık durumu<select value={readiness} disabled={busy} onChange={e => {setReadiness(e.target.value);setSelected([]);}}><option value="">Tümü</option><option value="ready">Satışa hazır</option><option value="live">İnternette yayında</option><option value="needs_count">Sayım gerekli</option><option value="needs_image">Görsel eksik</option><option value="needs_price">Fiyat onayı gerekli</option></select></label>
        {isAdmin && <button type="button" disabled={busy || loading} onClick={selectReady}>Satışa Hazırları Seç</button>}
        <span>{filtered.length} ürün · {selected.length} seçili</span>
      </div>
      {isAdmin && <div className="online-controls">
        <label>İşlem kapsamı<select value={scope} disabled={busy} onChange={e => setScope(e.target.value)}><option value="selected">Seçili ürünler</option><option value="category">Kategorinin tamamı</option></select></label>
        <label>Toplu işlem<select value={action} disabled={busy} onChange={e => setAction(e.target.value)}><option value="publish">Online yayına al</option><option value="unpublish">Online yayından kaldır</option><option value="price_percent">ERP satış fiyatını yüzde değiştir</option></select></label>
        {action === "price_percent" && <label>Yüzde (+ zam / − indirim)<input inputMode="decimal" value={percent} disabled={busy} onChange={e => setPercent(e.target.value)} placeholder="Örn. -10 veya 15" /></label>}
        <button type="button" disabled={busy || loading} onClick={() => bulk(true)}>Önizle</button>
        <button type="button" disabled={busy || !preview} onClick={() => bulk(false)}>Önizlenen işlemi uygula</button>
      </div>}
      {action === "price_percent" && <p>Bu işlem ERP fiziksel satış fiyatını da değiştirir. Yalnız online indirim için ürünün kampanya ayarını kullanın.</p>}
      {preview && <div className="state-box" role="status"><strong>{preview.count} ürün etkilenecek.</strong><p>Önizleme anındaki değerler; uygulamada güncel fiyatlar tekrar doğrulanır.</p>{preview.preview?.map(p => <div key={p.id}>{p.name}: {p.before} → {p.after}</div>)}</div>}
      <DataTable loading={loading} rows={filtered} columns={[
        {key:"selection",header:"Seç",render:p => <input type="checkbox" aria-label={`${p.name} seç`} disabled={!isAdmin || busy} checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />},
        {key:"name",header:"Ürün"},{key:"barcode",header:"Barkod"},{key:"category",header:"Kategori"},
        {key:"sale_price",header:"ERP fiyatı",render:p => money(p.sale_price)},
        {key:"stock",header:"Kullanılabilir stok"},
        {key:"online",header:"Online",render:p => !p.is_active ? "ERP pasif" : p.is_online_active ? "Yayında" : "Kapalı"},
        {key:"readiness",header:"Hazırlık",render:p => readinessLabel[readinessOf(p)]},
        {key:"campaign",header:"Kampanya",render:p => p.is_campaign ? money(p.campaign_price) : "—"},
        {key:"edit",header:"",render:p => <button type="button" disabled={!isAdmin || busy} onClick={() => edit(p)}>Düzenle</button>},
      ]} />
    </section>
    <Modal open={!!editing} title={editing?.name || "Online ayarları"} onClose={() => {if (!busy) setEditing(null);}}>
      <form onSubmit={save} className="online-form">
        <p>ERP fiyatı: {money(editing?.sale_price)} · Fiziksel fiyat bu formda değişmez.</p>
        <label><input type="checkbox" checked={!!form.is_online_active} onChange={e => field("is_online_active",e.target.checked)} /> Online satışa açık</label>
        <label><input type="checkbox" checked={!!form.is_campaign} onChange={e => field("is_campaign",e.target.checked)} /> Online kampanya</label>
        <label>Kampanya fiyatı<input inputMode="decimal" value={form.campaign_price ?? ""} onChange={e => field("campaign_price",e.target.value)} /></label>
        <label>Başlangıç (yerel saat)<input type="datetime-local" value={form.campaign_start_at || ""} onChange={e => field("campaign_start_at",e.target.value)} /></label>
        <label>Bitiş (yerel saat)<input type="datetime-local" value={form.campaign_end_at || ""} onChange={e => field("campaign_end_at",e.target.value)} /></label>
        <label>Online açıklama<textarea maxLength={10000} value={form.online_description || ""} onChange={e => field("online_description",e.target.value)} /></label>
        <label>Sıralama<input type="number" min={-1000000} max={1000000} value={form.online_sort_order ?? 0} onChange={e => field("online_sort_order",e.target.value)} /></label>
        <hr />
        <div>
          <strong>Ürün Görseli (URL ile Ekle / Değiştir)</strong>
          <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:6 }}>
            {editing?.image_url && <img src={editing.image_url} alt={editing.name} style={{ width:48, height:48, objectFit:"contain" }} />}
            {modalPreviewUrl && <img src={modalPreviewUrl} alt="Önizleme" style={{ width:48, height:48, objectFit:"contain", border:"1px solid #16a34a" }} />}
            <input type="url" value={modalImageUrl} disabled={busy} onChange={e => setModalImageUrl(e.target.value)} placeholder="https://..." style={{ flex:1 }} />
            <button type="button" disabled={busy || !modalImageUrl.trim()} onClick={() => setModalPreviewUrl(modalImageUrl.trim())}>Önizle</button>
            <button type="button" disabled={busy || !modalImageUrl.trim()} onClick={importModalImage}>{editing?.image_url ? "Görseli Değiştir" : "Görseli Kaydet"}</button>
            {editing?.image_url && <button type="button" disabled={busy} onClick={removeModalImage}>Kaldır</button>}
          </div>
        </div>
        <button type="submit" disabled={busy}>Kaydet</button>
      </form>
    </Modal>
  </div>;
}
