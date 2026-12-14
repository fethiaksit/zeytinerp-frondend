import { useEffect, useState } from "react";
import { debtSnapshot, getErrorMessage } from "../services/api.js";
import { money, dateTR, todayISO } from "../utils/format.js";

const kinds = [{key:"supplier_debt_total",label:"Firma",color:"#2563eb"},{key:"employee_debt_total",label:"Personel",color:"#d97706"},{key:"financial_debt_total",label:"Finans",color:"#7c3aed"}];
const fmt = new Intl.NumberFormat("tr-TR",{notation:"compact",maximumFractionDigits:1});
const months = new Intl.DateTimeFormat("tr-TR",{month:"short",year:"2-digit",timeZone:"UTC"});
function datesFor(count, today) {
  const [year,month] = today.split("-").map(Number);
  return Array.from({length:count},(_,i)=>{
    const offset = i-count+1;
    return offset===0 ? today : new Date(Date.UTC(year,month+offset,0)).toISOString().slice(0,10);
  });
}
const value = (row,key) => Number(row[key]);
const change = (row,prev,key) => value(row,key)-value(prev,key);
function Delta({amount,base}) {
  return <span style={{color:amount<0?"#15803d":amount>0?"#dc2626":"inherit",fontWeight:600}}>{amount>0?"+":""}{money(amount)} {amount<0?"azaldı":amount>0?"arttı":"değişmedi"}{base>0 && amount!==0 ? " (%"+(Math.abs(amount)/base*100).toLocaleString("tr-TR",{maximumFractionDigits:1})+")":""}</span>;
}
export default function MonthlyDebtChart({onSelect}) {
  const [count,setCount]=useState(6);
  const [series,setSeries]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError("");setSeries([]);
    const dates=datesFor(count,todayISO());
    (async()=>{
      try {
        const results=[];
        // Bound concurrent requests to avoid overloading the small ERP server.
        for(let i=0;i<dates.length;i+=3){
          if(!active)return;
          const batch=await Promise.all(dates.slice(i,i+3).map(async date=>{
            const row=await debtSnapshot.get(date);
            if(!row || !["total_debt",...kinds.map(k=>k.key)].every(key=>row[key]!=null && row[key]!=="" && Number.isFinite(Number(row[key]))))throw new Error("Eksik borç verisi: "+date);
            return {...row,date};
          }));
          results.push(...batch);
        }
        if(active)setSeries(results);
      }catch(err){if(active)setError(getErrorMessage(err));}
      finally{if(active)setLoading(false);}
    })();
    return ()=>{active=false;};
  },[count,revision]);
  const last=series.at(-1), prev=series.at(-2);
  const W=780,H=260,left=86,right=24,top=20,bottom=42;
  const nums=series.map(r=>value(r,"total_debt"));
  const hi=Math.max(1,...nums),lo=Math.min(0,...nums),range=hi-lo;
  const y=n=>top+(hi-n)/range*(H-top-bottom);
  const x=i=>left+i*(W-left-right)/Math.max(1,series.length-1);
  const ticks=Array.from({length:5},(_,i)=>lo+range*i/4);
  const barScale=Math.max(1,...kinds.flatMap(k=>[Math.abs(value(last||{},k.key))||0,Math.abs(value(prev||{},k.key))||0]));
  return <section className="panel">
    <div className="panel-header"><div><h2>Aylık Borç Takibi</h2><p>Geçmiş ay sonları ve bugünkü durum.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><select aria-label="Dönem" value={count} onChange={e=>setCount(Number(e.target.value))}><option value={3}>Son 3 ay</option><option value={6}>Son 6 ay</option><option value={12}>Son 12 ay</option></select><button type="button" className="ghost-button" onClick={()=>setRevision(v=>v+1)}>Yenile</button></div></div>
    {loading?<div className="state-box">Aylık borçlar hesaplanıyor…</div>:error?<div className="state-box" role="alert">{error} <button className="ghost-button" onClick={()=>setRevision(v=>v+1)}>Tekrar dene</button></div>:last&&prev&&<>
      <div className="stat-grid"><div className="stat-card"><span>Geçen ay sonu</span><strong>{money(prev.total_debt)}</strong></div><div className="stat-card"><span>Bugünkü toplam borç</span><strong>{money(last.total_debt)}</strong></div><div className="stat-card"><span>Bu ay borç değişimi</span><strong><Delta amount={change(last,prev,"total_debt")} base={value(prev,"total_debt")}/></strong></div></div>
      <h3>Toplam borç eğilimi</h3>
      <div style={{overflowX:"auto"}}><svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",minWidth:520,display:"block"}} role="img" aria-label="Aylara göre toplam borç grafiği">
        {ticks.map(t=><g key={t}><line x1={left} x2={W-right} y1={y(t)} y2={y(t)} stroke="currentColor" opacity=".14"/><text x={left-9} y={y(t)+4} textAnchor="end" fill="currentColor" fontSize="12">{fmt.format(t)} ₺</text></g>)}
        <polyline points={nums.map((n,i)=>x(i)+","+y(n)).join(" ")} fill="none" stroke="#2563eb" strokeWidth="3" strokeLinejoin="round"/>
        {series.map((r,i)=><g key={r.date}><circle cx={x(i)} cy={y(nums[i])} r="5" fill="#2563eb"><title>{dateTR(r.date)}: {money(r.total_debt)}</title></circle><text x={x(i)} y={H-12} textAnchor="middle" fill="currentColor" fontSize="11">{i===series.length-1?"Bugün":months.format(new Date(r.date+"T00:00:00Z"))}</text></g>)}
      </svg></div>
      <h3>Geçen aya göre borç türleri</h3>
      <div style={{display:"grid",gap:16}}>
      {kinds.map(k=><div key={k.key}><div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><strong>{k.label}</strong><Delta amount={change(last,prev,k.key)} base={value(prev,k.key)}/></div>{[prev,last].map((r,i)=><div key={r.date} style={{display:"grid",gridTemplateColumns:"90px minmax(0,1fr) auto",alignItems:"center",gap:8,marginTop:6}}><small>{i?"Bugün":"Geçen ay"}</small><div style={{height:12,background:"#94a3b822",borderRadius:4}}><div style={{height:"100%",width:(Math.abs(value(r,k.key))/barScale*100)+"%",background:k.color,opacity:i?1:.38,borderRadius:4}}/></div><small>{money(r[k.key])}</small></div>)}</div>)}
      </div>
      <details style={{marginTop:20}}><summary style={{cursor:"pointer"}}>Aylık rakamları ve ayrıntıları göster</summary><div style={{overflowX:"auto",marginTop:12}}><table style={{width:"100%",borderCollapse:"collapse",textAlign:"right"}}><thead><tr><th style={{textAlign:"left"}}>Tarih</th>{kinds.map(k=><th key={k.key}>{k.label}</th>)}<th>Toplam</th><th>Değişim</th></tr></thead><tbody>{series.map((r,i)=><tr key={r.date}><td style={{textAlign:"left"}}><button type="button" className="ghost-button" onClick={()=>onSelect(r.date)}>{dateTR(r.date)}</button></td>{kinds.map(k=><td key={k.key}>{money(r[k.key])}</td>)}<td>{money(r.total_debt)}</td><td>{i?<Delta amount={change(r,series[i-1],"total_debt")} base={value(series[i-1],"total_debt")}/>: "—"}</td></tr>)}</tbody></table></div></details>
      <p style={{fontSize:12,opacity:.8,marginTop:16}}>Geçmiş tutarlar mevcut işlem kayıtlarından yeniden hesaplanır; sabit ay sonu arşivi değildir. Silinen/değiştirilen işlemler, ücret değişiklikleri ve borç planı düzenlemeleri geçmişi etkileyebilir. Kayıt öncesi dönemlerde sıfır, borç olmadığına dair kesin kanıt değildir. Finans borçları vadesi gelmemiş taksitleri de içerir. Negatif firma/personel bakiyeleri mevcut net bakiye hesabına dahildir.</p>
    </>}
  </section>;
}
