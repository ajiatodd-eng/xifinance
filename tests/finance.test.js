const assert=require('assert'),F=require('../js/finance.js'),P=[20,15,20,25,10,10];
for(const a of[1,7,999,1234567,900000000000])assert.strictEqual(F.allocate(a,P).reduce((x,y)=>x+y),a);
assert.throws(()=>F.allocate(100,[20,15,20,25,10,9]));assert.throws(()=>F.allocate(-1,P));
const a={sym:'X',kind:'Saham Global',cur:'USD',name:'X'};
const tx=[{type:'income',amt:100000000,parts:F.allocate(100000000,P)},{type:'expense',cat:3,amt:5000000},
 {...a,type:'buy',q:10,price:10,kurs:16000,fee:10000},{...a,type:'buy',q:10,price:20,kurs:16000,fee:10000},
 {...a,id:'s1',type:'sell',q:5,price:30,kurs:17000,fee:5000}];
let s=F.compute(tx);
assert.deepStrictEqual([s.cards.s1.cost,s.cards.s1.net,s.realized,s.hold.X.q,s.hold.X.cost],[1205000,2545000,1340000,15,3615000]);
assert.strictEqual(s.bal[1],15000000-4820000+2545000);assert.strictEqual(s.exp,5000000);
assert.strictEqual(F.compute([...tx,{...a,id:'s2',type:'sell',q:15,price:30,kurs:17000,fee:0}]).hold.X.cost,0);
assert.throws(()=>F.compute([...tx,{...a,type:'sell',q:16,price:1,kurs:16000,fee:0}]));
assert.throws(()=>F.compute([...tx,{type:'expense',cat:0,amt:99999999}]));
assert.deepStrictEqual(F.compute(JSON.parse(JSON.stringify(tx))),s);
const g=[{id:'g',cat:4}],base=[tx[0],{type:'goal',goal:'g',amt:10000000}];
assert.throws(()=>F.compute([...base,{type:'expense',cat:4,amt:1}],g));
console.log('LULUS: alokasi, saldo, WAC, jual sebagian/seluruh, penolakan, round-trip JSON, tujuan');