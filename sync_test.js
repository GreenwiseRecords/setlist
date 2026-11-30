// End-to-end check: real ntfy topic -> pullRemote() -> parsed state
const fs=require('fs'), vm=require('vm');
const elStub=()=>({innerHTML:'',textContent:'',value:'',disabled:false,dataset:{},classList:{add(){},remove(){},contains(){return false}},addEventListener(){},focus(){},select(){},remove(){},closest(){return null}});
const nodes={};
globalThis.document={body:{classList:{add(){},remove(){},contains(){return false}},appendChild(){}},addEventListener(){},querySelector:s=>(nodes[s]=nodes[s]||elStub()),querySelectorAll:()=>[],createElement:elStub};
globalThis.window=globalThis;
globalThis.location={search:'',origin:'https://x.test',pathname:'/',href:''};
globalThis.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
globalThis.navigator={};
globalThis.setInterval=()=>0;
const realFetch=globalThis.fetch;
globalThis.fetch=(...a)=>realFetch(...a);  // real network
vm.runInThisContext(fs.readFileSync('app.js','utf8'),{filename:'app.js'});
(async()=>{
  const r=await pullRemote();
  if(!r){console.log('FAIL: no remote state parsed');process.exit(1);}
  const songs=r.state.sets.reduce((n,s)=>n+s.songs.length,0);
  console.log('parsed remote: sets',r.state.sets.map(s=>s.name+':'+s.songs.length).join(' '),'| songs',songs,'| pool',r.state.library.length);
  const withLinks=r.state.library.slice(0,3).map(s=>s.title+' -> '+ugUrl(s).slice(0,60));
  console.log('link sample:',withLinks[0]);
  console.log(songs===55 && r.state.library.length===110 ? 'SYNC OK' : 'SYNC MISMATCH');
  process.exit(songs===55?0:1);
})();
