const Store={
 db(){return new Promise((ok,no)=>{const r=indexedDB.open('xifinance',1);r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})},
 async io(val){const d=await this.db();return new Promise((ok,no)=>{const x=d.transaction('s',val?'readwrite':'readonly'),o=x.objectStore('s'),r=val?o.put(val,'state'):o.get('state');x.oncomplete=()=>{d.close();ok(r.result)};x.onerror=x.onabort=()=>no(x.error)})},
 async load(){let a,b,bad=0;try{a=await this.io()}catch{bad++}try{b=JSON.parse(localStorage.getItem('xifinance'))}catch{bad++}if(!a&&!b&&bad)throw Error('Data tidak bisa dibaca');return [a,b].filter(Boolean).sort((x,y)=>y.rev-x.rev)[0]},
 async save(s){s.rev=Date.now();try{await this.io(s)}catch{localStorage.setItem('xifinance',JSON.stringify(s))}}
};