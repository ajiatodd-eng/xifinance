let S={v:1,pct:[20,15,20,25,10,10],tx:[],goals:[],prices:{}},tab='Ringkasan',card,busy=false;
const $=q=>document.querySelector(q),rp=n=>'Rp'+Math.round(n).toLocaleString('id-ID');
const esc=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const now=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const say=m=>$('#msg').textContent=m;
const KINDS=['Emas','Perak','Saham Indonesia','Saham Global','ETF Indonesia','ETF Global'];
const sec=(h,b,c='')=>`<section class="${c}"><h2>${h}</h2>${b}</section>`;
const table=(head,rows)=>rows.length?`<table><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</table>`:'<p>Belum ada data.</p>';
const inp=(n,l,t='number',v='')=>`<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" step="any" required></label>`;
const sel=(n,l,o)=>`<label>${l}<select name="${n}">${o.map(([v,x])=>`<option value="${esc(v)}">${esc(x)}</option>`).join('')}</select></label>`;
const form=(id,b,btn)=>`<form id="${id}">${b}<button>${btn}</button></form>`;
const catSel=()=>sel('cat','Kategori',F.CATS.map((c,i)=>[i,c]));
const label=t=>({income:'Pemasukan',expense:'Pengeluaran',buy:'Beli',sell:'Jual',goal:'Tujuan'})[t.type];
const detail=t=>t.type==='income'?t.parts.map((p,i)=>F.CATS[i]+' '+rp(p)).join('; '):t.type==='expense'?F.CATS[t.cat]:t.type==='goal'?S.goals.find(g=>g.id===t.goal).name:`${t.sym} ${t.q} @ ${t.price} ${t.cur}, kurs ${t.kurs}, biaya ${t.fee}`;
const value=(t,s)=>t.amt??(t.type==='buy'?Math.round(t.q*t.price*t.kurs)+t.fee:s.cards[t.id].net);
const history=(s,f)=>table(['Tanggal','Jenis','Nilai','Rincian',''],S.tx.filter(f).reverse().map(t=>[esc(t.date),label(t),rp(value(t,s)),esc(detail(t)),t.type==='sell'?`<button data-card="${esc(t.id)}">Kartu</button>`:'']));
const cardRows=(t,c)=>[['ID',t.id],['Tanggal',t.date],['Aset',t.name+' ('+t.sym+')'],['Unit dijual',t.q],['Rata-rata beli per unit',rp(c.avg)],['Harga jual aktual',t.price+' '+t.cur+' (kurs '+t.kurs+')'],['Modal dialokasikan',rp(c.cost)],['Penjualan kotor',rp(c.gross)],['Biaya',rp(t.fee)],['Hasil bersih',rp(c.net)],['Untung/rugi',rp(c.gain)+' ('+c.pct.toFixed(2)+'%)'],['Sisa kepemilikan',c.left]];
function render(){
 const s=F.compute(S.tx,S.goals);
 let cost=0,mkt=0,unreal=0,missing=0;
 const holds=Object.entries(s.hold).filter(([,h])=>h.q>0).map(([k,h])=>{const p=S.prices[k],v=p&&Math.round(h.q*p.p*p.kurs);cost+=h.cost;if(p){mkt+=v;unreal+=v-h.cost}else missing++;
  return[esc(k),esc(h.kind),h.q,rp(h.cost),rp(h.cost/h.q),p?rp(v):'Data belum tersedia',p?rp(v-h.cost):'-',p?'cached (manual) '+esc(p.at):'-']});
 const holdT=table(['Ticker','Jenis','Unit','Modal','Rata-rata','Nilai pasar','Belum terealisasi','Status harga'],holds);
 let h='';
 if(tab==='Ringkasan')h=sec('Total saldo kas',`<p class="big">${rp(s.bal.reduce((a,b)=>a+b))}</p>${table(['Kategori','Saldo','Disisihkan untuk tujuan'],F.CATS.map((c,i)=>[c,rp(s.bal[i]),rp(s.lock[i])]))}`)+sec('Arus dan investasi',table(['Ukuran','Nilai'],[['Total pemasukan',rp(s.inc)],['Total pengeluaran',rp(s.exp)],['Modal investasi aktif',rp(cost)],['Nilai pasar'+(missing?` (${missing} aset tanpa harga)`:''),rp(mkt)],['Belum terealisasi',rp(unreal)],['Terealisasi',rp(s.realized)]]))+sec('Tujuan keuangan',table(['Tujuan','Terkumpul','Target'],S.goals.map(g=>[esc(g.name),rp(s.saved[g.id]||0),rp(g.target)])))+sec('Aktivitas terbaru',history({...s},t=>S.tx.indexOf(t)>=S.tx.length-5));
 if(tab==='Transaksi')h=sec('Catat pemasukan',form('income',inp('amt','Jumlah (Rp)')+inp('date','Tanggal','date',now()),'Simpan pemasukan'))+sec('Catat pengeluaran',form('expense',inp('amt','Jumlah (Rp)')+catSel()+inp('date','Tanggal','date',now()),'Simpan pengeluaran'))+sec('Persentase alokasi (total 100)',form('pct',F.CATS.map((c,i)=>inp('p'+i,c,'number',S.pct[i])).join(''),'Simpan persentase'));
 if(tab==='Investasi'){const asset=inp('sym','Ticker','text')+inp('q','Unit / gram / lembar')+inp('price','Harga per unit')+inp('kurs','Kurs ke IDR (isi 1 jika IDR)','number',1)+inp('fee','Biaya (Rp)','number',0)+inp('date','Tanggal','date',now());
  h=sec('Portofolio',holdT)+sec('Beli aset',form('buy',inp('name','Nama aset','text')+sel('kind','Jenis',KINDS.map(k=>[k,k]))+sel('cur','Mata uang',[['IDR','IDR'],['USD','USD']])+asset,'Simpan pembelian'))+sec('Jual aset',form('sell',asset,'Simpan penjualan'))+sec('Harga referensi (input manual)','<p>Belum ada API harga otomatis.</p>'+form('mark',inp('sym','Ticker','text')+inp('p','Harga per unit (mata uang aset)')+inp('kurs','Kurs ke IDR','number',1),'Simpan harga'))}
 if(tab==='Tujuan')h=sec('Buat tujuan',form('goal',inp('name','Nama tujuan','text')+inp('target','Target (Rp)')+catSel(),'Buat tujuan'))+S.goals.map(g=>{const v=s.saved[g.id]||0;return sec(esc(g.name),`<p>${rp(v)} dari ${rp(g.target)} (${(v/g.target*100).toFixed(1)}%), sisa ${rp(Math.max(0,g.target-v))}. Sumber: ${F.CATS[g.cat]}</p><progress max="${+g.target}" value="${v}"></progress>`+form('fund',`<input type="hidden" name="goal" value="${esc(g.id)}">`+inp('amt','Tambah dana (minus untuk melepas)'),'Simpan dana')+history(s,t=>t.goal===g.id))}).join('');
 if(tab==='Laporan'){const c=card&&S.tx.find(t=>t.id===card);
  h=(c?sec('Kartu penjualan XIFINANCE',table(['Keterangan','Nilai'],cardRows(c,s.cards[c.id]).map(r=>r.map(esc)))+'<p>Catatan pribadi, bukan bukti resmi broker.</p><button id="png">Simpan PNG</button> <button id="pdf">Cetak / simpan PDF</button>','print'):'')+[['Riwayat pemasukan dan alokasi','income'],['Riwayat pengeluaran','expense'],['Riwayat pembelian','buy'],['Riwayat penjualan dan untung/rugi','sell']].map(([n,k])=>sec(n,history(s,t=>t.type===k),c?'':'print')).join('')+sec('Laporan untung/rugi terealisasi',table(['Tanggal','Aset','Untung/rugi','Persen'],S.tx.filter(t=>t.type==='sell').map(t=>[esc(t.date),esc(t.sym),rp(s.cards[t.id].gain),s.cards[t.id].pct.toFixed(2)+'%']))+'<p>Total: '+rp(s.realized)+'</p>',c?'':'print')+sec('Ekspor dan cadangan','<button id="csv">Ekspor CSV</button> <button id="pdf">Cetak / simpan PDF</button> <button id="backup">Backup JSON</button><p><label>Restore JSON<input type="file" id="restore" accept=".json"></label></p>')}
 $('nav').innerHTML=['Ringkasan','Transaksi','Investasi','Tujuan','Laporan'].map(t=>`<button data-tab="${t}" class="${t===tab?'on':''}">${t}</button>`).join('');
 $('main').innerHTML=h;
}
async function commit(change){const n=structuredClone(S);change(n);F.compute(n.tx,n.goals);await Store.save(n);S=n}
document.addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;busy=true;
 const id=e.target.id,d=Object.fromEntries(new FormData(e.target));
 for(const k in d)if(!['date','sym','name','kind','cur','goal'].includes(k))d[k]=Number(d[k]);
 if(d.sym)d.sym=d.sym.trim().toUpperCase();
 try{await commit(n=>{
  const t={...d,type:id,id:crypto.randomUUID(),date:d.date||now()};
  if(id==='income')n.tx.push({...t,parts:F.allocate(d.amt,n.pct)});
  else if(id==='expense')n.tx.push(t);
  else if(id==='pct'){const p=F.CATS.map((_,i)=>d['p'+i]);F.allocate(100,p);n.pct=p}
  else if(id==='buy'||id==='sell'){
   if(id==='sell'){const h=F.compute(n.tx,n.goals).hold[d.sym];if(!h||!h.q)throw Error('Aset tidak dimiliki');Object.assign(t,{cur:h.cur,kind:h.kind,name:h.name});if(!confirm('Simpan penjualan '+d.q+' '+d.sym+'?'))throw Error('Dibatalkan');card=t.id}
   if(t.kind.includes('Global')&&t.cur!=='USD')throw Error('Aset global memakai USD');
   if((t.cur==='IDR')!==(t.kurs===1))throw Error('Kurs: isi 1 untuk IDR, kurs USD/IDR untuk USD');
   n.tx.push(t)}
  else if(id==='goal'){if(!(Number.isSafeInteger(d.target)&&d.target>0))throw Error('Target tidak valid');n.goals.push({id:t.id,name:d.name,target:d.target,cat:d.cat})}
  else if(id==='fund')n.tx.push({...t,type:'goal'});
  else if(id==='mark'){if(!(d.p>0&&d.kurs>0))throw Error('Harga tidak valid');n.prices[d.sym]={p:d.p,kurs:d.kurs,at:new Date().toLocaleString('id-ID')}}
 });if(id==='sell')tab='Laporan';render();say('Tersimpan')}catch(x){say(x.message)}
 busy=false;
});
function download(name,href){const a=document.createElement('a');a.download=name;a.href=href;a.click()}
const file=(name,text,type)=>download(name,URL.createObjectURL(new Blob([text],{type})));
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.tab){tab=b.dataset.tab;card=null;render()}
 if(b.dataset.card){card=b.dataset.card;tab='Laporan';render();scrollTo(0,0)}
 if(b.id==='pdf')print();
 if(b.id==='backup')file('xifinance-'+now()+'.json',JSON.stringify(S),'application/json');
 if(b.id==='csv'){const s=F.compute(S.tx,S.goals),q=v=>'"'+String(v).replace(/^[=+@]|^-(?!\d)/,"'$&").replace(/"/g,'""')+'"';
  file('xifinance.csv','\ufeff'+[['tanggal','jenis','nilai_rp','untung_rugi_rp','rincian'],...S.tx.map(t=>[t.date,label(t),value(t,s),s.cards[t.id]?.gain??'',detail(t)])].map(r=>r.map(q).join(',')).join('\n'),'text/csv')}
 if(b.id==='png'){const t=S.tx.find(x=>x.id===card),rows=cardRows(t,F.compute(S.tx,S.goals).cards[card]),c=document.createElement('canvas');c.width=900;c.height=900;const x=c.getContext('2d');
  x.fillStyle='#173B32';x.fillRect(0,0,900,900);x.fillStyle='#D8C28A';x.font='36px Georgia';x.fillText('XIFINANCE, kartu penjualan',40,70);
  rows.forEach(([k,v],i)=>{x.font='20px sans-serif';x.fillStyle='#8FA39B';x.fillText(k,40,140+i*58);x.fillStyle='#F2EEE3';x.fillText(String(v),330,140+i*58,530)});
  x.fillText('Catatan pribadi, bukan bukti resmi broker.',40,860);download('kartu-'+card+'.png',c.toDataURL())}
});
document.addEventListener('change',async e=>{
 if(e.target.id!=='restore'||!e.target.files[0])return;
 try{const n=JSON.parse(await e.target.files[0].text());
  if(n.v!==1||!Array.isArray(n.tx)||!Array.isArray(n.goals)||!n.prices)throw Error('Bukan backup XIFINANCE');
  F.allocate(100,n.pct);F.compute(n.tx,n.goals);
  if(new Set(n.tx.map(t=>t.id)).size!==n.tx.length)throw Error('ID transaksi ganda');
  if(!confirm('Ganti SEMUA data dengan isi backup?'))return;
  await Store.save(n);S=n;card=null;render();say('Data dipulihkan')}catch(x){say('Restore gagal: '+x.message)}
});
Store.load().then(x=>{if(x)S=x;render()}).catch(x=>say(x.message+'. Jangan isi data; muat ulang halaman.'));
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>say('Mode offline tidak aktif'));