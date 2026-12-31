// 戦績まとめツールの自動テスト（追加のインストールは不要。Node.js だけで動きます）
// 使い方：リポジトリの一番上のフォルダで  node tests/run-tests.mjs
// 合格：最後に「失敗 0件」と出て、終了コードが 0。
// しくみ：index.html の中のプログラムを、画面の部品を「何もしない身代わり」に置き換えて動かし、
//         読み取り・保存データの整え方・出力の関数を直接呼んで確かめます。画面の見た目は確かめられません。
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import {fileURLToPath} from 'url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts[scripts.length-1];

// 画面の部品の身代わり（値は覚えるが、表示はしない）
function fakeElement(){
  return {value:'',checked:false,disabled:false,textContent:'',innerHTML:'',title:'',className:'',hidden:false,open:false,
    options:[],style:{},dataset:{},files:[],
    classList:{add(){},remove(){},toggle(){}},
    addEventListener(t,f){(this._on??={})[t]=f},removeEventListener(){},setAttribute(){},getAttribute(){return null},focus(){},select(){},click(){},remove(){},
    scrollIntoView(){},querySelectorAll(){return []},querySelector(){return null},appendChild(){}};
}
function loadApp(storage={}){
  const els=new Map();
  const store=new Map(Object.entries(storage));
  const errors=[];
  const document={
    getElementById(id){if(!els.has(id))els.set(id,fakeElement());return els.get(id)},
    querySelectorAll(){return []},querySelector(){return null},
    documentElement:fakeElement(),body:fakeElement(),createElement:()=>fakeElement(),execCommand(){}
  };
  // 「1行に並べる人数」の選択肢（起動時に読む）
  document.getElementById('outPerLine').options=['1','2','3','4','5'].map(value=>({value}));
  const ctx={
    document,console,
    localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
    crypto:{randomUUID:()=>Math.random().toString(16).slice(2)},
    navigator:{clipboard:{writeText:async()=>{}}},
    matchMedia:()=>({matches:false,addEventListener(){},addListener(){}}),
    alert:m=>errors.push('alert: '+m),confirm:()=>true,prompt:()=>null,
    scrollTo(){},setTimeout,TextEncoder,Blob,URL:{createObjectURL:()=>'blob:',revokeObjectURL(){}},
  };
  ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(main,ctx);
  return {ctx,els,store,errors,run:code=>vm.runInContext(code,ctx)};
}

let pass=0,fail=0;
function check(name,ok,detail){
  if(ok){pass++;return}
  fail++;console.log(`✗ ${name}`+(detail?`\n   ${detail}`:''));
}
const short=x=>JSON.stringify(x).slice(0,300);

// ---- 1. 起動 ----
{
  const app=loadApp();
  check('起動：空のデータで開ける',app.errors.length===0,short(app.errors));
}

// ---- 2. ダイスツールの結果テキストの取り込み（5つの形 × 位/着 × 累計あり/なし、レース名なし） ----
{
  const app=loadApp();
  const fx=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/dice-tool-results.json'),'utf8'));
  for(const c of fx.cases){
    const r=app.ctx.parseBulkResults(c.text,{period:'第1ターン',kind:'main',type:'対象レース',ptsNote:true});
    const got=r.recs.map(x=>({race:x.race,needsName:!!x.needsName,type:x.type,results:x.results.map(y=>[y.rank,y.name,y.note])}));
    const want=c.expect.map(x=>({race:x.race,needsName:!!x.needsName,type:x.type,results:x.results.map(([rank,name,pts])=>[rank,name,pts])}));
    let ok=r.errors.length===0&&got.length===want.length;
    if(ok)want.forEach((w,i)=>{const g=got[i];
      if(g.race!==w.race||g.needsName!==w.needsName||g.type!==w.type||g.results.length!==w.results.length)ok=false;
      else w.results.forEach(([rank,name,pts],j)=>{const [gr,gn,note]=g.results[j];if(gr!==rank||gn!==name||!note.startsWith(pts+'pt'))ok=false})});
    check(`ダイスツールの結果：${c.name}`,ok,`エラー ${short(r.errors)} / 読み取り ${short(got)}`);
  }
}

// ---- 3. スレの結果・戦績出力のテキストの取り込み ----
{
  const app=loadApp();
  const P=(text,def={})=>app.ctx.parseBulkResults(text,{period:'第1ターン',kind:'main',type:'対象レース',ptsNote:false,...def});
  const brief=r=>r.recs.map(x=>`${x.race||'(名前なし)'}[${x.type}]:`+x.results.map(y=>y.rank+y.name+(y.note?`(${y.note})`:'')).join(','));
  const cases=[
    ['見本（戦績出力の形）',app.run('BULK_SAMPLE'),['アルテミスS[対象レース]:1ウマ娘A(逃げ切り),2ウマ娘B,3ウマ娘C','皐月賞[対象レース]:1ウマ娘B,2ウマ娘A,競走中止ウマ娘C']],
    ['見本（スレの結果）',app.run('BULK_SAMPLE_THREAD'),['モーリス・ド・ゲスト賞[海外レース]:1海外ウマ娘A,2海外ウマ娘B,3ウマ娘A','関屋記念[対象レース]:1ウマ娘B,2ウマ娘C','(名前なし)[対象レース]:1ウマ娘A,2ウマ娘B,3ウマ娘C']],
    ['記号の無いレース名と「1. 名前 (86)」','・JBCスプリント\n1着:ウマ娘A\n2着:ウマ娘D\n\n1. ウマ娘B (86)\n2. ウマ娘C (67)',['JBCスプリント[対象レース]:1ウマ娘A,2ウマ娘D','(名前なし)[対象レース]:1ウマ娘B,2ウマ娘C']],
    ['「1着 名前 (69) 着差」が2レース続く','1着 ウマ娘A (69) ---\n2着 ウマ娘B (68) アタマ\n3着 ウマ娘C (66) 1/2\n3着 ウマ娘D (66) 同着\n1着 X (50) ---\n2着 Y (40) 1 1/4馬身',['(名前なし)[対象レース]:1ウマ娘A,2ウマ娘B,3ウマ娘C,3ウマ娘D','(名前なし)[対象レース]:1X,2Y']],
    ['■のレースの下に「1着 名前 (69) 着差」','■皐月賞\n1着 ウマ娘A (69) ---\n2着 ウマ娘B (68) アタマ',['皐月賞[対象レース]:1ウマ娘A,2ウマ娘B']],
    ['■のレースの下に「1着: 名前」（12/17 修正）','【第2ターン】\n■有馬記念\n1着: A\n2着: B',['有馬記念[対象レース]:1A,2B']],
    ['■のレースの下に「1. 名前」（12/17 修正）','【第2ターン】\n■有馬記念\n1. A\n2. B',['有馬記念[対象レース]:1A,2B']],
    ['1行に複数人（備考のカッコの中の／は区切らない）','【第2ターン】\n▼海外レース\n■凱旋門賞\n1着　A（快勝／大差）／2着　B\n競走中止　C',['凱旋門賞[海外レース]:1A(快勝／大差),2B,競走中止C']],
    ['■のレースの下に半角の「/」で並べた形・行末の全角スペース（12/20 修正）','【第1ターン】\n■関屋記念\n1着　ウマ娘B/2着　ウマ娘C\n\n■ダービー\n1着　ウマ娘A/2着　ウマ娘D/3着　ウマ娘E\n\n■モーリス・ド・ゲスト賞\n1着　海外ウマ娘A/2着　海外ウマ娘B/3着　ウマ娘A　',['関屋記念[対象レース]:1ウマ娘B,2ウマ娘C','ダービー[対象レース]:1ウマ娘A,2ウマ娘D,3ウマ娘E','モーリス・ド・ゲスト賞[対象レース]:1海外ウマ娘A,2海外ウマ娘B,3ウマ娘A']],
    ['名前の中の半角「/」は区切らない','■皐月賞\n1着　A/B\n2着　C',['皐月賞[対象レース]:1A/B,2C']],
    ['閉じかっこの欠けた見出し','🏆 【関屋記念（GⅢ 結果\n1位: A - 総合 3pt\n2位: B - 総合 2pt',['関屋記念[対象レース]:1A,2B']],
  ];
  for(const [name,text,want] of cases){const r=P(text);const got=brief(r);check(`取り込み：${name}`,r.errors.length===0&&JSON.stringify(got)===JSON.stringify(want),`エラー ${short(r.errors)} / 読み取り ${short(got)}`)}
  // 開催時期が無いときはエラーで止まる
  {const r=P('■皐月賞\n1着　A',{period:''});check('取り込み：開催時期が無いとエラーになる',r.errors.length>=1&&r.recs.length===0,short(r))}
}

// ---- 3b. 「内容を確認する」のあと「取り込みをやめる」を押すと、何も保存されない（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const text='【第1ターン】\n■関屋記念\n1着　ウマ娘B/2着　ウマ娘C';
  el('bulkText').value=text;el('bulkKind').value='main';el('bulkType').value='対象レース';el('bulkDup').value='skip';
  el('bulkPreview').onclick();
  check('取り込みをやめる：確認のあと、取り込むボタンとやめるボタンが押せる',el('bulkImport').disabled===false&&el('bulkCancel').hidden===false,short({imp:el('bulkImport').disabled,cancel:el('bulkCancel').hidden}));
  el('bulkCancel').onclick();
  check('取り込みをやめる：記録は増えず、保存もされない',app.run('db.records.length')===0&&!app.store.has('oriuma_results_v1'),short(app.run('db.records')));
  check('取り込みをやめる：確認の画面が閉じ、貼り付けたテキストは残る',el('bulkImport').disabled===true&&el('bulkCancel').hidden===true&&el('bulkResult').innerHTML===''&&el('bulkText').value===text,short({imp:el('bulkImport').disabled,res:el('bulkResult').innerHTML}));
  // やめたあと、取り込むボタンを押しても何も起きない
  el('bulkImport').onclick();
  check('取り込みをやめる：そのあと取り込むボタンを押しても取り込まれない',app.run('db.records.length')===0,short(app.run('db.records')));
  // もう一度確認すれば、ふつうに取り込める
  el('bulkPreview').onclick();el('bulkImport').onclick();
  check('取り込みをやめる：もう一度確認すれば取り込める',app.run('db.records.length')===1&&app.store.has('oriuma_results_v1')&&el('bulkCancel').hidden===true,short(app.run('db.records')));
}

// ---- 3c. レース名の無い結果：確認の画面で入れた名前で記録され、取り込んだあとは記録した内容が出る（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  // 確認の画面の入力欄（data-bulkname）と一覧の行（data-bulkrow）の身代わり
  const parts=new Map();const part=sel=>{if(!parts.has(sel))parts.set(sel,{...app.ctx.document.createElement('x'),dataset:{}});return parts.get(sel)};
  app.ctx.document.querySelector=sel=>part(sel);
  const text='1着 ウマ娘A (69) ---\n2着 ウマ娘B (68) アタマ\n3着 ウマ娘C (66) 1/2';
  el('bulkText').value=text;el('bulkPeriod').value='11月後半';el('bulkKind').value='main';el('bulkType').value='対象レース';el('bulkDup').value='skip';
  el('bulkPreview').onclick();
  check('レース名なし：確認の画面にレース名の入力欄が出る',el('bulkImport').disabled===false&&el('bulkResult').innerHTML.includes('data-bulkname="0"')&&el('bulkResult').innerHTML.includes('data-bulkrow="0"'),short(el('bulkResult').innerHTML));
  // 名前が空のままだと取り込まない
  el('bulkImport').onclick();
  check('レース名なし：名前が空のままだと取り込まない',app.run('db.records.length')===0,short(app.run('db.records')));
  // 入れた名前が一覧の行にすぐ出る
  const input=part('[data-bulkname="0"]');input.value='マイルチャンピオンシップ';input.dataset={bulkname:'0'};
  el('bulkResult')._on.input({target:input});
  check('レース名なし：入れた名前が一覧の行にすぐ出る',part('[data-bulkrow="0"]').innerHTML==='マイルチャンピオンシップ',short(part('[data-bulkrow="0"]').innerHTML));
  el('bulkImport').onclick();
  const rec=app.run('db.records[0]');
  check('レース名なし：入れた名前で記録される',app.run('db.records.length')===1&&rec.race==='マイルチャンピオンシップ'&&rec.results.length===3,short(rec));
  check('レース名なし：取り込んだあとは、古い確認の画面ではなく記録した内容が出る',el('bulkResult').innerHTML.includes('マイルチャンピオンシップ')&&!el('bulkResult').innerHTML.includes('レース名を入れてください')&&!el('bulkResult').innerHTML.includes('data-bulkname'),short(el('bulkResult').innerHTML));
  check('取り込んだあと：入力欄が空になる',el('bulkText').value==='',short(el('bulkText').value));
  // 「直前の取り込みを取り消す」：記録が戻り、表示が消え、取り込んだテキストが入力欄に戻る
  el('bulkUndo').onclick();
  check('取り消し：記録が取り込む前に戻る',app.run('db.records.length')===0,short(app.run('db.records')));
  check('取り消し：記録した内容の表示が消え、取り込むボタンは押せない',el('bulkResult').innerHTML===''&&el('bulkImport').disabled===true,short(el('bulkResult').innerHTML));
  check('取り消し：取り込んだテキストが入力欄に戻る',el('bulkText').value===text,short(el('bulkText').value));
  // 取り込んだあとに別のテキストを貼っていたら、取り消してもそちらを残す
  el('bulkPreview').onclick();el('bulkImport').onclick();
  el('bulkText').value='■次のレース';
  el('bulkUndo').onclick();
  check('取り消し：あとから貼ったテキストは上書きしない',el('bulkText').value==='■次のレース'&&app.run('db.records.length')===0,short(el('bulkText').value));
}

// ---- 3d. 開催時期の行（「12月後半」）とレース名（記号なし・「・」・「■」）と「名前　1着」の形（12/20 追加） ----
{
  const app=loadApp();
  const P=(text,def={})=>app.ctx.parseBulkResults(text,{period:'',kind:'main',type:'対象レース',ptsNote:false,...def});
  const brief=r=>r.recs.map(x=>`${x.period}/${x.race||'(名前なし)'}:`+x.results.map(y=>y.rank+y.name+(y.note?`(${y.note})`:'')).join(','));
  const base='6月後半\n{M}メイクデビュー\nウマ娘A　1着\n\n12月後半\n{M}ホープフルステークス（GⅠ）\nウマ娘B\n\n1月前半\n{M}シンザン記念\nウマ娘A　1着';
  const want=['6月後半/メイクデビュー:1ウマ娘A','12月後半/ホープフルステークス（GⅠ）:着順なしウマ娘B','1月前半/シンザン記念:1ウマ娘A'];
  for(const [label,mark] of [['記号なし',''],['行頭に「・」','・'],['行頭に「■」','■']]){
    const r=P(base.replaceAll('{M}',mark));
    check(`取り込み：開催時期の行＋レース名（${label}）＋「名前　1着」`,r.errors.length===0&&JSON.stringify(brief(r))===JSON.stringify(want),`エラー ${short(r.errors)} / 読み取り ${short(brief(r))}`);
    check(`取り込み：着順の無い名前は「着順なし」で記録し、確認の画面で知らせる（${label}）`,r.warns.length===1&&r.warns[0].includes('ウマ娘B')&&r.warns[0].includes('着順なし'),short(r.warns));
  }
  const cases=[
    ['【開催時期】の下の記号の無いレース名','【第2ターン】\n有馬記念\nA　1着\nB　2着\nC',{},['第2ターン/有馬記念:1A,2B,着順なしC']],
    ['いろいろな着順の書き方','12月後半\n・有馬記念\n1着　A\nB　2着（差し切り）\nC　競走中止\n4着D\nFallen Star　5位',{},['12月後半/有馬記念:1A,2B(差し切り),競走中止C,4D,5Fallen Star']],
    ['「開催時期の指定がないとき」を使う（開催時期の行なし）','メイクデビュー\nA　1着\n\n未勝利戦\nB　2着',{period:'第1ターン'},['第1ターン/メイクデビュー:1A','第1ターン/未勝利戦:2B']],
    ['すでにある開催時期の名前の行','夏合宿\nメイクデビュー\nA　1着',{periods:['夏合宿']},['夏合宿/メイクデビュー:1A']],
    ['開催時期の行のすぐ下が「1着:」の結果','12月後半\n1着: A\n2着: B',{},['12月後半/(名前なし):1A,2B']],
    ['「ジュニア級6月後半」「第3ターン」の行','ジュニア級6月後半\nメイクデビュー\nA　1着\n\n第3ターン\n皐月賞\nB　1着',{},['ジュニア級6月後半/メイクデビュー:1A','第3ターン/皐月賞:1B']],
    ['■のレースで「名前　1着」と名前だけの行','【第1ターン】\n■皐月賞\nA　1着\nB',{},['第1ターン/皐月賞:1A,着順なしB']],
  ];
  for(const [name,text,def,w] of cases){const r=P(text,def);const got=brief(r);check(`取り込み：${name}`,r.errors.length===0&&JSON.stringify(got)===JSON.stringify(w),`エラー ${short(r.errors)} / 読み取り ${short(got)}`)}
  // どのレースの結果か分からない行は、■の付け方を知らせる
  {const r=P('A　1着',{period:'第1ターン'});check('取り込み：レース名の無い「名前　1着」はエラーで、■の付け方を知らせる',r.errors.length===1&&r.errors[0].includes('■')&&!r.recs.length,short(r))}
  // レース名と参加者名が1行にあるときは、別の行に分けるよう知らせる（12/20 追加）
  {const r=P('12月後半\nホープフルステークス　ウマ娘A　1着\nウマ娘B　2着');check('取り込み：レース名と参加者名が1行にあるとエラーで「別の行に分けて」と知らせる',r.errors.length===1&&r.errors[0].includes('別の行に分けて')&&!r.recs.length,short(r))}
  {const r=P('A　1着',{period:'第1ターン'});check('取り込み：どのレースか分からない行のエラーにも「別の行に分けて」',r.errors[0]?.includes('別の行に分けて'),short(r.errors))}
  // 開催時期が分からないレースは、エラー1件だけ（下の行まで重ねてエラーにしない）
  {const r=P('メイクデビュー\nA　1着\nB　2着');check('取り込み：開催時期の分からないレースはエラー1件',r.errors.length===1&&r.errors[0].includes('12月後半'),short(r.errors))}
  // 「着順なし」の記録も、戦績出力から貼り戻すと同じに戻る
  {
    app.run(`db.records=[{id:'a',period:'12月後半',race:'ホープフルステークス（GⅠ）',type:'対象レース',kind:'main',results:[{rank:'1',name:'A',note:''},{rank:'着順なし',name:'ウマ娘B',note:''}]}];db.periods=['12月後半'];`);
    const el=id=>app.ctx.document.getElementById(id);
    el('outPeriod').value='__all';el('outKind').value='__all';
    for(const per of ['1','3']){
      el('outPerLine').value=per;el('outNote').checked=true;el('outTypeHead').checked=true;el('outKindHead').checked=true;el('outSortPeriod').checked=true;
      const r=P(app.run('buildText()'));
      check(`戦績出力→貼り戻し：着順なし（1行に${per}人）`,r.errors.length===0&&JSON.stringify(brief(r))===JSON.stringify(['12月後半/ホープフルステークス（GⅠ）:1A,着順なしウマ娘B']),`${short(r.errors)} ${short(brief(r))}`);
    }
  }
}

// ---- 3e. 空行を入れずに続けたレース名・すでにある記録に着順を足す（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const P=(text,def={})=>app.ctx.parseBulkResults(text,{period:'',kind:'pre',type:'対象レース',ptsNote:false,records:app.run('db.records'),...def});
  const brief=r=>r.recs.map(x=>`${x.period}/${x.race}:`+x.results.map(y=>y.rank+y.name).join(','));
  const first='◆プレ・オープニング\n6月後半\n・メイクデビュー\nウマ娘A　1着\n\n12月後半\n・ホープフルステークス（GⅠ）\nウマ娘B\n\n1月前半\n・シンザン記念\nウマ娘A　1着';
  const later=first+'\nホープフルステークス\n1着　ライバルウマ娘B\n2着　ライバルウマ娘A\n3着　ウマ娘B';
  // まだ記録が無いとき：同じテキストの中のホープフルステークス（GⅠ）（12月後半）としてまとめて読む
  {const r=P(later);const got=brief(r);
   check('取り込み：空行なしで続けたレース名を、新しいレースとして読む（名前にしない）',r.errors.length===0&&JSON.stringify(got)===JSON.stringify(['6月後半/メイクデビュー:1ウマ娘A','12月後半/ホープフルステークス（GⅠ）:着順なしウマ娘B','1月前半/シンザン記念:1ウマ娘A','12月後半/ホープフルステークス（GⅠ）:1ライバルウマ娘B,2ライバルウマ娘A,3ウマ娘B']),`${short(r.errors)} ${short(got)}`);
   check('取り込み：続けたレース名と開催時期の読み替えを、確認の画面で知らせる',r.warns.some(w=>w.includes('新しいレース名として読みます'))&&r.warns.some(w=>w.includes('12月後半／ホープフルステークス（GⅠ）')),short(r.warns))}
  // 1回目を取り込み、2回目を「着順を足す・直す」で取り込むと、ホープフルステークスに着順が入り、シンザン記念は1人のまま
  el('bulkText').value=first;el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='skip';
  el('bulkPreview').onclick();el('bulkImport').onclick();
  check('足す：1回目の取り込みで3レース',app.run('db.records.length')===3,short(app.run('db.records')));
  // 開催時期を書かずにレース名だけ貼っても、すでにある記録から開催時期を探す
  {const r=P('ホープフルステークス\n1着　ライバルウマ娘B\n2着　ライバルウマ娘A\n3着　ウマ娘B');
   check('取り込み：開催時期の無いレースは、すでにある同じレース名の記録の開催時期とレース名にそろえる',r.errors.length===0&&JSON.stringify(brief(r))===JSON.stringify(['12月後半/ホープフルステークス（GⅠ）:1ライバルウマ娘B,2ライバルウマ娘A,3ウマ娘B']),`${short(r.errors)} ${short(brief(r))}`)}
  el('bulkText').value=later;el('bulkDup').value='skip';el('bulkPreview').onclick();
  check('足す：「取り込まない」のままだと、「着順を足す・直す」にするよう知らせる',el('bulkResult').innerHTML.includes('「着順を足す・直す」にして'),short(el('bulkResult').innerHTML));
  el('bulkDup').value='merge';el('bulkPreview').onclick();
  check('足す：確認の画面に、直す人・足す人が出る',el('bulkResult').innerHTML.includes('着順を直す：ウマ娘B')&&el('bulkResult').innerHTML.includes('足す：ライバルウマ娘B、ライバルウマ娘A'),short(el('bulkResult').innerHTML));
  el('bulkImport').onclick();
  const recs=app.run('db.records');
  const hope=recs.find(x=>x.race==='ホープフルステークス（GⅠ）'),shin=recs.find(x=>x.race==='シンザン記念');
  check('足す：ホープフルステークスの着順が入り、ライバルウマ娘が足される',recs.length===3&&JSON.stringify(app.ctx.sortedResults(hope.results).map(y=>y.rank+y.name))===JSON.stringify(['1ライバルウマ娘B','2ライバルウマ娘A','3ウマ娘B']),short(hope));
  check('足す：シンザン記念は1人のまま',shin.results.length===1&&shin.results[0].name==='ウマ娘A',short(shin));
  // もう一度同じものを取り込んでも変わらない。「着順なし」で、入っている着順を消さない
  el('bulkText').value=later;el('bulkPreview').onclick();el('bulkImport').onclick();
  const hope2=app.run('db.records').find(x=>x.race==='ホープフルステークス（GⅠ）');
  check('足す：同じものをもう一度取り込んでも変わらない（「着順なし」で着順を消さない）',hope2.results.length===3&&hope2.results.find(y=>y.name==='ウマ娘B').rank==='3',short(hope2));
  // 取り消すと、足す前に戻る
  el('bulkUndo').onclick();
  check('足す：取り消すと、ひとつ前の取り込みのあとに戻る',app.run('db.records').find(x=>x.race==='ホープフルステークス（GⅠ）').results.length===3,short(app.run('db.records')));
}
{
  const app=loadApp();
  const P=(text,def={})=>app.ctx.parseBulkResults(text,{period:'第1ターン',kind:'main',type:'対象レース',ptsNote:false,...def});
  const brief=r=>r.recs.map(x=>`${x.race}:`+x.results.map(y=>y.rank+y.name).join(','));
  // レース名らしい言葉が無くても、すぐ下で1着に戻るなら新しいレース
  {const r=P('有馬記念\nA　1着\nB　2着\nサクラ\n1着　C');check('取り込み：着順が1着に戻るところで、新しいレースに分ける',JSON.stringify(brief(r))===JSON.stringify(['有馬記念:1A,2B','サクラ:1C']),short(brief(r)))}
  // 名前だけの行が続く形は、今までどおり名前として読む
  {const r=P('有馬記念\nA　1着\nサクラ\nB　3着');check('取り込み：途中の着順の無い名前は、今までどおり名前として読む',JSON.stringify(brief(r))===JSON.stringify(['有馬記念:1A,着順なしサクラ,3B']),short(brief(r)))}
  // レース名らしい名前だけの行は、確認の画面で「レース名では？」と知らせる
  {const r=P('有馬記念\nA　1着\nホープフルステークス');check('取り込み：レース名らしい名前だけの行は「レース名ではありませんか」と知らせる',r.warns.some(w=>w.includes('レース名ではありませんか')),short(r.warns))}
}

// ---- 3f. 同じ開催時期・レース名が別の種類にすでにあるときは、確認の画面で知らせる（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  app.run(`db.records=[{id:'a',period:'12月後半',race:'ホープフルステークス（GⅠ）',type:'対象レース',kind:'pre',results:[{rank:'1',name:'A',note:''}]}];db.periods=['12月後半'];`);
  const text='12月後半\nホープフルステークス（GⅠ）\nA　1着\n\n1月前半\nシンザン記念\nB　1着';
  el('bulkText').value=text;el('bulkPeriod').value='';el('bulkType').value='対象レース';el('bulkDup').value='skip';
  el('bulkKind').value='main';el('bulkPreview').onclick();
  const h=el('bulkResult').innerHTML;
  check('別の種類：本編で取り込もうとすると、プレ・オープニングにすでにあると知らせる',h.includes('別の種類ですでにあります（1件）')&&h.includes('（プレ・オープニングにすでにあります）')&&h.includes('「種類の指定がないとき」を「プレ・オープニング」にして'),short(h));
  check('別の種類：知らせても取り込みは止めない',el('bulkImport').disabled===false);
  el('bulkKind').value='pre';el('bulkPreview').onclick();
  check('別の種類：同じ種類なら知らせない',!el('bulkResult').innerHTML.includes('別の種類ですでにあります'),short(el('bulkResult').innerHTML));
}

// ---- 3g. 編集して保存したら、何を保存したか（人数）を知らせ、記録一覧に戻る（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  let tab='';app.ctx.showTab=n=>{tab=n};
  app.run(`db.records=[{id:'s',period:'1月前半',race:'シンザン記念',type:'対象レース',kind:'pre',results:[{rank:'1',name:'ウマ娘A',note:''},{rank:'1',name:'ライバルウマ娘B',note:''},{rank:'2',name:'ライバルウマ娘A',note:''}]}];db.periods=['1月前半'];`);
  el('recList')._on.click({target:{dataset:{edit:'s'}}});
  // ウマ娘A以外の行を消して保存
  app.run(`rowsData=rowsData.filter(r=>r.name==='ウマ娘A')`);
  el('saveRec').onclick();
  const rec=app.run('db.records[0]');
  check('編集の保存：記録が1人になる',rec.results.length===1&&rec.results[0].name==='ウマ娘A',short(rec));
  check('編集の保存：何を保存したかと「1人です」を知らせる',el('listStatus').textContent.includes('「1月前半／シンザン記念」を保存しました')&&el('listStatus').textContent.includes('着順に入っているのは1人です（1着　ウマ娘A）')&&el('listStatus').textContent.includes('編集前は3人'),el('listStatus').textContent);
  check('編集の保存：記録一覧に戻る',tab==='list',tab);
  // 保存したあとの空の入力欄で「保存」を押しても、赤いエラーにしない
  el('saveRec').onclick();
  check('編集の保存：空になった入力欄で保存を押しても、エラーではなく保存済みと知らせる',!el('recStatus').className.includes('err')&&el('recStatus').textContent.includes('保存しました')&&app.run('db.records.length')===1,el('recStatus').className+' '+el('recStatus').textContent);
  // 新しい記録の保存は、記録入力のまま人数を知らせる
  tab='';
  el('period').value='2月前半';el('race').value='きさらぎ賞';app.run(`rowsData=[{rank:'1',name:'A',note:''},{rank:'2',name:'B',note:''}]`);
  el('saveRec').onclick();
  check('新しい記録の保存：人数を知らせ、記録入力のまま',el('recStatus').textContent.includes('「2月前半／きさらぎ賞」を保存しました。着順に入っているのは2人です')&&tab==='',el('recStatus').textContent+' '+tab);
}

// ---- 3h. プレ・オープニングの戦績テンプレート（「時期　レース名　着順」の1行、●クラシック期の見出し、お休みの行、【出走者】）（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const P=(text,def={})=>app.ctx.parseBulkResults(text,{period:'',kind:'pre',type:'対象レース',ptsNote:false,records:app.run('db.records'),...def});
  const brief=r=>r.recs.map(x=>`${x.kind}:${x.period}/${x.race}:${x.results.map(y=>y.rank+y.name).join(',')}`);
  const tpl='●クラシック期\n11月後半　ジャパンカップ　1着\n12月前半　\n12月後半　有マ記念　4着\n●シニア期\n１月前半　\n１月後半　ペガサスワールドカップターフ　1着';
  {const r=P('【出走者】ウマ娘A\n'+tpl);
   check('テンプレート：エラーなしで読める',r.errors.length===0,short(r.errors));
   check('テンプレート：期の名前を付けた開催時期・レース名・着順・名前で3レース（お休みの行は記録しない）',JSON.stringify(brief(r))===JSON.stringify(['pre:クラシック11月後半/ジャパンカップ:1ウマ娘A','pre:クラシック12月後半/有マ記念:4ウマ娘A','pre:シニア1月後半/ペガサスワールドカップターフ:1ウマ娘A']),short(brief(r)));
   check('テンプレート：種類でプレ・オープニングを選ぶと、プレ・オープニングとして記録する',r.recs.every(x=>x.kind==='pre'),short(r.recs.map(x=>x.kind)));}
  {const r=P(tpl);
   check('テンプレート：【出走者】が無いときは、名前を確認の画面で入れる印が付く',r.errors.length===0&&r.recs.length===3&&r.recs.every(x=>x.needsRunner&&x.results[0].name===''),short(r.recs));}
  {const r=P('11月後半　ジャパンカップ　1着');
   check('テンプレート：期の見出しが無いときは、時期をそのまま開催時期にする',JSON.stringify(brief(r))===JSON.stringify(['pre:11月後半/ジャパンカップ:1']),short(brief(r)));}
  {const r=P('【出走者】サンプルA\n●クラシック期\n11月後半　ジャパンカップ　1着\n\n【出走者】サンプルB\n●クラシック期\n11月後半　ジャパンカップ　3着\n3月後半　大阪杯　競走中止');
   check('テンプレート：別の人の同じレースは、1つの記録にまとめる',JSON.stringify(brief(r))===JSON.stringify(['pre:クラシック11月後半/ジャパンカップ:1サンプルA,3サンプルB','pre:クラシック3月後半/大阪杯:競走中止サンプルB']),short(brief(r)));}
  {const r=P('【出走者】サンプルA\n●ジュニア級\n6月後半　メイクデビュー　1着');
   check('テンプレート：「ジュニア級」の見出しも読む',JSON.stringify(brief(r))===JSON.stringify(['pre:ジュニア6月後半/メイクデビュー:1サンプルA']),short(brief(r)));}
  // 予定の段階（着順がまだ無い）：「着順なし」で記録し、着順が決まったら「着順を足す・直す」で更新する
  {const r=P('【出走者】サンプルA\n●クラシック期\n11月後半　ジャパンカップ出走\n12月前半\n12月後半　有マ記念出走予定');
   check('テンプレート：着順の無い予定の行は「着順なし」で記録する',r.errors.length===0&&JSON.stringify(brief(r))===JSON.stringify(['pre:クラシック11月後半/ジャパンカップ:着順なしサンプルA','pre:クラシック12月後半/有マ記念:着順なしサンプルA']),short([r.errors,brief(r)]));
   check('テンプレート：着順が決まったら更新できることを、確認の画面で知らせる',r.warns.some(w=>w.includes('着順を足す・直す')),short(r.warns));}
  // 「時期　レース名」のすぐ下に「名前　1着」が続くときは、今までのメモと同じく、レースの見出しとして読む
  {const r=P('12月後半　有マ記念\nウマ娘A　1着\nウマ娘B　2着',{kind:'main'});
   check('テンプレート：「時期　レース名」の下に着順の行が続くときは、レースの見出しとして読む',r.errors.length===0&&JSON.stringify(brief(r))===JSON.stringify(['main:12月後半/有マ記念:1ウマ娘A,2ウマ娘B']),short([r.errors,brief(r)]));}
  {const r=P('【出走者】サンプルA\n11月後半　ジャパンカップ（GⅠ）出走\n12月後半　有マ記念（GⅠ）　2着（ハナ差）');
   check('テンプレート：レース名の（GⅠ）はレース名のまま、着順のあとのカッコは備考',JSON.stringify(r.recs.map(x=>[x.race,x.results[0].rank,x.results[0].note]))===JSON.stringify([['ジャパンカップ（GⅠ）','着順なし',''],['有マ記念（GⅠ）','2','ハナ差']]),short(r.recs));}
  // 今までの形はそのまま（開催時期の行の下にレース名と「名前　1着」）
  {const r=P('12月後半\nホープフルステークス\nウマ娘A　1着',{kind:'main'});
   check('テンプレート：今までの「開催時期／レース名／名前　着順」の形は変わらない',JSON.stringify(brief(r))===JSON.stringify(['main:12月後半/ホープフルステークス:1ウマ娘A']),short(brief(r)));}
  // 確認の画面で名前を入れて取り込む
  const parts=new Map();const part=sel=>{if(!parts.has(sel))parts.set(sel,{...app.ctx.document.createElement('x'),dataset:{}});return parts.get(sel)};
  app.ctx.document.querySelector=sel=>part(sel);
  el('bulkText').value=tpl;el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='merge';
  el('bulkPreview').onclick();
  check('テンプレート：確認の画面に出走者の名前の入力欄が1つ出る',el('bulkImport').disabled===false&&el('bulkResult').innerHTML.includes('data-bulkrunner="0"')&&!el('bulkResult').innerHTML.includes('data-bulkrunner="1"'),short(el('bulkResult').innerHTML));
  el('bulkImport').onclick();
  check('テンプレート：名前が空のままだと取り込まない',app.run('db.records.length')===0,short(app.run('db.records')));
  part('[data-bulkrunner="0"]').value='ウマ娘A';
  el('bulkImport').onclick();
  const recs=app.run('db.records');
  check('テンプレート：入れた名前で、プレ・オープニングの記録として取り込む',recs.length===3&&recs.every(x=>x.kind==='pre'&&x.results.length===1&&x.results[0].name==='ウマ娘A')&&recs[0].period==='クラシック11月後半',short(recs));
  check('テンプレート：保存データの区分は対象レースなどのまま（「プレ・オープニング」を保存しない）',recs.every(x=>x.type==='対象レース'),short(recs.map(x=>x.type)));
  // 2人目を「着順を足す・直す」で取り込むと、同じレースに着順が足される
  el('bulkText').value='【出走者】サンプルB\n●クラシック期\n11月後半　ジャパンカップ　2着';el('bulkPreview').onclick();el('bulkImport').onclick();
  const jc=app.run('db.records').find(x=>x.race==='ジャパンカップ');
  check('テンプレート：2人目は同じレースの記録に足される',app.run('db.records.length')===3&&jc.results.map(x=>x.rank+x.name).join(',')==='1ウマ娘A,2サンプルB',short(jc));
  el('bulkText').value='【出走者】サンプルC\n●シニア期\n1月後半　ペガサスワールドカップターフ出走';el('bulkPreview').onclick();el('bulkImport').onclick();
  el('bulkText').value='【出走者】サンプルC\n●シニア期\n1月後半　ペガサスワールドカップターフ　3着';el('bulkPreview').onclick();el('bulkImport').onclick();
  const pw=app.run('db.records').find(x=>x.race==='ペガサスワールドカップターフ');
  check('テンプレート：予定（着順なし）を取り込んだあと、着順を書いて取り込むと着順が入る',pw.results.map(x=>x.rank+x.name).join(',')==='1ウマ娘A,3サンプルC',short(pw));
}

// ---- 3i. プレ・オープニングのテンプレート：レースではない予定の行・漢数字の着順・「出走」・「〜の足取り」（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const P=(text,def={})=>app.ctx.parseBulkResults(text,{period:'',kind:'pre',type:'対象レース',ptsNote:false,records:app.run('db.records'),...def});
  const brief=r=>r.recs.map(x=>`${x.period}/${x.race}:${x.results.map(y=>y.rank+y.name).join(',')}`);
  const a='ウマ娘Aちゃんの足取り\n7月後半　　ねんね\n11月前半　アルテミスＳ　八着\n11月後半　休暇中に暴食。激太り\n12月前半　必死でトレーニング\n12月後半　ホープフルＳ　\n１月後半　休養を経て絶好調！';
  const b='ウマ娘Bの足取り\nジュニア期\n6月後半　メイクデビューを勝ち上がれて何よりじゃ\n7月前半　夏は暑いから無理はしたくないのう\n8月前半　フクロウカフェに行きたいのう\n9月後半　芙蓉ステークス出走　1着\n10月前半　走ったからお休みじゃ\n10月後半　重賞に出ようかの\n11月後半　京都ジュニアステークス出走　1着\n12月前半　じいわんに向け特訓じゃ\n12月後半　ホープフルS出走　2着\nクラシック期\n1月前半　冬休みじゃが誰か一緒に過ごす相手がいればいいのう\n1月後半　若駒ステークス出走　1着\n2月前半　皐月賞は中山開催ではないのかの？';
  {const r=P(a);
   check('足取り：エラーなしで読める',r.errors.length===0,short(r.errors));
   check('足取り：着順か「出走」のある行だけをレースにする（漢数字の着順も読む）',JSON.stringify(brief(r))===JSON.stringify(['11月前半/アルテミスＳ:8']),short(brief(r)));
   check('足取り：読み飛ばした行は一覧で返す（「ホープフルＳ」のような着順も「出走」も無い行も）',JSON.stringify(r.skipped.map(x=>x.period+'/'+x.race))===JSON.stringify(['7月後半/ねんね','11月後半/休暇中に暴食。激太り','12月前半/必死でトレーニング','12月後半/ホープフルＳ','1月後半/休養を経て絶好調！']),short(r.skipped));
   check('足取り：読み飛ばしたことを確認の画面で知らせる',r.warns.some(w=>w.includes('読み飛ばしました')&&w.includes('5行')),short(r.warns));
   check('足取り：「〜ちゃんの足取り」から出走者の名前の候補を読む',JSON.stringify(r.runnerGroups)===JSON.stringify([{line:1,hint:'ウマ娘A'}]),short(r.runnerGroups));}
  {const r=P(b);
   check('足取り：「出走」を外したレース名・期の見出し（「ジュニア期」）で4レース',r.errors.length===0&&JSON.stringify(brief(r))===JSON.stringify(['ジュニア9月後半/芙蓉ステークス:1','ジュニア11月後半/京都ジュニアステークス:1','ジュニア12月後半/ホープフルS:2','クラシック1月後半/若駒ステークス:1']),short([r.errors,brief(r)]));
   check('足取り：レースの言葉を含む文（「メイクデビューを〜」「皐月賞は〜」）はレースにしない',r.skipped.some(x=>x.race==='メイクデビューを勝ち上がれて何よりじゃ')&&r.skipped.some(x=>x.race==='皐月賞は中山開催ではないのかの？'),short(r.skipped));}
  {const r=P('【出走者】サンプルA\n12月前半　ひいらぎ賞出走予定\n12月後半　有マ記念（GⅠ）に出走\n1月前半　ペガサスワールドカップターフ');
   check('足取り：「出走」「出走予定」「に出走」はレース名から外し、着順なしで記録する。無い行は読み飛ばす',JSON.stringify(brief(r))===JSON.stringify(['12月前半/ひいらぎ賞:着順なしサンプルA','12月後半/有マ記念（GⅠ）:着順なしサンプルA'])&&r.skipped.length===1&&r.skipped[0].race==='ペガサスワールドカップターフ',short([brief(r),r.skipped]));}
  // 2人分をまとめて貼る：人ごとに名前の欄が出て、「〜の足取り」の名前が最初から入る
  const parts=new Map();const part=sel=>{if(!parts.has(sel))parts.set(sel,{...app.ctx.document.createElement('x'),dataset:{}});return parts.get(sel)};
  app.ctx.document.querySelector=sel=>part(sel);
  el('bulkText').value=a+'\n\n'+b;el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='merge';
  el('bulkPreview').onclick();
  const h=el('bulkResult').innerHTML;
  check('足取り：人ごとに名前の欄が出て、名前の候補が入っている',h.includes('data-bulkrunner="0"')&&h.includes('data-bulkrunner="1"')&&h.includes('value="ウマ娘A"')&&h.includes('value="ウマ娘B"'),short(h));
  part('[data-bulkrunner="0"]').value='ウマ娘A';part('[data-bulkrunner="1"]').value='';
  el('bulkImport').onclick();
  check('足取り：名前が1人でも空なら取り込まない',app.run('db.records.length')===0,short(app.run('db.records')));
  part('[data-bulkrunner="1"]').value='ウマ娘B';
  // 読み飛ばした「ホープフルＳ」にチェックを入れて取り込む
  const hk=P(a+'\n\n'+b).skipped.findIndex(x=>x.race==='ホープフルＳ');
  check('足取り：確認の画面に、読み飛ばした行のチェック欄が出る（最初はチェックなし）',hk>=0&&h.includes(`data-bulkskip="${hk}"`)&&!/data-bulkskip="[0-9]+"[^>]*checked/.test(h),short(h));
  part(`[data-bulkskip="${hk}"]`).checked=true;
  el('bulkImport').onclick();
  const recs=app.run('db.records');const hope=recs.filter(x=>/ホープフル/.test(x.race));
  check('足取り：それぞれの名前で取り込む（チェックした「ホープフルＳ」は着順なしで入る）',recs.length===6&&recs.find(x=>x.race==='ホープフルＳ').results[0].rank==='着順なし'&&recs.find(x=>x.race==='ホープフルＳ').results[0].name==='ウマ娘A'&&recs.find(x=>x.race==='アルテミスＳ').results[0].name==='ウマ娘A'&&recs.find(x=>x.race==='若駒ステークス').results[0].name==='ウマ娘B',short(recs));
  check('足取り：保存データに、名前を決めるための印を残さない',recs.every(x=>x.results.every(y=>Object.keys(y).join()==='rank,name,note')),short(recs.map(x=>x.results)));
  check('足取り：開催時期の違うホープフルは別の記録',hope.length===2,short(hope));
  // 読み飛ばした行しか無いときも、チェックを入れれば取り込める
  el('bulkText').value='【出走者】サンプルD\n12月後半　有マ記念';el('bulkPreview').onclick();
  check('読み飛ばしだけ：確認の画面で取り込むボタンが押せ、チェック欄が出る',el('bulkImport').disabled===false&&el('bulkResult').innerHTML.includes('data-bulkskip="0"'),short(el('bulkResult').innerHTML));
  el('bulkImport').onclick();
  check('読み飛ばしだけ：チェックしないで取り込むと、何も記録しない',app.run('db.records.length')===6,short(app.run('db.records.length')));
  part('[data-bulkskip="0"]').checked=true;el('bulkImport').onclick();
  const arima=app.run('db.records').find(x=>x.race==='有マ記念');
  check('読み飛ばしだけ：チェックすると着順なしで記録する',app.run('db.records.length')===7&&arima&&arima.kind==='pre'&&arima.results[0].rank==='着順なし'&&arima.results[0].name==='サンプルD',short(arima));
}

// ---- 3j. プレ・オープニングのテンプレート：着順のいろいろな書き方（12/21 追加） ----
{
  const app=loadApp();
  const one=l=>{const r=app.ctx.parseBulkResults('【出走者】A\n'+l,{period:'',kind:'pre',type:'対象レース',ptsNote:false,records:[]});return r.recs.map(x=>x.race+'/'+x.results.map(y=>y.rank+(y.note?'('+y.note+')':'')).join()).join('|')||'skip'};
  const cases=[
    ['11月後半　ジャパンカップ：3着','ジャパンカップ/3'],
    ['11月後半　ジャパンカップ: 3着','ジャパンカップ/3'],
    ['11月後半　ジャパンカップ（3着）','ジャパンカップ/3'],
    ['11月後半　ジャパンカップ出走→3着','ジャパンカップ/3'],
    ['11月後半　ジャパンカップ出走！','ジャパンカップ/着順なし'],
    ['11月後半　ジャパンカップ　優勝','ジャパンカップ/1'],
    ['11月後半　ジャパンカップ　1着　逃げ切り','ジャパンカップ/1(逃げ切り)'],
    // 今まで読めていた形は変わらない
    ['11月後半　ジャパンカップ　3着（ハナ差）','ジャパンカップ/3(ハナ差)'],
    ['11月後半　ジャパンカップ（GⅠ）出走','ジャパンカップ（GⅠ）/着順なし'],
    ['11月後半　ジャパンカップ　十二着','ジャパンカップ/12'],
    ['11月後半　ジャパンカップ　競走中止','ジャパンカップ/競走中止'],
    ['11月後半　フクロウカフェに行きたい！','skip'],
  ];
  cases.forEach(([l,want])=>{const got=one(l);check(`着順の書き方：「${l.replace(/^11月後半　/,'')}」`,got===want,short({got,want}))});
}

// ---- 3k. テンプレートの形は、選んだ種類（本編／プレ・オープニング）で記録する（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const parts={};const part=sel=>parts[sel]||(parts[sel]={value:'',checked:false});
  app.ctx.document.querySelector=sel=>part(sel);
  const text='【出走者】サンプルA\n11月前半　JBCクラシック　1着\n3月前半　ワシは…分かっておったよ\n6月前半　ストラドブロークハンデキャップ2着\n6月後半　宝塚記念8着\n7月前半　安田記念出走';
  const P=kind=>app.ctx.parseBulkResults(text,{period:'',kind,type:'対象レース',ptsNote:false,records:[]});
  const m=P('main'),p=P('pre');
  check('本編を選ぶと、テンプレートの形の行も本編として記録する',m.recs.length===4&&m.recs.every(x=>x.kind==='main'),short(m.recs.map(x=>x.kind+x.race)));
  check('プレ・オープニングを選ぶと、プレ・オープニングとして記録する',p.recs.length===4&&p.recs.every(x=>x.kind==='pre'),short(p.recs.map(x=>x.kind)));
  check('レース名にくっついた着順（「宝塚記念8着」）も読む',JSON.stringify(m.recs.map(x=>x.race+':'+x.results[0].rank))===JSON.stringify(['JBCクラシック:1','ストラドブロークハンデキャップ:2','宝塚記念:8','安田記念:着順なし']),short(m.recs.map(x=>x.race+':'+x.results[0].rank)));
  check('くっついた着順の行は読み飛ばさない',m.skipped.length===1&&m.skipped[0].race==='ワシは…分かっておったよ',short(m.skipped));
  // 確認の画面に、どちらとして記録するかを出す
  el('bulkText').value=text;el('bulkPeriod').value='';el('bulkKind').value='main';el('bulkType').value='対象レース';el('bulkDup').value='skip';el('bulkPtsNote').checked=false;
  el('bulkPreview').onclick();
  const h=el('bulkResult').innerHTML;
  check('確認の画面：本編として記録することを出す',h.includes('【本編】の戦績として記録します'),short(h));
  part('[data-bulkskip="0"]').checked=true;
  el('bulkImport').onclick();
  const recs=app.run('db.records');
  check('取り込み：チェックした読み飛ばし行も、選んだ種類（本編）で入る',recs.length===5&&recs.every(x=>x.kind==='main'),short(recs.map(x=>x.kind+x.race)));
  el('bulkText').value=text;el('bulkKind').value='pre';el('bulkPreview').onclick();
  check('確認の画面：プレ・オープニングとして記録することを出す',el('bulkResult').innerHTML.includes('【プレ・オープニング】の戦績として記録します'),short(el('bulkResult').innerHTML));
}

// ---- 3l. 同じレース名はまとめ、メイクデビュー・未勝利戦・新馬戦は人ごとに分ける（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const P=text=>app.ctx.parseBulkResults(text,{period:'',kind:'pre',type:'対象レース',ptsNote:false,records:[]});
  const brief=r=>r.recs.map(x=>`${x.period}/${x.race}:${x.results.map(y=>y.rank+y.name).join(',')}`);
  {const r=P('【出走者】A\nジュニア12月後半　ホープフルS　1着\n\n【出走者】B\nジュニア12月後半　ホープフルS　3着');
   check('同じ時期・同じレース名は、1つのレースの出走者としてまとめる',JSON.stringify(brief(r))===JSON.stringify(['ジュニア12月後半/ホープフルS:1A,3B']),short(brief(r)));}
  {const r=P('【出走者】A\nジュニア6月後半　メイクデビュー　1着\n7月前半　未勝利戦出走\n\n【出走者】B\nジュニア6月後半　メイクデビュー　1着\n\n【出走者】C\nジュニア6月後半　新馬戦　2着\n\n【出走者】D\nジュニア6月後半　新馬戦　1着');
   check('メイクデビュー・新馬戦は、同じ時期でも人ごとに別のレースにする',JSON.stringify(brief(r))===JSON.stringify(['ジュニア6月後半/メイクデビュー:1A','7月前半/未勝利戦:着順なしA','ジュニア6月後半/メイクデビュー:1B','ジュニア6月後半/新馬戦:2C','ジュニア6月後半/新馬戦:1D']),short(brief(r)));}
  {const r=P('【出走者】A\nジュニア7月前半　未勝利戦出走\nジュニア7月前半　未勝利戦　1着');
   check('同じ人の未勝利戦は、着順を書き足した行で1つにまとまる',JSON.stringify(brief(r))===JSON.stringify(['ジュニア7月前半/未勝利戦:1A']),short(brief(r)));}
  // すでにAのメイクデビューがあるところへ、Bのメイクデビューを「着順を足す・直す」で取り込む
  app.run(`db.records=[{id:'x',period:'ジュニア6月後半',race:'メイクデビュー',type:'対象レース',kind:'pre',results:[{rank:'1',name:'A',note:''}]}];db.periods=['ジュニア6月後半'];`);
  el('bulkText').value='【出走者】B\nジュニア6月後半　メイクデビュー　1着\n\n【出走者】A\nジュニア6月後半　メイクデビュー　2着';
  el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='merge';el('bulkPtsNote').checked=false;
  el('bulkPreview').onclick();el('bulkImport').onclick();
  const recs=app.run('db.records').filter(x=>x.race==='メイクデビュー');
  check('取り込み：別の人のメイクデビューは別のレースとして足し、同じ人のものは着順を直す',recs.length===2&&recs.find(x=>x.id==='x').results.map(y=>y.rank+y.name).join()==='2A'&&recs.some(x=>x.id!=='x'&&x.results.map(y=>y.rank+y.name).join()==='1B'),short(recs));
}

// ---- 3m. 確認の画面の下でも、取り込む・やめる・種類の切り替えができる（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const act=(a,extra={})=>el('bulkResult')._on.click({target:{dataset:{bulkact:a,...extra},closest(){return this}}});
  const text='【出走者】サンプルA\n9月後半　芙蓉ステークス出走　1着\n10月前半　走ったからお休みじゃ';
  el('bulkText').value=text;el('bulkPeriod').value='';el('bulkKind').value='main';el('bulkType').value='対象レース';el('bulkDup').value='skip';el('bulkPtsNote').checked=false;
  el('bulkPreview').onclick();
  let h=el('bulkResult').innerHTML;
  check('確認の画面の下に「この内容で取り込む」「取り込みをやめる」が出る',h.includes('data-bulkact="import"')&&h.includes('data-bulkact="cancel"'),short(h.slice(-400)));
  check('種類の知らせに、もう一方へ切り替えて確認し直すボタンが出る',h.includes('data-bulkact="kind"')&&h.includes('data-kind="pre"'),short(h.slice(0,600)));
  act('kind',{kind:'pre'});
  h=el('bulkResult').innerHTML;
  check('切り替えボタン：種類がプレ・オープニングになり、確認し直す',el('bulkKind').value==='pre'&&h.includes('【プレ・オープニング】の戦績として記録します')&&h.includes('data-kind="main"'),short(h.slice(0,300)));
  act('cancel');
  check('下の「やめる」：確認の画面を閉じる',el('bulkResult').innerHTML===''&&el('bulkImport').disabled===true,short(el('bulkResult').innerHTML));
  el('bulkText').value=text;el('bulkPreview').onclick();act('import');
  const recs=app.run('db.records');
  check('下の「この内容で取り込む」：取り込める',recs.length===1&&recs[0].kind==='pre'&&recs[0].race==='芙蓉ステークス',short(recs));
  // エラーがあるときは、下に取り込むボタンを出さない
  el('bulkText').value='1着: 名前だけ';el('bulkPeriod').value='';el('bulkPreview').onclick();
  check('取り込めないときは、下に取り込むボタンを出さない',!el('bulkResult').innerHTML.includes('data-bulkact="import"'),short(el('bulkResult').innerHTML.slice(0,300)));
}

// ---- 3n. 新しい開催時期は、貼った文の並びに合わせて差し込む（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const run=(text,setup)=>{app.run(setup);el('bulkText').value=text;el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='merge';el('bulkPtsNote').checked=false;el('bulkPreview').onclick();el('bulkImport').onclick();return app.run('db.periods').join(',')};
  const base=`db.records=[{id:'h',period:'12月後半',race:'ホープフルS',type:'対象レース',kind:'pre',results:[{rank:'1',name:'B',note:''}]},{id:'s',period:'1月前半',race:'シンザン記念',type:'対象レース',kind:'pre',results:[{rank:'1',name:'C',note:''}]}];db.periods=['12月後半','1月前半'];`;
  check('新しい時期は、貼った文で次に来るすでにある時期の前に入る',run('【出走者】A\n9月後半　芙蓉ステークス出走　1着\n11月後半　京都ジュニアステークス出走　1着\n12月後半　ホープフルS出走　2着',base)==='9月後半,11月後半,12月後半,1月前半',app.run('db.periods').join(','));
  check('次にすでにある時期が無ければ、前のすでにある時期のすぐ後に入る',run('【出走者】A\n12月後半　ホープフルS出走　2着\n1月後半　若駒ステークス出走　1着',base.replace("db.periods=['12月後半','1月前半'];","db.periods=['12月後半','1月前半','3月前半'];")+"db.records.push({id:'z',period:'3月前半',race:'弥生賞',type:'対象レース',kind:'pre',results:[{rank:'1',name:'D',note:''}]});")==='12月後半,1月後半,1月前半,3月前半',app.run('db.periods').join(','));
  check('貼った文にすでにある時期が無ければ、今までどおり後ろに足す',run('【出走者】A\n4月前半　桜花賞出走　1着\n5月後半　オークス出走　2着',base)==='12月後半,1月前半,4月前半,5月後半',app.run('db.periods').join(','));
}

// ---- 3o. 読み飛ばした行を取り込むとき、レース名と着順を直せる（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const parts={};const part=sel=>parts[sel]||(parts[sel]={value:'',checked:false});
  app.ctx.document.querySelector=sel=>part(sel);
  const text='【出走者】サンプルA\nジュニア6月後半　メイクデビューを勝ち上がれて何よりじゃ\nジュニア8月前半　フクロウカフェに行きたいのう\nジュニア12月後半　ホープフルS';
  const r=app.ctx.parseBulkResults(text,{period:'',kind:'pre',type:'対象レース',ptsNote:false,records:[]});
  check('読み飛ばした行：「メイクデビューを〜」は、レース名「メイクデビュー」・1着を候補にする',r.skipped[0].guessRace==='メイクデビュー'&&r.skipped[0].guessRank==='1',short(r.skipped[0]));
  check('読み飛ばした行：ほかの行は、書かれた文をそのままレース名の候補にし、着順は空',r.skipped[2].guessRace==='ホープフルS'&&r.skipped[2].guessRank==='',short(r.skipped[2]));
  el('bulkText').value=text;el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='skip';el('bulkPtsNote').checked=false;
  el('bulkPreview').onclick();
  const h=el('bulkResult').innerHTML;
  check('確認の画面：読み飛ばした行に、レース名と着順の欄が候補入りで出る',h.includes('data-bulkskipname="0" value="メイクデビュー"')&&h.includes('data-bulkskiprank="0" value="1"'),short(h));
  // 画面の欄の値（候補のまま／直した値）で取り込む
  part('[data-bulkskip="0"]').checked=true;part('[data-bulkskipname="0"]').value='メイクデビュー';part('[data-bulkskiprank="0"]').value='1着';
  part('[data-bulkskip="2"]').checked=true;part('[data-bulkskipname="2"]').value='ホープフルステークス（GⅠ）';part('[data-bulkskiprank="2"]').value='二着';
  el('bulkImport').onclick();
  const recs=app.run('db.records').map(x=>`${x.period}/${x.race}:${x.results.map(y=>y.rank+y.name).join()}`);
  check('取り込み：直したレース名と着順で記録する',JSON.stringify(recs)===JSON.stringify(['ジュニア6月後半/メイクデビュー:1サンプルA','ジュニア12月後半/ホープフルステークス（GⅠ）:2サンプルA']),short(recs));
  // チェックした行も、貼った文の並びで開催時期を差し込む
  el('bulkText').value='【出走者】サンプルB\nシニア6月後半　メイクデビューを勝ち上がれて何よりじゃ\nシニア9月後半　芙蓉ステークス出走　1着';el('bulkPreview').onclick();
  part('[data-bulkskip="0"]').checked=true;part('[data-bulkskipname="0"]').value='メイクデビュー';part('[data-bulkskiprank="0"]').value='1';el('bulkImport').onclick();
  const ps=app.run('db.periods').filter(p=>p.startsWith('シニア')).join();
  check('取り込み：チェックした行の開催時期も、貼った文の順に並ぶ',ps==='シニア6月後半,シニア9月後半',ps);
}

// ---- 3p. 点検で見つかったぶつかり：メダル付きの着順の行・「降着」（12/21 追加） ----
{
  const app=loadApp();
  const P=(t,def={})=>app.ctx.parseBulkResults(t,{records:[],periods:[],period:'',kind:'main',type:'対象レース',ptsNote:false,...def});
  const brief=r=>r.recs.map(x=>`${x.period}/${x.race}:${x.results.map(y=>y.rank+y.name).join(',')}`);
  {const r=P('4月前半　皐月賞\n🥇1着: ウマ娘B - 総合 20pt\n🥈2着: ウマ娘C - 総合 18pt',{period:'第5ターン'});
   check('「時期　レース名」の下にメダル付きの着順の行が続くときは、レースの見出しとして読む',JSON.stringify(brief(r))===JSON.stringify(['4月前半/皐月賞:1ウマ娘B,2ウマ娘C'])&&r.skipped.length===0&&r.errors.length===0,short([brief(r),r.skipped,r.errors]));}
  {const r=P('【出走者】A\n11月後半　ジャパンカップ　降着\n12月後半　有マ記念　1着');
   check('テンプレート：「降着」は「降着」のまま読む',JSON.stringify(brief(r))===JSON.stringify(['11月後半/ジャパンカップ:降着A','12月後半/有マ記念:1A']),short(brief(r)));}
  const rk=v=>app.run(`skipRankOf(${JSON.stringify(v)})`);
  check('読み飛ばした行の着順の欄：「降着」「失格」「1着」「１位」「十二着」「優勝」「」を読む',JSON.stringify(['降着','失格','1着','１位','十二着','優勝',''].map(rk))===JSON.stringify(['降着','失格','1','1','12','1','着順なし']),short(['降着','失格','1着','１位','十二着','優勝',''].map(rk)));
}

// ---- 3q. 確認の画面の下に、どの設定で取り込むかを出す・チェックしたら古い知らせを消す（12/21 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  const parts=new Map();const part=sel=>{if(!parts.has(sel))parts.set(sel,{...app.ctx.document.createElement('x'),dataset:{}});return parts.get(sel)};
  app.ctx.document.querySelector=sel=>part(sel);
  el('bulkText').value='【出走者】サンプルA\n6月後半　メイクデビューを勝ち上がれて何よりじゃ';el('bulkPeriod').value='';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='merge';
  el('bulkPreview').onclick();
  const h=el('bulkResult').innerHTML;const tail=h.slice(h.lastIndexOf('取り込みの設定'));
  check('確認の画面の下に、取り込みの設定（種類・区分）の但し書きが出る',h.includes('取り込みの設定')&&tail.includes('【プレ・オープニング】')&&tail.includes('data-bulkact="import"'),short(tail.slice(0,400)));
  check('確認の画面の下に、同じ記録があるときの選び方の欄が出て、今の選択が選ばれている',/<select data-bulkdup[^>]*>/.test(tail)&&/<option value="merge" selected>/.test(tail),short(tail.slice(0,600)));
  // 下の欄で選び直すと、上の欄も同じになる
  const on=el('bulkResult')._on||{};
  on.change&&on.change({target:{dataset:{bulkdup:''},value:'replace'}});
  check('下の欄で選び直すと、上の「同じ記録が…」の欄も同じになる',el('bulkDup').value==='replace',short(el('bulkDup').value));
  // チェックを入れる前に取り込みを押したときの知らせは、チェックを入れたら消える
  el('bulkImport').onclick();
  const before=el('bulkStatus').textContent;
  part('[data-bulkskip="0"]').checked=true;
  on.change&&on.change({target:{dataset:{bulkskip:'0'},type:'checkbox',checked:true}});
  check('チェックを入れると、「取り込むレースがありません」の古い知らせが消える',before.includes('取り込むレースがありません')&&el('bulkStatus').textContent==='',short([before,el('bulkStatus').textContent]));
}

// ---- 3r. テンプレート：レース名の頭の記号（◆など）と、着順・出走の前の「で」を外す（12/21 追加） ----
{
  const app=loadApp();
  const P=(t,def={})=>app.ctx.parseBulkResults(t,{records:[],periods:[],period:'',kind:'pre',type:'対象レース',ptsNote:false,...def});
  const brief=r=>r.recs.map(x=>`${x.period}/${x.race}:${x.results.map(y=>y.rank+y.name).join(',')}`);
  {const r=P('【出走者】サンプルA\n9月前半　◆アスター賞で1着\n10月後半　◆アイビーSで　3着\n11月前半　■京王杯ジュニアSで出走');
   check('テンプレート：「◆アスター賞で1着」はアスター賞・1着として読む',JSON.stringify(brief(r))===JSON.stringify(['9月前半/アスター賞:1サンプルA','10月後半/アイビーS:3サンプルA','11月前半/京王杯ジュニアS:着順なしサンプルA']),short(brief(r)));}
  {const r=P('【出走者】サンプルA\n6月後半　◆東京1600mで勝ち上がり');
   check('読み飛ばした行のレース名の候補から、頭の記号を外す',r.skipped.length===1&&r.skipped[0].guessRace==='東京1600mで勝ち上がり'&&r.skipped[0].guessRank==='1',short(r.skipped));}
  {const r=P('12月後半　◆有マ記念\n1着　サンプルA\n2着　サンプルB',{kind:'main'});
   check('「時期　◆レース名」の下に着順の行が続くときも、頭の記号を外す',JSON.stringify(brief(r))===JSON.stringify(['12月後半/有マ記念:1サンプルA,2サンプルB']),short(brief(r)));}
  {const r=P('【出走者】サンプルA\n7月前半　海でのんびり');
   check('着順も出走も無い行の「で」は外さない（予定の行はそのまま）',r.skipped.length===1&&r.skipped[0].race==='海でのんびり',short(r.skipped));}
}

// ---- 4. 戦績出力のテキストを貼り戻すと、同じ記録に戻る ----
{
  const app=loadApp();
  app.run(`db.records=[
    {id:'a',period:'ジュニア6月後半',race:'アルテミスS',type:'対象レース',kind:'pre',results:[{rank:'1',name:'ウマ娘A',note:'逃げ切り（大差）'},{rank:'2',name:'ウマ娘B',note:''},{rank:'競走中止',name:'ウマ娘C',note:''}]},
    {id:'b',period:'第1ターン',race:'皐月賞',type:'対象外レース',kind:'main',results:[{rank:'1',name:'ウマ娘G',note:''},{rank:'2',name:'ウマ娘H',note:'15pt'},{rank:'3',name:'ウマ娘I',note:''},{rank:'4',name:'ウマ娘J',note:''},{rank:'5',name:'ウマ娘L',note:''}]},
    {id:'c',period:'第1ターン',race:'凱旋門賞',type:'海外レース',kind:'main',results:[{rank:'1',name:'ウマ娘K',note:''}]}];
    db.periods=['ジュニア6月後半','第1ターン'];`);
  const el=id=>app.ctx.document.getElementById(id);
  el('outPeriod').value='__all';el('outKind').value='__all';
  for(const per of ['1','2','3','5']){
    el('outPerLine').value=per;el('outNote').checked=true;el('outTypeHead').checked=true;el('outKindHead').checked=true;el('outSortPeriod').checked=true;
    const text=app.run('buildText()');
    const r=app.ctx.parseBulkResults(text,{period:'',kind:'main',type:'対象レース'});
    const norm=list=>list.map(x=>[x.kind,x.period,x.type,x.race,app.ctx.sortedResults(x.results).map(y=>[y.rank,y.name,y.note])]);
    const want=JSON.stringify(norm(app.run('db.records'))),got=JSON.stringify(norm(r.recs));
    check(`戦績出力→貼り戻し：1行に${per}人`,r.errors.length===0&&want===got,`出力\n${text}\n   読み取り ${got.slice(0,300)}`);
  }
}

// ---- 4b. プレ・オープニングの記録は、区分もプレ・オープニングとして扱う（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  app.run(`db.records=[
    {id:'p1',period:'ジュニア6月後半',race:'アルテミスS',type:'対象外レース',kind:'pre',results:[{rank:'1',name:'A',note:''}]},
    {id:'p2',period:'ジュニア6月後半',race:'新潟2歳S',type:'対象レース',kind:'pre',results:[{rank:'1',name:'B',note:''}]},
    {id:'m1',period:'第1ターン',race:'凱旋門賞',type:'海外レース',kind:'main',results:[{rank:'1',name:'C',note:''}]},
    {id:'m2',period:'第1ターン',race:'皐月賞',type:'対象レース',kind:'main',results:[{rank:'1',name:'D',note:''}]}];
    db.periods=['ジュニア6月後半','第1ターン'];`);
  // 保存データの type は変えない（古い版で開いても、本編に戻しても困らないように）
  check('プレ・オープニング：保存データの区分はそのまま',app.run('db.records.map(r=>r.type).join()')==='対象外レース,対象レース,海外レース,対象レース');
  check('プレ・オープニング：区分はプレ・オープニング、本編は今までどおり',app.run('db.records.map(typeOf).join()')==='プレ・オープニング,プレ・オープニング,海外レース,対象レース');
  // 同じ開催時期の中は、入力した順（区分で並べ替えない）
  check('プレ・オープニング：入力した順に並ぶ',app.run(`recordsOf({period:'ジュニア6月後半',kind:'pre'}).map(r=>r.id).join()`)==='p1,p2');
  // 記録一覧
  el('listKind').value='__all';el('listPeriod').value='__all';el('listQuery').value='';
  app.run('drawList()');
  const list=el('recList').innerHTML;
  check('記録一覧：プレ・オープニングの記録は［プレ・オープニング］と出る',(list.match(/［プレ・オープニング］/g)||[]).length===2&&list.includes('［海外レース］')&&!list.includes('［対象外レース］'),short(list));
  // 表計算ソフト用の書き出し
  el('outPeriod').value='__all';el('outKind').value='__all';el('outNote').checked=false;
  const rows=app.run('sheetRows()');
  check('書き出し：区分の列にプレ・オープニングと出る',rows[0][2]==='プレ・オープニング'&&rows[1][2]==='プレ・オープニング'&&rows[2][2]==='対象レース'&&rows[3][2]==='海外レース',short(rows));
  // テキスト：区分の見出しだけを付けると「▼プレ・オープニング」、種類の見出しも付けると重ねて出さない
  el('outPerLine').value='1';el('outSortPeriod').checked=true;el('outTypeHead').checked=true;el('outKindHead').checked=false;
  const t1=app.run('buildText()');
  check('戦績出力：区分の見出しに▼プレ・オープニングと出る',t1.includes('▼プレ・オープニング\n■アルテミスS\n1着　A\n\n■新潟2歳S')&&!t1.includes('▼対象外レース'),t1);
  el('outKindHead').checked=true;
  const t2=app.run('buildText()');
  check('戦績出力：種類の見出しがあるときは▼プレ・オープニングを重ねない',t2.includes('◆プレ・オープニング')&&!t2.includes('▼プレ・オープニング')&&t2.includes('▼対象レース'),t2);
  // 貼り戻すと、同じ種類・区分に戻る（区分の見出しだけ／種類の見出しだけ／両方）
  const eff=list=>JSON.stringify(list.map(x=>[x.kind,x.period,x.kind==='pre'?'プレ・オープニング':x.type,x.race]));
  for(const [tk,kk] of [[true,false],[true,true]]){
    el('outTypeHead').checked=tk;el('outKindHead').checked=kk;
    const text=app.run('buildText()');
    const r=app.ctx.parseBulkResults(text,{period:'',kind:'main',type:'対象レース'});
    const want=eff(app.run('db.records.filter(r=>r.kind==="pre").concat(recordsOf({period:"第1ターン",kind:"main"}))'));
    check(`戦績出力→貼り戻し：プレ・オープニング（区分の見出しあり・種類の見出し${kk?'あり':'なし'}）`,r.errors.length===0&&r.warns.length===0&&eff(r.recs)===want,`出力\n${text}\n   読み取り ${eff(r.recs)}`);
  }
  // 以前の形（◆プレ・オープニングの下に▼対象外レース）も、プレ・オープニングとして読める
  {const r=app.ctx.parseBulkResults('◆プレ・オープニング\n【11月前半】\n▼対象外レース\n■萩S\n1着　A\n\n◆本編\n【第1ターン】\n■皐月賞\n1着　B',{period:'',kind:'main',type:'対象レース'});
   check('取り込み：◆プレ・オープニングの下の▼対象外レースは、プレ・オープニングのまま',r.errors.length===0&&r.recs[0].kind==='pre'&&app.run('typeOf')(r.recs[0])==='プレ・オープニング'&&r.recs[1].kind==='main'&&r.recs[1].type==='対象レース',short(r.recs))}
  // まとめて取り込む：種類の指定がプレ・オープニングなら、海外の見出しでも区分はプレ・オープニング。確認の画面にもそう出る
  {
    el('bulkText').value='🏆 【モーリス・ド・ゲスト賞（海外ＧⅠ）】\n1着: X - 総合 3pt\n\n・サウジアラビアRC\n1着: Y';
    el('bulkPeriod').value='10月前半';el('bulkKind').value='pre';el('bulkType').value='対象レース';el('bulkDup').value='skip';el('bulkPtsNote').checked=false;
    el('bulkPreview').onclick();
    const pv=el('bulkResult').innerHTML;
    check('まとめて取り込む：確認の画面で［プレ・オープニング］と出る',(pv.match(/［プレ・オープニング］/g)||[]).length===2&&!pv.includes('［対象レース］')&&!pv.includes('［海外レース］'),short(pv));
    el('bulkImport').onclick();
    const got=app.run(`db.records.filter(r=>r.period==='10月前半').map(r=>r.kind+':'+typeOf(r)).join()`);
    check('まとめて取り込む：プレ・オープニングとして記録される',got==='pre:プレ・オープニング,pre:プレ・オープニング',got);
  }
}

// ---- 4c. 記録入力：種類がプレ・オープニングなら区分もプレ・オープニング（12/20 追加） ----
{
  const app=loadApp();
  const el=id=>app.ctx.document.getElementById(id);
  el('periodKind').value='main';el('raceType').value='海外レース';el('raceType')._on.change();
  el('periodKind').value='pre';el('periodKind')._on.change();
  check('記録入力：プレ・オープニングにすると区分がプレ・オープニングになり、選べなくなる',el('raceType').value==='プレ・オープニング'&&el('raceType').disabled===true,short({v:el('raceType').value,d:el('raceType').disabled}));
  el('periodKind').value='main';el('periodKind')._on.change();
  check('記録入力：本編に戻すと、前に選んでいた区分に戻る',el('raceType').value==='海外レース'&&el('raceType').disabled===false,short({v:el('raceType').value}));
  // プレ・オープニングで保存
  el('periodKind').value='pre';el('periodKind')._on.change();
  el('period').value='11月前半';el('race').value='萩S';app.run(`rowsData=[{rank:'1',name:'A',note:''}]`);
  el('saveRec').onclick();
  const r=app.run('db.records[0]');
  check('記録入力：プレ・オープニングで保存でき、保存データの区分は対象レース等のまま',app.run('db.records.length')===1&&r.kind==='pre'&&['対象レース','対象外レース','海外レース'].includes(r.type)&&app.run('typeOf')(r)==='プレ・オープニング',short(r));
  // 既存のプレ・オープニングの記録を編集して保存しても、保存データの区分は変わらない
  app.run(`db.records=[{id:'x',period:'11月前半',race:'萩S',type:'対象外レース',kind:'pre',results:[{rank:'1',name:'A',note:''}]}]`);
  el('recList')._on.click({target:{dataset:{edit:'x'}}});
  check('記録の編集：プレ・オープニングの記録は区分がプレ・オープニングと出る',el('raceType').value==='プレ・オープニング'&&el('raceType').disabled===true,short({v:el('raceType').value}));
  el('saveRec').onclick();
  check('記録の編集：保存しても、保存データの区分（対象外レース）は変わらない',app.run('db.records[0].type')==='対象外レース'&&app.run('db.records[0].kind')==='pre',short(app.run('db.records[0]')));
  // 編集をやめると本編・対象レースに戻る
  el('recList')._on.click({target:{dataset:{edit:'x'}}});
  el('cancelEdit').onclick();
  check('記録の編集：やめると本編・対象レースに戻り、区分が選べる',el('periodKind').value==='main'&&el('raceType').value==='対象レース'&&el('raceType').disabled===false,short({k:el('periodKind').value,v:el('raceType').value}));
}

// ---- 5. 保存データの読み込み（古い形・壊れた行） ----
{
  // 古い形：記録に kind が無く、periodKinds で種類を持っていた
  const old={version:1,periods:['A'],periodKinds:{A:'pre'},records:[{id:'x',period:'A',race:'R',results:[{rank:1,name:'N'}]}]};
  const app=loadApp({oriuma_results_v1:JSON.stringify(old)});
  const r=app.run('db.records[0]');
  check('読み込み：古い形の種類（periodKinds）を引き継ぐ',r.kind==='pre'&&r.type==='対象レース'&&r.results[0].rank==='1',short(r));
  // 壊れた行（null）があっても、ほかの記録は読める（12/17 修正）
  const app2=loadApp({oriuma_results_v1:JSON.stringify({records:[null,'x',{period:'A',race:'R',results:[null,{rank:'1',name:'N'}]}]})});
  check('読み込み：壊れた行があっても、ほかの記録は読める',app2.run('db.records.length')===1&&app2.run('db.records[0].results.length')===1,short(app2.run('db.records')));
  // マネージャーの候補の形がおかしくても、画面が開ける（12/17 修正）
  const app3=loadApp({oriuma_results_v1:JSON.stringify({records:[],mgr:{turns:'x',races:5,names:null,entries:{}}})});
  check('読み込み：マネージャーの候補の形がおかしくても開ける',app3.errors.length===0&&Array.isArray(app3.run('db.mgr.turns')),short(app3.errors));
  // 保存名は変えない
  check('保存名：oriuma_results_v1 のまま',app.run('KEY')==='oriuma_results_v1');
}

// ---- 6. 表計算ソフト用の書き出し ----
{
  const app=loadApp();
  app.run(`db.records=[{id:'a',period:'第1ターン',race:'皐月賞',type:'対象レース',kind:'main',results:[{rank:'1',name:'=A',note:'メモ, "引用"'},{rank:'競走中止',name:'B',note:''}]}];db.periods=['第1ターン'];`);
  const el=id=>app.ctx.document.getElementById(id);
  el('outPeriod').value='__all';el('outKind').value='__all';el('outNote').checked=true;
  const csv=app.run('buildCsv(sheetRows())');
  check('CSV：先頭にBOM、式に見える文字に「\'」、カンマと引用符をくくる',csv.startsWith('\uFEFF時期の種類,')&&csv.includes(`本編,第1ターン,対象レース,皐月賞,1,'=A,"メモ, ""引用"""`)&&csv.includes('競走中止,B,'),short(csv));
  // xlsx（ZIP）の形：ファイルの見出しと、中に入る6つのファイル
  const blob=app.run('buildXlsx(sheetRows())');
  const buf=Buffer.from(await blob.arrayBuffer());
  const names=[];for(let i=0;i<buf.length-4;i++)if(buf.readUInt32LE(i)===0x02014b50){const n=buf.readUInt16LE(i+28);names.push(buf.slice(i+46,i+46+n).toString())}
  check('xlsx：ZIPの中身がそろっている',buf.readUInt32LE(0)===0x04034b50&&names.length===6&&names.includes('xl/worksheets/sheet1.xml'),short(names));
}

// ---- 入力例の名前 ----
{
  // 画面に出している書き方の例（形1〜4）が、そのまま読めること（「←」の説明は外す）
  const app=loadApp();
  const samples=[...html.slice(html.indexOf('id="secBulk"'),html.indexOf('id="bulkSampleThread"')).matchAll(/<pre class="sample">([\s\S]*?)<\/pre>/g)].map(m=>m[1].replace(/[ 　]*←.*$/gm,''));
  const got=samples.map(t=>{const r=app.run(`parseBulkResults(${JSON.stringify(t)},{period:'第1ターン',kind:'main',type:'対象レース'})`);return {errors:r.errors,recs:r.recs.map(x=>[x.race,...x.results.map(y=>y.rank+':'+y.name)])}});
  const parsed=[...samples,app.run('BULK_SAMPLE'),app.run('BULK_SAMPLE_THREAD')].flatMap(t=>app.run(`parseBulkResults(${JSON.stringify(t)},{period:'第1ターン',kind:'main',type:'対象レース'})`).recs.flatMap(x=>x.results.map(y=>y.name)));
  check('入力例：個人のウマ娘名を使わない（「ウマ娘A」などにする）',parsed.length>0&&parsed.every(n=>/^(海外)?ウマ娘[A-Z]$/.test(n)),short(parsed));
  check('入力例：書き方の例がすべてエラーなく読める',samples.length===7&&got.every(g=>!g.errors.length&&g.recs.length),short(got));
}

// ---- 7. 記録入力の2つの欄の開け閉め ----
{
  const start=(storage={})=>{
    const app=loadApp(storage);const el=id=>app.ctx.document.getElementById(id);
    app.ctx.scrollBy=()=>{};
    ['sumSingle','sumBulk'].forEach(id=>{el(id).getBoundingClientRect=()=>({top:0})});
    return {app,el,press:id=>el(id)._on.click({preventDefault(){}}),state:()=>`${el('boxSingle').open}/${el('boxBulk').open}`,saved:()=>app.store.get('oriuma_results_input_mode')};
  };
  const a=start();
  check('開け閉め：はじめは「1レースずつ」だけが開く',a.state()==='true/false',a.state());
  a.press('sumBulk');
  check('開け閉め：「まとめて」を押すと「1レースずつ」が畳まれ、覚える',a.state()==='false/true'&&a.saved()==='bulk',a.state());
  a.press('sumBulk');
  check('開け閉め：開いている見出しを押すと両方畳まれる',a.state()==='false/false'&&a.saved()==='none',a.state());
  check('開け閉め：覚えた欄で開く',start({oriuma_results_input_mode:'bulk'}).state()==='false/true');
  check('開け閉め：知らない値なら「1レースずつ」を開く',start({oriuma_results_input_mode:'xxx'}).state()==='true/false');
  const b=start({oriuma_results_input_mode:'bulk'});
  b.app.run(`db.records=[{id:'a',period:'第1ターン',race:'皐月賞',type:'対象レース',kind:'main',results:[{rank:'1',name:'A',note:''}]}];db.periods=['第1ターン'];`);
  const edit=()=>b.el('recList')._on.click({target:{dataset:{edit:'a'}}});
  edit();
  check('開け閉め：「編集」で「1レースずつ」が開き、覚えた開け閉めは変えない',b.state()==='true/false'&&b.saved()==='bulk'&&b.el('singleNote').textContent.includes('皐月賞'),b.state());
  b.el('cancelEdit').onclick();
  check('開け閉め：「編集をやめる」で元の開け閉めに戻る',b.state()==='false/true'&&!b.el('singleNote').textContent.includes('皐月賞'),b.state());
  edit();b.el('saveRec').onclick();
  check('開け閉め：編集を保存しても元の開け閉めに戻る',b.state()==='false/true'&&b.app.run('db.records.length')===1,b.state());
  edit();b.app.run('db.records=[]');b.el('saveRec').onclick();
  check('開け閉め：編集中の記録が消えていたときは、保存の知らせが見えるよう開いたまま',b.state()==='true/false'&&b.el('recStatus').textContent.includes('見つからなかった'),b.state());
}

// ---- 年・階級の区分け ----
{
  const start=(d)=>{const app=loadApp(d?{oriuma_results_v1:JSON.stringify(d)}:{}),el=id=>app.ctx.document.getElementById(id);
    ['listKind','outKind','listEra','outEra','listPeriod','outPeriod'].forEach(i=>{el(i).value='__all'});el('outSortPeriod').checked=true;el('outPerLine').value='1';
    const paste=(t,{era='',dup='skip'}={})=>{el('bulkText').value=t;el('bulkEra').value=era;el('bulkKind').value='main';el('bulkType').value='対象レース';el('bulkDup').value=dup;el('bulkPreview').onclick();el('bulkImport').onclick()};
    return {app,el,paste,periods:()=>app.run('groupsList().map(g=>g.era+"|"+g.period).join(",")'),eras:()=>app.run('db.eras.join()'),act:(id,d)=>el(id)._on.click({target:{dataset:d}})}};
  const race=(p,n)=>`${p}\n七夕賞\n1着　${n}`;
  const want='1年目|1年目 7月前半,2年目|2年目 7月前半,3年目|3年目 7月前半';
  // 使わないとき
  let a=start();a.paste(race('7月前半','ウマ娘A'));
  check('区分け：使わなければ、一覧に区分けの見出しも絞り込みも出ない',a.periods()==='|7月前半'&&!a.el('recList').innerHTML.includes('era-group')&&a.el('listEraBox').hidden&&a.el('outEraBox').hidden);
  // 欄で1年ずつ（順番がばらばらでも年の順に並ぶ）
  a=start();[['1年目','A'],['3年目','C'],['2年目','B']].forEach(([era,n])=>a.paste(race('7月前半','ウマ娘'+n),{era,dup:'merge'}));
  check('区分け：欄に入れて1年ずつ取り込むと、まざらずに年の順で並ぶ',a.periods()===want&&a.app.run('db.records.every(r=>r.results.length===1)'),a.periods());
  check('区分け：一覧に年ごとの見出しが出る',(a.el('recList').innerHTML.match(/era-group/g)||[]).length===3&&!a.el('listEraBox').hidden);
  a.el('outEra').value='e:2年目';a.app.run('drawOutput()');
  check('区分け：出力を1年分に絞り込める',a.el('outText').value==='【2年目 7月前半】\n■七夕賞\n1着　ウマ娘B',a.el('outText').value);
  a.el('outEra').value='__all';a.app.run('drawOutput()');
  const text=a.el('outText').value,b=start();b.paste(text);b.app.run('drawOutput()');
  check('区分け：出力を貼り戻すと同じ内容に戻る',b.el('outText').value===text&&b.eras()==='1年目,2年目,3年目',b.eras());
  a.paste('七夕賞\n1着　ウマ娘D',{era:'2年目',dup:'merge'});
  check('区分け：時期を書かずに着順を足しても、指定した年の記録に入る',a.app.run('db.records.find(r=>r.period==="2年目 7月前半").results.length')===2&&a.app.run('db.records.length')===3);
  a.el('bulkUndo').onclick();check('区分け：取り込みを取り消しても残る',a.periods()===want);
  // 何年分かを一度に貼る
  for(const [name,f] of [['時期の頭に書く',y=>`${y}年目 7月前半`],['年の行',y=>`${y}年目\n7月前半`],['【】の年の行',y=>`【${y}年目】\n【7月前半】`]]){
    a=start();a.paste([1,2,3].map(y=>race(f(y),'ウマ娘'+'ABC'[y-1])).join('\n\n'));
    check(`区分け：何年分かを一度に貼る（${name}）`,a.periods()===want,a.periods()+a.el('bulkResult').innerHTML.slice(0,200));
  }
  a=start();a.paste('【出走者】ウマ娘A\n1年目 7月前半　七夕賞　1着\n2年目 7月前半　七夕賞　3着');
  check('区分け：テンプレートの1行の頭の年を読む',a.periods()==='1年目|1年目 7月前半,2年目|2年目 7月前半',a.periods());
  a=start();a.paste('【1年目】\n■有馬記念\n1着　ウマ娘A');
  check('区分け：「【1年目】」のすぐ下がレース名なら、今までどおり開催時期として読む',a.periods()==='|1年目');
  a=start();a.paste(race('1年目 7月前半','ウマ娘A'),{era:'2年目'});
  check('区分け：時期に書いてある年を、欄より優先する',a.app.run('db.records[0].period')==='1年目 7月前半');
  // 階級の書き方の違い・数字の取り違え
  a=start({records:[],eras:['シニア級','1','1年目']});
  check('区分け：「シニア7月前半」も「シニア級」として読む',a.app.run('splitEra("シニア7月前半").era')==='シニア級');
  check('区分け：「11月前半」を区分け「1」と読まない',a.app.run('splitEra("11月前半")')===null&&a.app.run('splitEra("11年目 7月前半")')===null);
  // 手入力・編集
  a=start();a.el('era').value='２年目';a.el('period').value='7月前半';a.el('race').value='七夕賞';a.el('periodKind').value='main';a.app.run("rowsData=[{rank:'1',name:'ウマ娘A',note:''}]");a.el('saveRec').onclick();
  check('区分け：手入力で保存できる（全角の数字もそろえる）',a.periods()==='2年目|2年目 7月前半',a.periods());
  a.act('recList',{edit:a.app.run('db.records[0].id')});
  check('区分け：編集では、区分けと開催時期が別の欄に入る',a.el('era').value==='2年目'&&a.el('period').value==='7月前半');
  a.el('period').value='1年目 7月前半';a.el('saveRec').onclick();
  check('区分け：欄と時期の年が食い違うときは保存しない',a.app.run('db.records[0].period')==='2年目 7月前半'&&a.el('recStatus').className.includes('err'));
  // 設定
  a=start();a.paste(race('7月前半','ウマ娘A'));a.el('eraAssign').value='1年目';a.act('eraManage',{eraassign:'1'});
  check('区分け：前からある記録にまとめて付ける',a.periods()==='1年目|1年目 7月前半'&&a.app.run('db.periods.join()')==='1年目 7月前半');
  a.app.ctx.prompt=()=>'第1部';a.act('eraManage',{eraren:'0'});
  check('区分け：呼び方を変えられる',a.periods()==='第1部|第1部 7月前半');
  a.act('eraManage',{eraoff:'0'});
  check('区分け：やめても記録は消えない',a.periods()==='|第1部 7月前半');
  // 古いデータ・壊れたデータ
  check('区分け：eras が無い・形がおかしいデータでも開ける',start({records:[]}).eras()===''&&start({records:[],eras:'x'}).eras()==='');
  // マネージャー
  const names=Array.from({length:72},(_,i)=>`${Math.floor(i/2)%12+1}月${i%2?'後半':'前半'}`);
  const imp=async(turnNames,x={})=>{const a=start(),j=JSON.stringify({campaign:{turnCount:turnNames.length,turnNames,turnNamePattern:'division',turnNameDivisions:2,turnNameBaseMonth:1,targetRaces:[],...x},characters:['A','B','C'].map(c=>({id:c,name:'ウマ娘'+c})),entries:['A','B','C'].map((c,i)=>({charId:c,turn:13+24*i,race:'七夕賞',type:'対象レース'}))});
    await a.el('importMgr').onchange({target:{files:[{size:1,text:async()=>j}],value:''}});return a};
  const fill=(a,era)=>{a.app.run("rowsData=[{rank:'1',name:'',note:''}]");a.el('era').value=era;a.el('period').value='7月前半';a.el('race').value='七夕賞';a.el('fillEntries').onclick();return a.app.run('rowsData.map(r=>r.name).join()')};
  a=await imp(names);
  check('区分け：マネージャーの同じ名前のターンを年で分ける',a.eras()==='1年目,2年目,3年目',a.eras());
  check('区分け：出走予定で、別の年の出走者をまぜない',fill(a,'')===''&&fill(a,'2年目')==='ウマ娘B');
  a=await imp(names,{appRaceSchedule:true,appRaceStartClass:'classic'});
  check('区分け：マネージャーの階級を引き継ぐ',a.eras()==='クラシック級,シニア級,シニア級2年目',a.eras());
  a=await imp(names.slice(0,24));
  check('区分け：1年だけのマネージャーのデータは、今までどおり',a.eras()===''&&a.app.run('db.mgr.turns[0]')==='1月前半'&&fill(a,'')==='ウマ娘A');
}

// ---- 合計値と名前だけの結果（「27　名前」） ----
{
  const app=loadApp();
  const p=(t,x={})=>app.run(`parseBulkResults(${JSON.stringify(t)},${JSON.stringify({period:'第1ターン',kind:'main',type:'対象レース',...x})})`);
  const rk=r=>r.recs.map(x=>x.results.map(y=>y.rank+':'+y.name).join(',')).join('|');
  const T='27\tウマ娘A→ウマ娘Z\n23\tウマ娘B　　\n23\tウマ娘C\n08\tウマ娘D　';
  const W='1:ウマ娘A→ウマ娘Z,2:ウマ娘B,2:ウマ娘C,4:ウマ娘D';
  let r=p(T,{ptsNote:true});
  check('合計値だけ：大きい順に着順を付け、同じ数字は同着',!r.errors.length&&rk(r)===W&&r.recs[0].needsName&&r.recs[0].total===true,short(r));
  check('合計値だけ：備考に合計値を入れられる',r.recs[0].results.map(x=>x.note).join()==='27pt,23pt,23pt,8pt');
  for(const [n,h] of [['■','【第2ターン】\n■日本ダービー\n'],['記号なし','第2ターン\n日本ダービー\n'],['【】','【日本ダービー】\n'],['時期なし','日本ダービー\n']]){
    r=p(h+T);check(`合計値だけ：レース名の行の下（${n}）`,!r.errors.length&&rk(r)===W&&r.recs[0].race==='日本ダービー'&&r.recs[0].period===(h.includes('第2')?'第2ターン':'第1ターン'),short(r));
  }
  r=p('5月後半\n'+T+'\n\n'+T);
  check('合計値だけ：時期の行だけでも読め、空行で次のレースに分ける',!r.errors.length&&rk(r)===W+'|'+W&&r.recs.every(x=>x.needsName&&x.period==='5月後半'),short(r));
  r=p(T,{period:''});
  check('合計値だけ：時期が無いときは、エラーを1つだけ出して時期を聞く',r.errors.length===1&&r.askPeriod===true&&!r.recs.length,short(r));
  r=p(T,{totals:{1:false}});
  check('合計値だけ：確認の画面で「着順」に切り替えられる',rk(r)==='27:ウマ娘A→ウマ娘Z,23:ウマ娘B,23:ウマ娘C,8:ウマ娘D');
  check('合計値だけ：競走中止の人は、そのまま後ろに置く',rk(p('■R\n競走中止　ウマ娘C\n20　ウマ娘A\n15　ウマ娘B'))==='1:ウマ娘A,2:ウマ娘B,競走中止:ウマ娘C');
  // 今までどおり着順として読むもの
  for(const [n,t,w,tot] of [
    ['小さい順','1　ウマ娘A\n2　ウマ娘B\n2　ウマ娘C\n4　ウマ娘D','1:ウマ娘A,2:ウマ娘B,2:ウマ娘C,4:ウマ娘D',undefined],
    ['下から順','3　ウマ娘A\n2　ウマ娘B\n1　ウマ娘C','3:ウマ娘A,2:ウマ娘B,1:ウマ娘C',false],
    ['1人だけ','12　ウマ娘A','12:ウマ娘A',undefined],
    ['「着」付き','8着　ウマ娘A\n5着　ウマ娘B','8:ウマ娘A,5:ウマ娘B',undefined],
    ['名前が先','ウマ娘A　8着\nウマ娘B　5着','8:ウマ娘A,5:ウマ娘B',undefined]]){
    r=p('■R\n'+t);check(`合計値だけ：${n}は、今までどおり着順`,rk(r)===w&&r.recs[0].total===tot,short(r));
  }
}

// ---- 使い方の「まずはこの3つだけ」 ----
{
  const at=html.indexOf('id="quickStart"'),box=html.slice(at,html.indexOf('</ol>',at));
  check('使い方：「まずはこの3つだけ」に手順が3つある',at>0&&(box.match(/<li>/g)||[]).length===3);
  check('使い方：画像が3枚とも、ファイルの中に埋め込まれている',(box.match(/<img alt="[^"]+" width="\d+" height="\d+" src="data:image\/webp;base64,[A-Za-z0-9+/]+=*">/g)||[]).length===3);
}

console.log(`\n合格 ${pass}件／失敗 ${fail}件`);
process.exit(fail?1:0);
