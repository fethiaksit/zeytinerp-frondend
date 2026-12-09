import { clearAuth } from "../utils/auth.js";

const links = [
  { path: "/online-urunler", label: "Online Ürünler", icon: "▦" },
  { path: "/urun-gorselleri", label: "Ürün Görselleri", icon: "🖼" },
  { path: "/stok-sayimi", label: "Stok Sayımı", icon: "📦" },
  { path: "/", label: "Dashboard", icon: "▣" },
  { path: "/firmalar", label: "Firmalar", icon: "◆" },
  { path: "/cari-musteriler", label: "Cari Müşteriler", icon: "◉" },
  { path: "/personel", label: "Personel", icon: "●" },
  { path: "/gunluk-kasa", label: "Günlük Kasa", icon: "₺" },
  { path: "/ekmek-girisi", label: "Ekmek Girişi", icon: "🍞" },
  { path: "/cuzdan", label: "Cüzdan", icon: "💵" },
  { path: "/banka-cuzdani", label: "Banka Cüzdanı", icon: "▰" },
  { path: "/finans-borclari", label: "Finans Borçları", icon: "◈" },
  { path: "/finans-uyarilari", label: "Finans Uyarıları", icon: "!" },
  { path: "/finans-merkezi", label: "FINANS MERKEZİ", icon: "▤" },
  { path: "/giderler", label: "Giderler", icon: "↓" },
  { path: "/gelirler", label: "Gelirler", icon: "↑" },
];

function isActive(activePath, linkPath) {
  if (linkPath === "/") return activePath === "/";
  return activePath.startsWith(linkPath);
}

export default function Sidebar({ activePath, open, onClose }) {
  const logout = () => {
    clearAuth();
    onClose();
    window.location.href = "/login";
  };

  return (
    <>
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">M</div>
          <div>
            <strong>Market ERP</strong>
            <span>Yönetim Paneli</span>
          </div>
        </div>
        <nav className="nav-list">
          {links.map((link) => (
            <a
              key={link.path}
              href={link.path}
              className={`nav-item ${isActive(activePath, link.path) ? "active" : ""}`}
              onClick={onClose}
            >
              <span>{link.icon}</span>
              {link.label}
            </a>
          ))}
        </nav>
        <button className="nav-item logout-button" type="button" onClick={logout}>
          <span>⎋</span>
          Çıkış Yap
        </button>
      </aside>
      {open && <button className="sidebar-backdrop" type="button" aria-label="Menüyü kapat" onClick={onClose} />}
    </>
  );
}
