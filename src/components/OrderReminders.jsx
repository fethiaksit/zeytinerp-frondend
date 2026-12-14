import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../services/api.js";

const days = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"];
const initial = {name:"",weekday:1,time:"14:00",repeat_minutes:30};
const fmt = value => new Date(value).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"});
export default function OrderReminders() {
 const [rows,setRows]=useState([]);
 const [now,setNow]=useState(0);
 const [settings,setSettings]=useState(false);
 const [form,setForm]=useState(initial);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const sequence=useRef(0);
 const load=async()=>{
  const id=++sequence.current;
  try {
   const {data}=await api.get("/order-reminders");
   if(id===sequence.current){setRows(data.items || []);setNow(Date.parse(data.now));setError("");}
  } catch(e){if(id===sequence.current)setError(getErrorMessage(e));}
 };
 useEffect(()=>{
  load();
  const timer=window.setInterval(load,15000);
  window.addEventListener("focus",load);
  return ()=>{++sequence.current;window.clearInterval(timer);window.removeEventListener("focus",load);};
 },[]);
 const due=rows.find(r=>r.enabled && Date.parse(r.next_at)<=now);
 const act=async(action)=>{
  if(!due || busy)return;
  setBusy(true);
  try{
   await api.post("/order-reminders/"+due.id+"/action",{action,scheduled_at:due.scheduled_at,next_at:due.next_at});
   await load();
  }catch(e){await load();setError(getErrorMessage(e));}
  finally{setBusy(false);}
 };
 const create=async(e)=>{
  e.preventDefault();if(busy)return;setBusy(true);
  try{
   const [hour,minute]=form.time.split(":").map(Number);
   await api.post("/order-reminders",{name:form.name.trim(),weekday:Number(form.weekday),hour,minute,repeat_minutes:Number(form.repeat_minutes)});
   setForm(initial);await load();
  }catch(e){setError(getErrorMessage(e));}finally{setBusy(false);}
 };
 const show=Boolean(due)||settings;
 return <>
 <button type="button" className="ghost-button" style={{marginLeft:"auto"}} onClick={()=>{setSettings(true);load();}} aria-label="Sipariş hatırlatmaları">🔔 Siparişler</button>
 {error && !show && <small role="alert">Hatırlatma bağlantısı kurulamadı.</small>}
 {show && <div style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(0,0,0,.55)",display:"grid",placeItems:"center",padding:16}}>
 <section role="dialog" aria-modal="true" aria-labelledby="order-reminder-title" style={{background:"#fff",color:"#17212b",borderRadius:16,padding:24,width:"100%",maxWidth:520,maxHeight:"90vh",overflowY:"auto",boxShadow:"0 16px 60px #0003"}}>
 <h2 id="order-reminder-title">{due?"🔔 Sipariş Hatırlatması":"Sipariş Hatırlatmaları"}</h2>
 {due?<><h3>{due.name}</h3><p>Planlanan: {fmt(due.scheduled_at)}</p><p>Sipariş verildi mi? Red veya erteleme sonrası {due.repeat_minutes} dakika içinde tekrar hatırlatılacak.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:16}}>
 <button type="button" className="primary-button" disabled={busy} onClick={()=>act("approve")}>Onayla — Sipariş verildi</button>
 <button type="button" className="ghost-button" disabled={busy} onClick={()=>act("reject")}>Reddet</button>
 <button type="button" className="ghost-button" disabled={busy} onClick={()=>act("snooze")}>Ertele</button></div></>:<>
 <div style={{display:"flex",flexDirection:"column",gap:8}}>{rows.map(r=><div key={r.id}><strong>{r.name}</strong><p>{days[r.weekday]} {String(r.hour).padStart(2,"0")}:{String(r.minute).padStart(2,"0")} · {r.repeat_minutes} dk tekrar · Sonraki: {fmt(r.next_at)}</p></div>)}</div>
 <form onSubmit={create} className="form-grid">
 <label className="span-2">Tedarikçi<input required maxLength={200} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
 <label>Gün<select value={form.weekday} onChange={e=>setForm({...form,weekday:e.target.value})}>{days.map((d,i)=><option key={d} value={i}>{d}</option>)}</select></label>
 <label>Saat<input type="time" required value={form.time} onChange={e=>setForm({...form,time:e.target.value})}/></label>
 <label>Tekrar (dakika)<input type="number" min="1" max="1440" required value={form.repeat_minutes} onChange={e=>setForm({...form,repeat_minutes:e.target.value})}/></label>
 <button className="primary-button" disabled={busy}>Haftalık hatırlatma ekle</button>
 </form><button type="button" className="ghost-button" onClick={()=>setSettings(false)}>Kapat</button></>}
 {error&&<p role="alert" style={{color:"#b91c1c"}}>{error}</p>}
 </section></div>}
 </>;
}
