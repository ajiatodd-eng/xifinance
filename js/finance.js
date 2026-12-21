(function(g){
const CATS=['Dana Darurat','Investasi','Tabungan Pribadi','Kebutuhan Bulanan','Tabungan Tujuan','Sosial / Sedekah'];
const need=(c,m)=>{if(!c)throw Error(m)};
const money=(n,z)=>Number.isSafeInteger(n)&&n>=(z?0:1)&&n<=9e11;
const pos=n=>Number.isFinite(n)&&n>0;
function allocate(amt,pct){
 need(money(amt),'Nominal harus Rupiah bulat, 1 sampai 900 miliar');
 const bp=pct.map(p=>Math.round(p*100));
 need(bp.length===6&&bp.every(b=>b>=0)&&bp.reduce((a,b)=>a+b)===10000,'Total persentase harus tepat 100%');
 const out=bp.map(b=>Math.floor(amt*b/10000));
 const order=bp.map((b,i)=>[(amt*b)%10000,i]).sort((a,b)=>b[0]-a[0]||a[1]-b[1]);
 for(let r=amt-out.reduce((a,b)=>a+b),k=0;k<r;k++)out[order[k][1]]++;
 return out;
}
// Semua saldo diturunkan dari riwayat, sehingga tidak bisa tidak sinkron.
function compute(tx,goals=[]){
 const s={bal:[0,0,0,0,0,0],lock:[0,0,0,0,0,0],inc:0,exp:0,realized:0,hold:{},saved:{},cards:{}};
 const free=c=>s.bal[c]-s.lock[c];
 for(const t of tx){
  if(t.type==='income'){need(money(t.amt)&&t.parts.length===6&&t.parts.every(p=>money(p,1))&&t.parts.reduce((a,b)=>a+b)===t.amt,'Alokasi tidak cocok');t.parts.forEach((p,i)=>s.bal[i]+=p);s.inc+=t.amt}
  else if(t.type==='expense'){need(money(t.amt)&&CATS[t.cat],'Pengeluaran tidak valid');need(t.amt<=free(t.cat),'Saldo tersedia tidak cukup');s.bal[t.cat]-=t.amt;s.exp+=t.amt}
  else if(t.type==='goal'){const G=goals.find(x=>x.id===t.goal);need(G&&CATS[G.cat]&&Number.isSafeInteger(t.amt)&&t.amt,'Tujuan tidak valid');const v=(s.saved[G.id]||0)+t.amt;need(v>=0&&t.amt<=free(G.cat),'Saldo tersedia tidak cukup');s.saved[G.id]=v;s.lock[G.cat]+=t.amt}
  else if(t.type==='buy'||t.type==='sell'){
   need(t.sym&&pos(t.q)&&pos(t.price)&&pos(t.kurs)&&money(t.fee,1),'Data aset tidak valid');
   const h=s.hold[t.sym]||(s.hold[t.sym]={q:0,cost:0,cur:t.cur,kind:t.kind,name:t.name});
   need(h.cur===t.cur&&h.kind===t.kind,'Jenis/mata uang ticker ini berbeda dari sebelumnya');
   const gross=Math.round(t.q*t.price*t.kurs);need(money(gross),'Nilai transaksi di luar batas');
   if(t.type==='buy'){const total=gross+t.fee;need(total<=free(1),'Saldo Investasi tidak cukup');s.bal[1]-=total;h.q=+(h.q+t.q).toFixed(8);h.cost+=total}
   else{need(t.q<=h.q+1e-9,'Unit dijual melebihi kepemilikan');const all=Math.abs(h.q-t.q)<1e-8,cost=all?h.cost:Math.round(h.cost*t.q/h.q),net=gross-t.fee,gain=net-cost,avg=h.cost/h.q;
    need(s.bal[1]+net>=s.lock[1],'Biaya jual melebihi saldo');h.q=all?0:+(h.q-t.q).toFixed(8);h.cost-=cost;s.bal[1]+=net;s.realized+=gain;
    s.cards[t.id]={gross,net,cost,gain,avg,pct:cost?gain/cost*100:0,left:h.q}}
  } else need(false,'Jenis transaksi tidak dikenal');
 }
 return s;
}
const F={CATS,allocate,compute};g.F=F;if(typeof module!=='undefined')module.exports=F;
})(globalThis);